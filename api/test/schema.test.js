// Testes de integração das restrições do banco. Cada teste roda numa transação desfeita no final,
// então não altera os dados. São ignorados quando o PostgreSQL (DATABASE_URL) não está acessível.
const test = require('node:test');
const assert = require('node:assert/strict');
const { pool, applySchema, closeDatabase } = require('../config/database');

let available = false;
test.before(async () => {
    try {
        await pool.query('SELECT 1');
        await applySchema();
        available = true;
    } catch {
        available = false;
    }
});
test.after(closeDatabase);

async function inRollback(t, operation) {
    if (!available) return t.skip('PostgreSQL indisponível');
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        await operation(client);
    } finally {
        await client.query('ROLLBACK');
        client.release();
    }
}
async function expectCode(client, sql, params, code) {
    await client.query('SAVEPOINT expect');
    await assert.rejects(client.query(sql, params), (error) => error.code === code);
    await client.query('ROLLBACK TO SAVEPOINT expect');
}
async function fixtures(client) {
    const user = (
        await client.query(
            `INSERT INTO users (name, email, password_hash, cpf_cnpj) VALUES ('Teste', 'Teste.Schema@Email.com', 'x', '111.222.333-44') RETURNING id`
        )
    ).rows[0].id;
    const space = (
        await client.query(`INSERT INTO spaces (name, capacity) VALUES ('Sala Teste Schema', 2) RETURNING id`)
    ).rows[0].id;
    return { user, space };
}

test('e-mail e CPF/CNPJ são únicos ignorando caixa e pontuação', (t) =>
    inRollback(t, async (client) => {
        await fixtures(client);
        await expectCode(
            client,
            `INSERT INTO users (name, email, password_hash) VALUES ('Outro', ' teste.schema@email.com ', 'x')`,
            [],
            '23505'
        );
        await expectCode(
            client,
            `INSERT INTO users (name, email, password_hash, cpf_cnpj) VALUES ('Outro', 'outro@x.com', 'x', '11122233344')`,
            [],
            '23505'
        );
    }));

test('nome de espaço é único por empresa, inclusive sem empresa', (t) =>
    inRollback(t, async (client) => {
        await fixtures(client);
        await expectCode(
            client,
            `INSERT INTO spaces (name, capacity) VALUES ('  sala  teste SCHEMA ', 3)`,
            [],
            '23505'
        );
    }));

test('reservas ativas não se sobrepõem; canceladas e intervalos adjacentes são permitidos', (t) =>
    inRollback(t, async (client) => {
        const { user, space } = await fixtures(client);
        const insert = `INSERT INTO bookings (space_id, user_id, start_datetime, end_datetime, status) VALUES ($1, $2, $3, $4, $5)`;
        await client.query(insert, [space, user, '2030-01-01T10:00Z', '2030-01-01T12:00Z', 'APPROVED']);
        await expectCode(client, insert, [space, user, '2030-01-01T11:00Z', '2030-01-01T13:00Z', 'PENDING'], '23P01');
        await client.query(insert, [space, user, '2030-01-01T11:00Z', '2030-01-01T13:00Z', 'CANCELLED']);
        await client.query(insert, [space, user, '2030-01-01T12:00Z', '2030-01-01T13:00Z', 'PENDING']);
    }));

test('rejeição exige justificativa e intervalos precisam ser válidos', (t) =>
    inRollback(t, async (client) => {
        const { user, space } = await fixtures(client);
        await expectCode(
            client,
            `INSERT INTO bookings (space_id, user_id, start_datetime, end_datetime, status) VALUES ($1, $2, '2030-01-02T10:00Z', '2030-01-02T11:00Z', 'REJECTED')`,
            [space, user],
            '23514'
        );
        await expectCode(
            client,
            `INSERT INTO bookings (space_id, user_id, start_datetime, end_datetime) VALUES ($1, $2, '2030-01-02T11:00Z', '2030-01-02T10:00Z')`,
            [space, user],
            '23514'
        );
    }));

test('disponibilidade valida dia da semana da data específica e duplicidades', (t) =>
    inRollback(t, async (client) => {
        const { space } = await fixtures(client);
        // 2026-11-15 é domingo (0).
        await expectCode(
            client,
            `INSERT INTO space_availability (space_id, day_of_week, start_time, end_time, valid_on) VALUES ($1, 3, '08:00', '10:00', '2026-11-15')`,
            [space],
            '23514'
        );
        const insert = `INSERT INTO space_availability (space_id, day_of_week, start_time, end_time) VALUES ($1, 1, '08:00', '10:00')`;
        await client.query(insert, [space]);
        await expectCode(client, insert, [space], '23505');
        const { rows } = await client.query('SELECT start_time FROM space_availability WHERE space_id = $1', [space]);
        assert.equal(rows[0].start_time, '08:00');
    }));

test('histórico é apagado em cascata com a reserva', (t) =>
    inRollback(t, async (client) => {
        const { user, space } = await fixtures(client);
        const booking = (
            await client.query(
                `INSERT INTO bookings (space_id, user_id, start_datetime, end_datetime) VALUES ($1, $2, '2030-01-03T10:00Z', '2030-01-03T11:00Z') RETURNING id`,
                [space, user]
            )
        ).rows[0].id;
        await client.query(
            `INSERT INTO booking_status_history (booking_id, action, to_status, changed_by) VALUES ($1, 'REQUESTED', 'PENDING', $2)`,
            [booking, user]
        );
        await client.query('DELETE FROM bookings WHERE id = $1', [booking]);
        const { rowCount } = await client.query('SELECT 1 FROM booking_status_history WHERE booking_id = $1', [
            booking
        ]);
        assert.equal(rowCount, 0);
    }));
