require('dotenv').config();
const express = require('express');
const cors = require('cors');
const swaggerUi = require('swagger-ui-express');
const { connectDatabase } = require('./config/database');
const { seedDatabase } = require('./utils/seed');
const errorHandler = require('./utils/errorHandler');
const { authenticate, authorize } = require('./middleware/auth');
const swaggerSpecSource = require('./swagger.json');
const authRoutes = require('./routes/auth');
const dashboardRoutes = require('./routes/dashboard');
const usuariosRoutes = require('./routes/usuarios');
const empresasRoutes = require('./routes/empresas');
const espacosRoutes = require('./routes/espacos');
const disponibilidadesRoutes = require('./routes/disponibilidades');
const reservasRoutes = require('./routes/reservas');
const portalRoutes = require('./routes/portal');
const bloqueiosRoutes = require('./routes/bloqueios');
const agendaRoutes = require('./routes/agenda');
const app = express();
const port = Number(process.env.PORT) || 3001;
app.use(cors());
app.use(express.json());
app.use('/auth', authRoutes);
app.use('/portal', authenticate, authorize('CLIENT'), portalRoutes);
const staffAuth = [authenticate, authorize('ADMIN', 'RECEPTION')];
app.use('/dashboard', ...staffAuth, dashboardRoutes);
app.use('/usuarios', authenticate, authorize('ADMIN'), usuariosRoutes);
app.use('/empresas', ...staffAuth, empresasRoutes);
app.use('/espacos', ...staffAuth, espacosRoutes);
app.use('/disponibilidades', ...staffAuth, disponibilidadesRoutes);
app.use('/reservas', ...staffAuth, reservasRoutes);
app.use('/bloqueios', ...staffAuth, bloqueiosRoutes);
app.use('/agenda', ...staffAuth, agendaRoutes);
const swaggerSpec = { ...swaggerSpecSource, servers: [{ url: `http://localhost:${port}` }] };
app.get('/swagger.json', (_req, res) => res.json(swaggerSpec));
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
app.use((_req, res) => res.status(404).json({ mensagem: 'Rota não encontrada' }));
app.use(errorHandler);
async function startServer() {
    await connectDatabase();
    if (process.env.SEED_ON_START !== 'false') {
        try {
            await seedDatabase();
        } catch (error) {
            console.error(`Não foi possível carregar os dados de demonstração: ${error.message}`);
        }
    }
    return app.listen(port, () => {
        console.log(`Servidor rodando em http://localhost:${port}`);
        console.log(`Documentação Swagger em http://localhost:${port}/api-docs`);
    });
}
if (require.main === module)
    startServer().catch((error) => {
        if (/^[0-9A-Z]{5}$/.test(error.code || '')) console.error(`Erro do banco [${error.code}]: ${error.message}`);
        else
            console.error(
                'Não foi possível iniciar a aplicação. Verifique se o PostgreSQL está ativo e a variável DATABASE_URL em api/.env.'
            );
        process.exitCode = 1;
    });
module.exports = { app, startServer };
