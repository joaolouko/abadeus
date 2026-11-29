// DESTRUTIVO: apaga os registros das tabelas de negócio e reimporta os JSONs de data/.
// Execute somente após backup e autorização explícita. Este script não é executado por testes.
const { connectDatabase, closeDatabase, query } = require('../config/database');
const { seedDatabase } = require('../utils/seed');

async function main() {
    await connectDatabase();
    console.warn('ATENÇÃO: reset-data é destrutivo e apagará os registros das tabelas de negócio.');
    await query(
        `TRUNCATE booking_status_history, bookings, space_blocks, space_availability, spaces, users, companies
         RESTART IDENTITY CASCADE`
    );
    await seedDatabase({ onlyEmpty: false });
}

main()
    .catch((error) => {
        console.error('Falha ao resetar os dados:', error.message);
        process.exitCode = 1;
    })
    .finally(closeDatabase);
