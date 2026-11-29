const express = require('express');
const { query } = require('../config/database');
const { BOOKING_SELECT } = require('../db/repositories');
const asyncHandler = require('../utils/asyncHandler');
const { parsePositiveInteger } = require('../utils/ids');
const { getBusinessDayBounds } = require('../utils/reservationAvailability');
const router = express.Router();

function toBusinessRange(rawFrom, rawTo) {
    const fromDate = String(rawFrom || '');
    const toDate = String(rawTo || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)) return null;
    const first = getBusinessDayBounds(fromDate);
    const last = getBusinessDayBounds(toDate);
    if (!first || !last || last.start < first.start) return null;
    const days = (Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`)) / 86400000;
    if (days > 62) return null;
    return { start: first.start, end: last.end };
}

router.get(
    '/',
    asyncHandler(async (req, res) => {
        const range = toBusinessRange(req.query.from, req.query.to);
        if (!range)
            return res
                .status(400)
                .json({ mensagem: 'Informe from e to válidos em YYYY-MM-DD, com no máximo 62 dias.' });
        const spaceId = req.query.space_id === undefined ? null : parsePositiveInteger(req.query.space_id);
        if (req.query.space_id !== undefined && spaceId === null)
            return res.status(400).json({ mensagem: 'space_id inválido.' });
        const [reservations, blocks, availabilities, spaces] = await Promise.all([
            query(
                `${BOOKING_SELECT}
                 WHERE ($1::int IS NULL OR b.space_id = $1) AND b.start_datetime < $3 AND b.end_datetime > $2
                 ORDER BY b.start_datetime`,
                [spaceId, range.start, range.end]
            ),
            query(
                `SELECT * FROM space_blocks
                 WHERE ($1::int IS NULL OR space_id = $1) AND start_datetime < $3 AND end_datetime > $2
                 ORDER BY start_datetime`,
                [spaceId, range.start, range.end]
            ),
            query(
                `SELECT * FROM space_availability WHERE ($1::int IS NULL OR space_id = $1)
                 ORDER BY space_id, day_of_week, start_time`,
                [spaceId]
            ),
            spaceId === null
                ? query('SELECT * FROM spaces WHERE is_active ORDER BY id')
                : query('SELECT * FROM spaces WHERE id = $1', [spaceId])
        ]);
        return res.json({
            from: req.query.from,
            to: req.query.to,
            reservations: reservations.rows,
            blocks: blocks.rows,
            availabilities: availabilities.rows,
            spaces: spaces.rows
        });
    })
);

module.exports = router;
