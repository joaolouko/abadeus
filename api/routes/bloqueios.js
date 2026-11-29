const express = require('express');
const { query } = require('../config/database');
const { exists, findOne } = require('../db/repositories');
const { Where, setClause, trimOrNull } = require('../db/sql');
const asyncHandler = require('../utils/asyncHandler');
const { parseId, parsePositiveInteger } = require('../utils/ids');
const { asDate } = require('../utils/canonicalize');
const { withSpaceLocks } = require('../utils/reservationAvailability');
const router = express.Router();

function dateValue(value, field, res) {
    try {
        const date = asDate(value);
        if (Number.isFinite(date.getTime())) return date;
    } catch {
        /* 400 abaixo */
    }
    res.status(400).json({ mensagem: `${field} inválido.` });
    return false;
}
async function validateSpace(spaceId, res) {
    const id = parsePositiveInteger(spaceId);
    if (id === null) {
        res.status(400).json({ mensagem: 'space_id inválido.' });
        return false;
    }
    if (!(await exists('spaces', id))) {
        res.status(404).json({ mensagem: 'Espaço não encontrado.' });
        return false;
    }
    return id;
}
async function checkOverlap(db, { spaceId, start, end, excludeId = null }) {
    const reservation = await query(
        `SELECT id FROM bookings
         WHERE space_id = $1 AND status IN ('PENDING', 'APPROVED') AND start_datetime < $3 AND end_datetime > $2
         LIMIT 1`,
        [spaceId, start, end],
        db
    );
    if (reservation.rows[0]) return `Há uma reserva ativa (#${reservation.rows[0].id}) sobreposta a este bloqueio.`;
    const block = await query(
        `SELECT id, title FROM space_blocks
         WHERE space_id = $1 AND ($4::int IS NULL OR id <> $4) AND start_datetime < $3 AND end_datetime > $2
         LIMIT 1`,
        [spaceId, start, end, excludeId],
        db
    );
    if (block.rows[0]) return `Há um bloqueio/evento (${block.rows[0].title}) sobreposto a este período.`;
    return null;
}
router.get(
    '/',
    asyncHandler(async (req, res) => {
        const where = new Where();
        if (req.query.space_id !== undefined) {
            const spaceId = parsePositiveInteger(req.query.space_id);
            if (spaceId === null) return res.status(400).json({ mensagem: 'space_id inválido.' });
            where.add('space_id = ?', spaceId);
        }
        if (req.query.kind) where.add('kind = ?', String(req.query.kind));
        if (req.query.from || req.query.to) {
            const start = req.query.from ? new Date(req.query.from) : new Date(0);
            const end = req.query.to ? new Date(req.query.to) : new Date('9999-12-31T23:59:59Z');
            if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start)
                return res.status(400).json({ mensagem: 'Intervalo de datas inválido.' });
            where.add('start_datetime < ? AND end_datetime > ?', end, start);
        }
        const { rows } = await query(`SELECT * FROM space_blocks ${where} ORDER BY start_datetime`, where.params);
        return res.json(rows);
    })
);
router.get(
    '/:id',
    asyncHandler(async (req, res) => {
        const id = parseId(req.params.id);
        if (id === null) return res.status(400).json({ mensagem: 'ID inválido.' });
        const doc = await findOne('space_blocks', id);
        if (!doc) return res.status(404).json({ mensagem: 'Bloqueio não encontrado.' });
        return res.json(doc);
    })
);
router.post(
    '/',
    asyncHandler(async (req, res) => {
        const spaceId = await validateSpace(req.body.space_id, res);
        if (spaceId === false) return;
        const start = dateValue(req.body.start_datetime, 'start_datetime', res);
        if (start === false) return;
        const end = dateValue(req.body.end_datetime, 'end_datetime', res);
        if (end === false) return;
        if (end <= start) return res.status(400).json({ mensagem: 'end_datetime deve ser posterior ao início.' });
        return withSpaceLocks([spaceId], async (db) => {
            const conflict = await checkOverlap(db, { spaceId, start, end });
            if (conflict) return res.status(409).json({ mensagem: conflict });
            const { rows } = await query(
                `INSERT INTO space_blocks (space_id, kind, title, description, start_datetime, end_datetime, created_by)
                 VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
                [
                    spaceId,
                    req.body.kind ?? null,
                    trimOrNull(req.body.title) ?? null,
                    trimOrNull(req.body.description) || '',
                    start,
                    end,
                    req.user.id
                ],
                db
            );
            return res.status(201).json(rows[0]);
        });
    })
);
const updateHandler = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (id === null) return res.status(400).json({ mensagem: 'ID inválido.' });
    const current = await findOne('space_blocks', id);
    if (!current) return res.status(404).json({ mensagem: 'Bloqueio não encontrado.' });
    const update = {};
    if (req.body.space_id !== undefined) {
        const space = await validateSpace(req.body.space_id, res);
        if (space === false) return;
        update.space_id = space;
    }
    for (const field of ['kind', 'title', 'description'])
        if (req.body[field] !== undefined) update[field] = trimOrNull(req.body[field]);
    if (req.body.start_datetime !== undefined) {
        const date = dateValue(req.body.start_datetime, 'start_datetime', res);
        if (date === false) return;
        update.start_datetime = date;
    }
    if (req.body.end_datetime !== undefined) {
        const date = dateValue(req.body.end_datetime, 'end_datetime', res);
        if (date === false) return;
        update.end_datetime = date;
    }
    const spaceId = update.space_id ?? current.space_id;
    const start = update.start_datetime ?? current.start_datetime;
    const end = update.end_datetime ?? current.end_datetime;
    if (end <= start) return res.status(400).json({ mensagem: 'end_datetime deve ser posterior ao início.' });
    return withSpaceLocks([current.space_id, spaceId], async (db) => {
        const conflict = await checkOverlap(db, { spaceId, start, end, excludeId: id });
        if (conflict) return res.status(409).json({ mensagem: conflict });
        if (!Object.keys(update).length) return res.json(current);
        const params = [];
        const set = setClause(update, params);
        params.push(id);
        const { rows } = await query(
            `UPDATE space_blocks SET ${set} WHERE id = $${params.length} RETURNING *`,
            params,
            db
        );
        return res.json(rows[0]);
    });
});
router.put('/:id', updateHandler);
router.patch('/:id', updateHandler);
router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
        const id = parseId(req.params.id);
        if (id === null) return res.status(400).json({ mensagem: 'ID inválido.' });
        const { rowCount } = await query('DELETE FROM space_blocks WHERE id = $1', [id]);
        if (!rowCount) return res.status(404).json({ mensagem: 'Bloqueio não encontrado.' });
        return res.json({ mensagem: 'Bloqueio removido.' });
    })
);
module.exports = router;
