const path = require('path');
const { pool, query, withTransaction } = require('../config/database');
const { insertHistory } = require('../db/repositories');
const convert = require('./canonicalize');

const DATA_DIR = path.join(__dirname, '..', 'data');
const SEED_ACTOR_ID = 1; // usuário ADMIN de demonstração, registrado como autor do histórico inicial

const TABLES = [
    {
        file: 'empresas',
        table: 'companies',
        convert: convert.company,
        columns: ['id', 'corporate_name', 'trade_name', 'cnpj', 'phone', 'email', 'created_at']
    },
    {
        file: 'usuarios',
        table: 'users',
        convert: (row) => convert.user(row, { requirePassword: true }),
        columns: ['id', 'name', 'email', 'password_hash', 'role', 'cpf_cnpj', 'company_id', 'phone', 'created_at']
    },
    {
        file: 'espacos',
        table: 'spaces',
        convert: convert.space,
        columns: ['id', 'name', 'type', 'capacity', 'description', 'equipment', 'is_active', 'company_id']
    },
    {
        file: 'disponibilidades',
        table: 'space_availability',
        convert: convert.availability,
        columns: ['id', 'space_id', 'day_of_week', 'start_time', 'end_time', 'is_external_allowed', 'valid_on']
    },
    {
        file: 'reservas',
        table: 'bookings',
        convert: (row) => withInitialHistory(row, convert.reservation(row)),
        columns: [
            'id',
            'space_id',
            'user_id',
            'start_datetime',
            'end_datetime',
            'status',
            'rejection_reason',
            'created_at'
        ]
    }
];
const SKIPPABLE = new Set(['23505', '23503', '23P01', '23514', '23502']);

function loadRows(name) {
    const filename = path.join(DATA_DIR, `${name}.json`);
    delete require.cache[require.resolve(filename)];
    const rows = require(filename);
    if (!Array.isArray(rows)) throw new Error(`${filename} deve conter uma lista JSON`);
    return rows;
}

function withInitialHistory(source, reservation) {
    if (Array.isArray(source.history) && source.history.length) return { ...reservation, history: source.history };
    const requestedAt = reservation.created_at || new Date();
    const history = [
        {
            action: 'REQUESTED',
            from_status: null,
            to_status: 'PENDING',
            changed_by: SEED_ACTOR_ID,
            changed_at: requestedAt,
            note: 'Dados de demonstração'
        }
    ];
    if (reservation.status !== 'PENDING') {
        history.push({
            action: reservation.status,
            from_status: 'PENDING',
            to_status: reservation.status,
            changed_by: SEED_ACTOR_ID,
            changed_at: requestedAt,
            note: reservation.rejection_reason || null
        });
    }
    return { ...reservation, history };
}

/** Ajusta a sequência IDENTITY para depois do maior id existente. */
async function syncSequence(table, db = pool) {
    await query(
        `SELECT setval(pg_get_serial_sequence($1, 'id'), COALESCE((SELECT MAX(id) FROM ${table}), 0) + 1, false)`,
        [table],
        db
    );
}

/**
 * Insere uma linha (num SAVEPOINT) e devolve o id criado, ou null se o id já existir.
 * Violações de restrição (duplicidade, referência ausente, sobreposição...) lançam um erro com
 * `skipped = true` e o motivo em `detail`, sem abortar a transação.
 */
async function insertRow(db, table, columns, row) {
    if (row.id !== undefined && row.id !== null) {
        const { rowCount } = await db.query(`SELECT 1 FROM ${table} WHERE id = $1`, [row.id]);
        if (rowCount) return null;
    }
    const values = columns.map((column) => row[column] ?? null);
    const placeholders = columns.map((_, index) => `$${index + 1}`).join(', ');
    await db.query('SAVEPOINT seed_row');
    try {
        const { rows } = await db.query(
            `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders}) RETURNING id`,
            values
        );
        await db.query('RELEASE SAVEPOINT seed_row');
        return rows[0]?.id ?? null;
    } catch (error) {
        await db.query('ROLLBACK TO SAVEPOINT seed_row');
        if (!SKIPPABLE.has(error.code)) throw error;
        error.skipped = true;
        throw error;
    }
}

/**
 * Popula o PostgreSQL com os dados de demonstração de `data/*.json` sem apagar nada.
 *
 * - `onlyEmpty: true` (padrão na inicialização da API): usuários de demonstração ausentes são sempre
 *   criados (comparando pelo e-mail); as demais tabelas só recebem dados se estiverem vazias, para
 *   não reaparecerem registros que você excluiu de propósito.
 * - `onlyEmpty: false` (npm run import-json): insere todo registro cujo `id` ainda não exista.
 *
 * Registros que conflitam com dados únicos já existentes ou apontam para referências ausentes são
 * ignorados com aviso, sem interromper o processo.
 */
async function seedDatabase({ onlyEmpty = true, logger = console } = {}) {
    const summary = {};
    await withTransaction(async (db) => {
        for (const { file, table, convert: convertRow, columns } of TABLES) {
            const isUsers = table === 'users';
            if (onlyEmpty && !isUsers) {
                const { rowCount } = await db.query(`SELECT 1 FROM ${table} LIMIT 1`);
                if (rowCount) {
                    summary[file] = 'já possui dados';
                    continue;
                }
            }
            let created = 0;
            for (const source of loadRows(file)) {
                const row = await convertRow(source);
                if (isUsers) {
                    const byEmail = await db.query('SELECT 1 FROM users WHERE lower(btrim(email)) = $1', [row.email]);
                    if (byEmail.rowCount) continue;
                    const byId = await db.query('SELECT 1 FROM users WHERE id = $1', [row.id]);
                    // O id do usuário de demonstração já está em uso por outra pessoa: usa o próximo livre.
                    if (byId.rowCount) {
                        await syncSequence(table, db);
                        delete row.id;
                    }
                }
                const insertColumns = columns.filter((column) => row[column] !== undefined);
                try {
                    const id = await insertRow(db, table, insertColumns, row);
                    if (id === null) continue;
                    if (table === 'bookings') for (const entry of row.history) await insertHistory(db, id, entry);
                    created += 1;
                } catch (error) {
                    if (!error.skipped) throw error;
                    logger.warn(`Seed ${file} id=${row.id} ignorado: ${error.detail || error.message}`);
                }
            }
            await syncSequence(table, db);
            summary[file] = `${created} criado(s)`;
        }
    });
    logger.log(
        `Dados de demonstração: ${Object.entries(summary)
            .map(([name, result]) => `${name} ${result}`)
            .join('; ')}`
    );
    return summary;
}

module.exports = { seedDatabase, syncSequence, insertRow };
