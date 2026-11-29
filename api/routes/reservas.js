const express = require('express');
const { query } = require('../config/database');
const { BOOKING_SELECT, exists, findBooking, insertHistory } = require('../db/repositories');
const { Where, setClause } = require('../db/sql');
const asyncHandler = require('../utils/asyncHandler');
const { parseId, parsePositiveInteger } = require('../utils/ids');
const { value, normalizeStatus, asDate } = require('../utils/canonicalize');
const { validateReservationAvailability, withSpaceLocks } = require('../utils/reservationAvailability');
const { addBusinessDateFilter } = require('../utils/searchFilters');
const router = express.Router();
const TRANSITIONS = {
    PENDING: ['APPROVED', 'REJECTED', 'CANCELLED'],
    APPROVED: ['CANCELLED'],
    REJECTED: [],
    CANCELLED: []
};

async function validateRef(table, raw, label, res) {
    const id = parsePositiveInteger(raw);
    if (id === null) {
        res.status(400).json({ mensagem: `${label} inválido` });
        return false;
    }
    if (!(await exists(table, id))) {
        res.status(404).json({ mensagem: `${label} não encontrado` });
        return false;
    }
    return id;
}
async function isClient(userId) {
    const { rowCount } = await query(`SELECT 1 FROM users WHERE id = $1 AND role = 'CLIENT'`, [userId]);
    return rowCount > 0;
}
function parseDateInput(raw, field, res) {
    if (raw === undefined || raw === null || raw === '') {
        res.status(400).json({ mensagem: `${field} é obrigatório` });
        return false;
    }
    try {
        const date = asDate(raw);
        if (Number.isFinite(date.getTime())) return date;
    } catch {
        /* validação para 400 */
    }
    res.status(400).json({ mensagem: `${field} inválido` });
    return false;
}
function sendAvailabilityError(res, problem) {
    return res.status(problem.status).json({ mensagem: problem.message });
}
function getStart(body) {
    return (
        value(body, 'start_datetime', 'startDatetime') ??
        (value(body, 'data', 'date') && value(body, 'horaInicio', 'start_time')
            ? `${value(body, 'data', 'date')}T${value(body, 'horaInicio', 'start_time')}:00`
            : undefined)
    );
}
function getEnd(body) {
    return (
        value(body, 'end_datetime', 'endDatetime') ??
        (value(body, 'data', 'date') && value(body, 'horaFim', 'end_time')
            ? `${value(body, 'data', 'date')}T${value(body, 'horaFim', 'end_time')}:00`
            : undefined)
    );
}
function isAdmin(req) {
    return req.user?.role === 'ADMIN';
}
function validateTransition(current, next, req, res, reason) {
    if (!(TRANSITIONS[current] || []).includes(next)) {
        res.status(409).json({ mensagem: `Transição de ${current} para ${next} não permitida.` });
        return false;
    }
    if (['APPROVED', 'REJECTED'].includes(next) && !isAdmin(req)) {
        res.status(403).json({ mensagem: 'Apenas ADMIN pode aprovar ou rejeitar reservas.' });
        return false;
    }
    if (next === 'REJECTED' && !String(reason || '').trim()) {
        res.status(400).json({ mensagem: 'Informe a justificativa obrigatória para rejeitar a reserva.' });
        return false;
    }
    return true;
}

router.get(
    '/',
    asyncHandler(async (req, res) => {
        const where = new Where();
        const rawSpace = req.query.space_id || req.query.espacoId;
        if (rawSpace) {
            const spaceId = parsePositiveInteger(rawSpace);
            if (spaceId === null) return res.status(400).json({ mensagem: 'space_id inválido' });
            where.add('b.space_id = ?', spaceId);
        }
        const rawUser = req.query.user_id || req.query.usuarioId;
        if (rawUser) {
            const userId = parsePositiveInteger(rawUser);
            if (userId === null) return res.status(400).json({ mensagem: 'user_id inválido' });
            where.add('b.user_id = ?', userId);
        }
        const date = req.query.date || req.query.data;
        if (date && !addBusinessDateFilter(where, date, 'b.start_datetime'))
            return res.status(400).json({ mensagem: 'Data inválida' });
        if (req.query.status) where.add('b.status = ?', normalizeStatus(req.query.status));
        const { rows } = await query(`${BOOKING_SELECT} ${where} ORDER BY b.start_datetime, b.id`, where.params);
        return res.json(rows);
    })
);

