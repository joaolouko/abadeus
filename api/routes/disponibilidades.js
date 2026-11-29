const express = require('express');
const { query } = require('../config/database');
const { exists, findOne } = require('../db/repositories');
const { Where, setClause, trimOrNull } = require('../db/sql');
const asyncHandler = require('../utils/asyncHandler');
const { parseId, parsePositiveInteger } = require('../utils/ids');
const { value } = require('../utils/canonicalize');
const { parseTimeToMinutes } = require('../utils/reservationAvailability');
const router = express.Router();
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

async function checkSpace(raw, res) {
    const id = parsePositiveInteger(raw);
    if (id === null) {
        res.status(400).json({ mensagem: 'space_id inválido' });
        return false;
    }
    if (!(await exists('spaces', id))) {
        res.status(404).json({ mensagem: 'Espaço não encontrado' });
        return false;
    }
    return id;
}
function dayForDate(validOn) {
    if (!validOn) return null;
    if (typeof validOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(validOn)) return null;
    const date = new Date(`${validOn}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== validOn) return null;
    return date.getUTCDay();
}
/** Devolve a mensagem de erro de validação dos horários, ou null se estiverem corretos. */
function timeRangeProblem(startTime, endTime) {
    if (!TIME_PATTERN.test(String(startTime ?? '')) || !TIME_PATTERN.test(String(endTime ?? '')))
        return 'start_time e end_time são obrigatórios no formato HH:MM';
    if (parseTimeToMinutes(endTime) <= parseTimeToMinutes(startTime)) return 'end_time deve ser posterior a start_time';
    return null;
}

router.get(
    '/',
    asyncHandler(async (req, res) => {
        const where = new Where();
        const rawSpace = req.query.space_id || req.query.espacoId;
        if (rawSpace) {
            const spaceId = parsePositiveInteger(rawSpace);
            if (spaceId === null) return res.status(400).json({ mensagem: 'space_id inválido' });
            where.add('space_id = ?', spaceId);
        }
        if (req.query.day_of_week !== undefined) {
            const day = Number(req.query.day_of_week);
            if (!Number.isInteger(day) || day < 0 || day > 6)
                return res.status(400).json({ mensagem: 'day_of_week inválido' });
            where.add('day_of_week = ?', day);
        }
        const { rows } = await query(`SELECT * FROM space_availability ${where} ORDER BY id`, where.params);
        return res.json(rows);
    })
);
router.get(
    '/data/:data',
    asyncHandler(async (req, res) => {
        const date = req.params.data;
        const day = dayForDate(date);
        if (day === null) return res.status(400).json({ mensagem: 'Data inválida' });
        const { rows } = await query(
            `SELECT * FROM space_availability
             WHERE valid_on = $1 OR (valid_on IS NULL AND day_of_week = $2)
             ORDER BY space_id, start_time`,
            [date, day]
        );
        return res.json(rows);
    })
);
router.get(
    '/:id',
    asyncHandler(async (req, res) => {
        const id = parseId(req.params.id);
        if (id === null) return res.status(400).json({ mensagem: 'ID inválido' });
        const doc = await findOne('space_availability', id);
        if (!doc) return res.status(404).json({ mensagem: 'Disponibilidade não encontrada' });
        return res.json(doc);
    })
);
router.post(
    '/',
    asyncHandler(async (req, res) => {
        const spaceId = await checkSpace(value(req.body, 'space_id', 'spaceId', 'espacoId'), res);
        if (spaceId === false) return;
        const validOn = value(req.body, 'valid_on', 'validOn', 'data') || null;
        let dayOfWeek = value(req.body, 'day_of_week', 'dayOfWeek');
        if (validOn) {
            dayOfWeek = dayForDate(validOn);
            if (dayOfWeek === null) return res.status(400).json({ mensagem: 'Data inválida' });
        } else if (dayOfWeek !== undefined && dayOfWeek !== null && dayOfWeek !== '') {
            dayOfWeek = Number(dayOfWeek);
        } else {
            dayOfWeek = null;
        }
        const startTime = trimOrNull(value(req.body, 'start_time', 'startTime', 'horaInicio'));
        const endTime = trimOrNull(value(req.body, 'end_time', 'endTime', 'horaFim'));
        const problem = timeRangeProblem(startTime, endTime);
        if (problem) return res.status(400).json({ mensagem: problem });
        const { rows } = await query(
            `INSERT INTO space_availability (space_id, day_of_week, start_time, end_time, is_external_allowed, valid_on)
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
            [
                spaceId,
                dayOfWeek,
                startTime,
                endTime,
                value(req.body, 'is_external_allowed', 'isExternalAllowed') ?? false,
                validOn
            ]
        );
        return res.status(201).json(rows[0]);
    })
);

const updateHandler = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (id === null) return res.status(400).json({ mensagem: 'ID inválido' });
    const current = await findOne('space_availability', id);
    if (!current) return res.status(404).json({ mensagem: 'Disponibilidade não encontrada' });
    const update = {};
    if (['space_id', 'spaceId', 'espacoId'].some((k) => req.body[k] !== undefined)) {
        const spaceId = await checkSpace(value(req.body, 'space_id', 'spaceId', 'espacoId'), res);
        if (spaceId === false) return;
        update.space_id = spaceId;
    }
    for (const [target, keys] of Object.entries({
        start_time: ['start_time', 'startTime', 'horaInicio'],
        end_time: ['end_time', 'endTime', 'horaFim'],
        is_external_allowed: ['is_external_allowed', 'isExternalAllowed'],
        valid_on: ['valid_on', 'validOn', 'data'],
        day_of_week: ['day_of_week', 'dayOfWeek']
    })) {
        if (keys.some((k) => req.body[k] !== undefined)) update[target] = trimOrNull(value(req.body, ...keys));
    }
    if (update.valid_on === '') update.valid_on = null;

    const record = { ...current, ...update };
    if (record.valid_on) {
        record.day_of_week = dayForDate(record.valid_on);
        if (record.day_of_week === null) return res.status(400).json({ mensagem: 'Data inválida' });
        update.day_of_week = record.day_of_week;
    }
    const problem = timeRangeProblem(record.start_time, record.end_time);
    if (problem) return res.status(400).json({ mensagem: problem });
    if (!Object.keys(update).length) return res.json(current);

    const params = [];
    const set = setClause(update, params);
    params.push(id);
    const { rows } = await query(
        `UPDATE space_availability SET ${set} WHERE id = $${params.length} RETURNING *`,
        params
    );
    return res.json(rows[0]);
});
router.put('/:id', updateHandler);
router.patch('/:id', updateHandler);
router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
        const id = parseId(req.params.id);
        if (id === null) return res.status(400).json({ mensagem: 'ID inválido' });
        const { rowCount } = await query('DELETE FROM space_availability WHERE id = $1', [id]);
        if (!rowCount) return res.status(404).json({ mensagem: 'Disponibilidade não encontrada' });
        return res.json({ mensagem: 'Disponibilidade removida com sucesso' });
    })
);
module.exports = router;
