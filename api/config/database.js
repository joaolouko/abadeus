require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Pool, types } = require('pg');

// DATE e TIME voltam como texto ("2026-11-20" e "09:30") para não sofrerem conversão de fuso.
types.setTypeParser(types.builtins.DATE, (value) => value);
types.setTypeParser(types.builtins.TIME, (value) => value.slice(0, 5));
// COUNT(*) devolve BIGINT; os volumes deste sistema cabem com folga em Number.
types.setTypeParser(types.builtins.INT8, (value) => Number(value));

const DATABASE_URL = process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5433/gestao_espacos';
const SCHEMA_FILE = path.join(__dirname, '..', 'db', 'schema.sql');

const pool = new Pool({ connectionString: DATABASE_URL, options: '-c TimeZone=UTC' });

/** Executa uma consulta no pool ou no cliente de transação informado. */
async function query(text, params = [], db = pool) {
    return db.query(text, params);
}

/** Executa `operation(client)` dentro de uma transação; faz ROLLBACK em caso de erro. */
async function withTransaction(operation) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const result = await operation(client);
        await client.query('COMMIT');
        return result;
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
    } finally {
        client.release();
    }
}

async function applySchema(db = pool) {
    await db.query(fs.readFileSync(SCHEMA_FILE, 'utf8'));
}

async function connectDatabase() {
    await applySchema();
    const { rows } = await pool.query('SELECT current_database() AS name');
    console.log(`PostgreSQL conectado ao banco ${rows[0].name}; esquema verificado`);
}

async function closeDatabase() {
    await pool.end();
}

module.exports = { pool, query, withTransaction, applySchema, connectDatabase, closeDatabase, DATABASE_URL };
