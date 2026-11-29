// Copia os dados do MongoDB antigo para o PostgreSQL, preservando os ids numéricos.
//
// - Lê as coleções usuarios, empresas, espacos, disponibilidades, bloqueios e reservas (com o histórico
//   embutido) e grava nas tabelas companies, users, spaces, space_availability, space_blocks, bookings
//   e booking_status_history.
// - Não apaga nada no MongoDB nem no PostgreSQL. Registros cujo id já exista no PostgreSQL são ignorados,
//   então o script pode ser executado novamente com segurança.
// - Tudo roda numa única transação: se algo inesperado falhar, nada é gravado.
//
// Requisitos: `npm install --no-save mongodb` e as variáveis MONGODB_URI / MONGODB_DATABASE (padrões abaixo).
// Uso: npm run migrate:mongo-to-postgres
const { connectDatabase, closeDatabase, withTransaction } = require('../config/database');
const { insertHistory } = require('../db/repositories');
const { syncSequence, insertRow } = require('../utils/seed');
const convert = require('../utils/canonicalize');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017';
const MONGODB_DATABASE = process.env.MONGODB_DATABASE || 'gestao_espacos';

const block = (doc) => ({
    id: doc.id,
    space_id: doc.space_id,
    kind: doc.kind,
    title: doc.title,
    description: doc.description || '',
    start_datetime: doc.start_datetime,
    end_datetime: doc.end_datetime,
    created_by: doc.created_by ?? null,
    created_at: doc.created_at ?? new Date()
});

// A ordem respeita as chaves estrangeiras.
const PLAN = [
    {
        collection: 'empresas',
        table: 'companies',
        convert: convert.company,
        columns: ['id', 'corporate_name', 'trade_name', 'cnpj', 'phone', 'email', 'created_at']
    },
    {
        collection: 'usuarios',
        table: 'users',
        convert: (doc) => convert.user(doc, { requirePassword: true }),
        columns: ['id', 'name', 'email', 'password_hash', 'role', 'cpf_cnpj', 'company_id', 'phone', 'created_at']
    },
    {
        collection: 'espacos',
        table: 'spaces',
        convert: convert.space,
        columns: ['id', 'name', 'type', 'capacity', 'description', 'equipment', 'is_active', 'company_id']
    },
    {
        collection: 'disponibilidades',
        table: 'space_availability',
        convert: convert.availability,
        columns: ['id', 'space_id', 'day_of_week', 'start_time', 'end_time', 'is_external_allowed', 'valid_on']
    },
    {
        collection: 'bloqueios',
        table: 'space_blocks',
        convert: block,
        columns: [
            'id',
            'space_id',
            'kind',
            'title',
            'description',
            'start_datetime',
            'end_datetime',
            'created_by',
            'created_at'
        ]
    },
    {
        collection: 'reservas',
        table: 'bookings',
        convert: (doc) => ({ ...convert.reservation(doc), history: Array.isArray(doc.history) ? doc.history : [] }),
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

async function main() {
    let MongoClient;
    try {
        ({ MongoClient } = require('mongodb'));
    } catch {
        throw new Error('Pacote "mongodb" ausente. Rode `npm install --no-save mongodb` antes da migração.');
    }
    const mongo = new MongoClient(MONGODB_URI);
    await mongo.connect();
    try {
        await connectDatabase();
        const source = mongo.db(MONGODB_DATABASE);
        await withTransaction(async (db) => {
            for (const { collection, table, convert: convertDoc, columns } of PLAN) {
                let migrated = 0;
                const skipped = [];
                for await (const doc of source.collection(collection).find({}).sort({ id: 1 })) {
                    const row = await convertDoc(doc);
                    if (!Number.isSafeInteger(row.id)) {
                        skipped.push(`_id=${doc._id} sem id numérico`);
                        continue;
                    }
                    try {
                        const id = await insertRow(db, table, columns, row);
                        if (id === null) {
                            skipped.push(`id=${row.id} já existe`);
                            continue;
                        }
                        if (table === 'bookings') for (const entry of row.history) await insertHistory(db, id, entry);
                        migrated += 1;
                    } catch (error) {
                        if (!error.skipped) throw error;
                        skipped.push(`id=${row.id}: ${error.detail || error.message}`);
                    }
                }
                await syncSequence(table, db);
                console.log(`${collection} → ${table}: ${migrated} migrado(s), ${skipped.length} ignorado(s)`);
                for (const reason of skipped.slice(0, 20)) console.log(`   - ${reason}`);
                if (skipped.length > 20) console.log(`   ... e mais ${skipped.length - 20}`);
            }
        });
        console.log('Migração concluída. O MongoDB não foi alterado.');
    } finally {
        await mongo.close();
    }
}

main()
    .catch((error) => {
        console.error('Falha na migração Mongo → PostgreSQL:', error.message);
        process.exitCode = 1;
    })
    .finally(closeDatabase);
