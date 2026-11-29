const { query } = require('../config/database');

// Nunca selecione password_hash fora do login.
const USER_COLUMNS = 'id, name, email, role, cpf_cnpj, company_id, phone, created_at';

const HISTORY_JSON = `COALESCE((
    SELECT json_agg(json_build_object(
        'action', h.action,
        'from_status', h.from_status,
        'to_status', h.to_status,
        'changed_by', h.changed_by,
        'changed_at', h.changed_at,
        'note', h.note
    ) ORDER BY h.changed_at, h.id)
    FROM booking_status_history h
    WHERE h.booking_id = b.id
), '[]'::json) AS history`;

const BOOKING_SELECT = `SELECT b.*, ${HISTORY_JSON} FROM bookings b`;

async function findOne(table, id, db, columns = '*') {
    const { rows } = await query(`SELECT ${columns} FROM ${table} WHERE id = $1`, [id], db);
    return rows[0] || null;
}

async function exists(table, id, db) {
    const { rowCount } = await query(`SELECT 1 FROM ${table} WHERE id = $1`, [id], db);
    return rowCount > 0;
}

async function findBooking(id, db) {
    const { rows } = await query(`${BOOKING_SELECT} WHERE b.id = $1`, [id], db);
    return rows[0] || null;
}

async function insertHistory(db, bookingId, entry) {
    await query(
        `INSERT INTO booking_status_history (booking_id, action, from_status, to_status, changed_by, changed_at, note)
         VALUES ($1, $2, $3, $4, (SELECT id FROM users WHERE id = $5), COALESCE($6, now()), $7)`,
        [
            bookingId,
            entry.action,
            entry.from_status ?? null,
            entry.to_status,
            entry.changed_by ?? null,
            entry.changed_at ?? null,
            entry.note || null
        ],
        db
    );
}

async function count(table, column, value, db) {
    const { rows } = await query(`SELECT COUNT(*) AS total FROM ${table} WHERE ${column} = $1`, [value], db);
    return rows[0].total;
}

module.exports = { USER_COLUMNS, BOOKING_SELECT, findOne, exists, findBooking, insertHistory, count };