router.get(
    '/options',
    asyncHandler(async (_req, res) => {
        const [users, spaces] = await Promise.all([
            query('SELECT id, name, email, role FROM users ORDER BY name'),
            query('SELECT id, name, capacity, type, is_active FROM spaces ORDER BY name')
        ]);
        return res.json({ users: users.rows, spaces: spaces.rows });
    })
);

router.get(
    '/data/:data',
    asyncHandler(async (req, res) => {
        const where = new Where();
        if (!addBusinessDateFilter(where, req.params.data, 'b.start_datetime'))
            return res.status(400).json({ mensagem: 'Data inválida' });
        const { rows } = await query(`${BOOKING_SELECT} ${where} ORDER BY b.start_datetime, b.id`, where.params);
        return res.json(rows);
    })
);

router.get(
    '/:id',
    asyncHandler(async (req, res) => {
        const id = parseId(req.params.id);
        if (id === null) return res.status(400).json({ mensagem: 'ID inválido' });
        const doc = await findBooking(id);
        if (!doc) return res.status(404).json({ mensagem: 'Reserva não encontrada' });
        return res.json(doc);
    })
);

router.post(
    '/',
    asyncHandler(async (req, res) => {
        const userId = await validateRef('users', value(req.body, 'user_id', 'userId', 'usuarioId'), 'user_id', res);
        if (userId === false) return;
        if (!(await isClient(userId)))
            return res.status(400).json({ mensagem: 'A reserva deve ser associada a um usuário com perfil CLIENT.' });
        const spaceId = await validateRef(
            'spaces',
            value(req.body, 'space_id', 'spaceId', 'espacoId'),
            'space_id',
            res
        );
        if (spaceId === false) return;
        const start = parseDateInput(getStart(req.body), 'start_datetime', res);
        if (start === false) return;
        const end = parseDateInput(getEnd(req.body), 'end_datetime', res);
        if (end === false) return;
        if (req.body.status !== undefined && normalizeStatus(req.body.status) !== 'PENDING')
            return res.status(400).json({
                mensagem:
                    'Novas reservas devem iniciar com status PENDING. Use o fluxo de aprovação para alterar o estado.'
            });

        return withSpaceLocks([spaceId], async (db) => {
            const problem = await validateReservationAvailability(
                { spaceId, userId, start, end, status: 'PENDING' },
                db
            );
            if (problem) return sendAvailabilityError(res, problem);
            const { rows } = await query(
                `INSERT INTO bookings (user_id, space_id, start_datetime, end_datetime, status)
                 VALUES ($1, $2, $3, $4, 'PENDING') RETURNING id`,
                [userId, spaceId, start, end],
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

const updateHandler = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (id === null) return res.status(400).json({ mensagem: 'ID inválido' });
    const current = (await query('SELECT * FROM bookings WHERE id = $1', [id])).rows[0];
    if (!current) return res.status(404).json({ mensagem: 'Reserva não encontrada' });
    const update = {};
    if (['user_id', 'userId', 'usuarioId'].some((key) => req.body[key] !== undefined)) {
        const ref = await validateRef('users', value(req.body, 'user_id', 'userId', 'usuarioId'), 'user_id', res);
        if (ref === false) return;
        if (ref !== current.user_id && !(await isClient(ref)))
            return res.status(400).json({ mensagem: 'A reserva deve ser associada a um usuário com perfil CLIENT.' });
        update.user_id = ref;
    }
    if (['space_id', 'spaceId', 'espacoId'].some((key) => req.body[key] !== undefined)) {
        const ref = await validateRef('spaces', value(req.body, 'space_id', 'spaceId', 'espacoId'), 'space_id', res);
        if (ref === false) return;
        update.space_id = ref;
    }
    if (getStart(req.body) !== undefined) {
        const date = parseDateInput(getStart(req.body), 'start_datetime', res);
        if (date === false) return;
        update.start_datetime = date;
    }
    if (getEnd(req.body) !== undefined) {
        const date = parseDateInput(getEnd(req.body), 'end_datetime', res);
        if (date === false) return;
        update.end_datetime = date;
    }
    if (req.body.status !== undefined) update.status = normalizeStatus(req.body.status);
    if (['rejection_reason', 'rejectionReason', 'motivoRejeicao'].some((key) => req.body[key] !== undefined))
        update.rejection_reason = value(req.body, 'rejection_reason', 'rejectionReason', 'motivoRejeicao');

    const nextStatus = update.status ?? current.status;
    if (
        nextStatus !== current.status &&
        !validateTransition(current.status, nextStatus, req, res, update.rejection_reason ?? current.rejection_reason)
    )
        return;
    if (nextStatus === 'REJECTED') {
        const reason = update.rejection_reason ?? current.rejection_reason;
        if (!String(reason || '').trim())
            return res.status(400).json({ mensagem: 'Informe a justificativa obrigatória para rejeitar a reserva.' });
        update.rejection_reason = String(reason).trim();
    }
    const requestedSpaceId = update.space_id ?? current.space_id;

    return withSpaceLocks([current.space_id, requestedSpaceId], async (db) => {
        const latest = (await query('SELECT * FROM bookings WHERE id = $1 FOR UPDATE', [id], db)).rows[0];
        if (!latest) return res.status(404).json({ mensagem: 'Reserva não encontrada' });
        const spaceId = update.space_id ?? latest.space_id;
        const start = update.start_datetime ?? latest.start_datetime;
        const end = update.end_datetime ?? latest.end_datetime;
        const status = update.status ?? latest.status;
        if (status !== latest.status && !validateTransition(latest.status, status, req, res, update.rejection_reason))
            return;
        const occupancyChanged = ['space_id', 'user_id', 'start_datetime', 'end_datetime', 'status'].some(
            (key) => update[key] !== undefined
        );
        if (occupancyChanged) {
            const problem = await validateReservationAvailability(
                { spaceId, userId: update.user_id ?? latest.user_id, start, end, status, excludeId: id },
                db
            );
            if (problem) return sendAvailabilityError(res, problem);
        }
        if (Object.keys(update).length) {
            const params = [];
            const set = setClause(update, params);
            params.push(id);
            await query(`UPDATE bookings SET ${set} WHERE id = $${params.length}`, params, db);
        }
        if (latest.status !== status) {
            await insertHistory(db, id, {
                action: ['APPROVED', 'REJECTED', 'CANCELLED'].includes(status) ? status : 'UPDATED',
                from_status: latest.status,
                to_status: status,
                changed_by: req.user.id,
                note: update.rejection_reason || String(req.body.note || '').trim()
            });
        } else if (
            latest.space_id !== spaceId ||
            latest.start_datetime.getTime() !== start.getTime() ||
            latest.end_datetime.getTime() !== end.getTime() ||
            update.rejection_reason !== undefined
        ) {
            await insertHistory(db, id, {
                action: 'UPDATED',
                from_status: latest.status,
                to_status: status,
                changed_by: req.user.id,
                note: String(req.body.note || 'Dados da reserva atualizados').trim()
            });
        }
        return res.json(await findBooking(id, db));
    });
});
router.put('/:id', updateHandler);
router.patch('/:id', updateHandler);

router.post('/:id/approve', (req, res, next) => {
    req.body = { ...(req.body || {}), status: 'APPROVED' };
    return updateHandler(req, res, next);
});
router.post('/:id/reject', (req, res, next) => {
    const body = req.body || {};
    req.body = { ...body, status: 'REJECTED', rejection_reason: body.rejection_reason || body.reason };
    return updateHandler(req, res, next);
});
// Cancelamento lógico: mantém o registro e o histórico (use em vez do DELETE para preservar a trilha).
router.post('/:id/cancel', (req, res, next) => {
    req.body = { ...(req.body || {}), status: 'CANCELLED' };
    return updateHandler(req, res, next);
});

router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
        const id = parseId(req.params.id);
        if (id === null) return res.status(400).json({ mensagem: 'ID inválido' });
        // O histórico é removido em cascata (ON DELETE CASCADE).
        const { rowCount } = await query('DELETE FROM bookings WHERE id = $1', [id]);
        if (!rowCount) return res.status(404).json({ mensagem: 'Reserva não encontrada' });
        return res.json({ mensagem: 'Reserva removida com sucesso' });
    })
);

module.exports = router;
