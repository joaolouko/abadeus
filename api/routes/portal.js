const express = require('express');
const { query } = require('../config/database');
const { BOOKING_SELECT, findBooking, insertHistory } = require('../db/repositories');
const asyncHandler = require('../utils/asyncHandler');
const { parsePositiveInteger } = require('../utils/ids');
const {
    getBusinessDayBounds,
    getZonedDateTime,
    zonedDateTimeToUtc,
    validateReservationAvailability,
    withSpaceLocks
} = require('../utils/reservationAvailability');
const router = express.Router();

function validDate(value) {
    return (
        typeof value === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
        new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
    );
}
function parseBusinessDateTime(date, time) {
    if (!validDate(date) || typeof time !== 'string') return null;
    return zonedDateTimeToUtc(date, time);
}

router.get(
    '/spaces',
    asyncHandler(async (_req, res) => {
        const { rows } = await query('SELECT * FROM spaces WHERE is_active ORDER BY name');
        return res.json(rows);
    })
);

router.get(
    '/availability',
    asyncHandler(async (req, res) => {
        const spaceId = parsePositiveInteger(req.query.space_id);
        const date = String(req.query.date || '');
        if (spaceId === null || !validDate(date))
            return res.status(400).json({ mensagem: 'Informe space_id e date válidos.' });
        const space = (await query('SELECT * FROM spaces WHERE id = $1 AND is_active', [spaceId])).rows[0];
        if (!space) return res.status(404).json({ mensagem: 'Espaço ativo não encontrado.' });
        const zoned = getZonedDateTime(parseBusinessDateTime(date, '12:00'));
        const bounds = getBusinessDayBounds(date);
        if (!zoned || !bounds) return res.status(400).json({ mensagem: 'Data inválida para o fuso de negócio.' });
        const [windows, reservations, blocks] = await Promise.all([
            query(
                `SELECT * FROM space_availability
                 WHERE space_id = $1 AND is_external_allowed
                   AND (valid_on = $2 OR (valid_on IS NULL AND day_of_week = $3))
                 ORDER BY start_time`,
                [spaceId, date, zoned.dayOfWeek]
            ),
            query(
                `SELECT start_datetime, end_datetime, status FROM bookings
                 WHERE space_id = $1 AND status IN ('PENDING', 'APPROVED')
                   AND start_datetime < $3 AND end_datetime > $2
                 ORDER BY start_datetime`,
                [spaceId, bounds.start, bounds.end]
            ),
            query(
                `SELECT kind, title, start_datetime, end_datetime FROM space_blocks
                 WHERE space_id = $1 AND start_datetime < $3 AND end_datetime > $2
                 ORDER BY start_datetime`,
                [spaceId, bounds.start, bounds.end]
            )
        ]);
        return res.json({
            space,
            date,
            day_of_week: zoned.dayOfWeek,
            windows: windows.rows,
            reservations: reservations.rows,
            blocks: blocks.rows
        });
    })
);

router.get(
    '/reservations',
    asyncHandler(async (req, res) => {
        const params = [req.user.id];
        let statusFilter = '';
        if (req.query.status) {
            params.push(String(req.query.status).toUpperCase());
            statusFilter = 'AND b.status = $2';
        }
        const { rows } = await query(
            `SELECT x.*, COALESCE(s.name, 'Espaço #' || x.space_id) AS space_name
             FROM (${BOOKING_SELECT} WHERE b.user_id = $1 ${statusFilter}) x
             LEFT JOIN spaces s ON s.id = x.space_id
             ORDER BY x.start_datetime DESC`,
            params
        );
        return res.json(rows);
    })
);

router.post(
    '/reservations',
    asyncHandler(async (req, res) => {
        const spaceId = parsePositiveInteger(req.body.space_id);
        const date = String(req.body.date || '');
        const start = parseBusinessDateTime(date, String(req.body.start_time || ''));
        const end = parseBusinessDateTime(date, String(req.body.end_time || ''));
        if (spaceId === null || !start || !end)
            return res.status(400).json({ mensagem: 'Informe um espaço, data e horários válidos.' });
        if (end <= start) return res.status(400).json({ mensagem: 'O horário de fim deve ser posterior ao início.' });
        if (start <= new Date())
            return res.status(400).json({ mensagem: 'Não é possível solicitar um horário que já começou ou passou.' });
        return withSpaceLocks([spaceId], async (db) => {
            const problem = await validateReservationAvailability(
                { spaceId, userId: req.user.id, start, end, status: 'PENDING' },
                db
            );
            if (problem) return res.status(problem.status).json({ mensagem: problem.message });
            const { rows } = await query(
                `INSERT INTO bookings (user_id, space_id, start_datetime, end_datetime, status)
                 VALUES ($1, $2, $3, $4, 'PENDING') RETURNING id`,
                [req.user.id, spaceId, start, end],
                db
            );
            await insertHistory(db, rows[0].id, {
                action: 'REQUESTED',
                to_status: 'PENDING',
                changed_by: req.user.id,
                note: String(req.body.note || '').trim() || null
            });
            return res.status(201).json(await findBooking(rows[0].id, db));
        });
    })
);

router.patch(
    '/reservations/:id/cancel',
    asyncHandler(async (req, res) => {
        const id = parsePositiveInteger(req.params.id);
        if (id === null) return res.status(400).json({ mensagem: 'ID inválido' });
        const current = (
            await query('SELECT id, space_id, status FROM bookings WHERE id = $1 AND user_id = $2', [id, req.user.id])
        ).rows[0];
        if (!current) return res.status(404).json({ mensagem: 'Reserva não encontrada.' });
        if (!['PENDING', 'APPROVED'].includes(current.status))
            return res.status(409).json({ mensagem: `Reserva ${current.status} não pode ser cancelada.` });
        return withSpaceLocks([current.space_id], async (db) => {
            const latest = (
                await query(
                    'SELECT status FROM bookings WHERE id = $1 AND user_id = $2 FOR UPDATE',
                    [id, req.user.id],
                    db
                )
            ).rows[0];
            if (!latest) return res.status(404).json({ mensagem: 'Reserva não encontrada.' });
            if (!['PENDING', 'APPROVED'].includes(latest.status))
                return res.status(409).json({ mensagem: 'A reserva já não pode ser cancelada.' });
            await query(`UPDATE bookings SET status = 'CANCELLED' WHERE id = $1`, [id], db);
            await insertHistory(db, id, {
                action: 'CANCELLED',
                from_status: latest.status,
                to_status: 'CANCELLED',
                changed_by: req.user.id,
                note: String(req.body?.reason || 'Cancelada pelo solicitante').trim()
            });
            return res.json(await findBooking(id, db));
        });
    })
);

module.exports = router;
