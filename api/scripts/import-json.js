// Importa os dados de demonstração de data/*.json, inserindo todo registro cujo id ainda não exista.
// Não substitui nem apaga registros existentes. A API já faz uma versão mais conservadora disso ao iniciar.
const { connectDatabase, closeDatabase } = require('../config/database');
const { seedDatabase } = require('../utils/seed');

async function main() {
    await connectDatabase();
    await seedDatabase({ onlyEmpty: false });
}

main()
    .catch((error) => {
        console.error('Falha ao importar os dados JSON:', error.message);
        process.exitCode = 1;
    })
    .finally(closeDatabase);
