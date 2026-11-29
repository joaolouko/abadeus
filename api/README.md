# Gestão de Espaços — API

API REST em Node.js e Express para gerir usuários, empresas, espaços, disponibilidades e reservas. A persistência é feita em PostgreSQL com o driver `pg` (SQL parametrizado, sem ORM); o esquema está em `db/schema.sql` e é aplicado automaticamente ao iniciar; os ficheiros em `data/` contêm os dados de demonstração carregados automaticamente ao iniciar a API.

## Requisitos

- Node.js 18 ou superior e npm.
- PostgreSQL 15 ou superior (o `docker-compose.yml` da raiz sobe um PostgreSQL 16).

A ligação predefinida é `postgres://postgres:postgres@127.0.0.1:5433/gestao_espacos`; altere-a com `DATABASE_URL`.

Ao iniciar, a API popula o banco de demonstração, que tem contas para `ADMIN`, `CLIENT` e `RECEPTION`; os e-mails e a senha local constam na tabela do README da raiz. Os hashes bcrypt, e não as senhas em texto simples, são persistidos.

## Instalação e execução

Na pasta do projeto, instale as dependências:

```bash
npm install
```

Inicie o PostgreSQL antes da API:

```bash
npm run db:up   # equivale a docker compose up -d postgres na raiz
```

Arranque a aplicação:

```bash
npm start
```

Por omissão, a API fica disponível em `http://localhost:3001` e a documentação Swagger em `http://localhost:3001/api-docs`. Para usar outra porta, defina a variável `PORT`. Em desenvolvimento, pode usar `npm run dev`.

## Dados de demonstração

Ao iniciar, a API carrega os dados de `data/*.json` no PostgreSQL (`utils/seed.js`), sem apagar nem substituir nada:

- os usuários de demonstração que faltarem (comparados pelo e-mail) são sempre criados, para que o login de teste funcione;
- empresas, espaços, disponibilidades e reservas só são inseridos se a respectiva tabela estiver vazia, para que registros excluídos de propósito não reapareçam a cada reinício;
- registros que conflitem com dados únicos existentes ou apontem para referências inexistentes são ignorados com aviso;
- as sequências `IDENTITY` são ajustadas para que os novos cadastros continuem a numeração.

Defina `SEED_ON_START=false` no `.env` para desligar a carga automática. Comandos manuais:

```bash
npm run import-json   # insere todo registro de data/*.json cujo id ainda não exista
npm run reset-data    # DESTRUTIVO: esvazia as tabelas (TRUNCATE) e recarrega os dados de demonstração
```

## Rotas

| Método                  | Caminho                                           | Operação                                                                            |
| ----------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------- |
| GET, POST               | `/usuarios`                                       | Listar (filtros `?name=`, `?date=`) ou criar usuários                               |
| GET                     | `/usuarios/nome/:nome`                            | Pesquisar usuários por nome                                                         |
| GET                     | `/usuarios/data/:data`                            | Pesquisar usuários pela data de cadastro (`AAAA-MM-DD`)                             |
| GET, PUT, DELETE        | `/usuarios/:id`                                   | Consultar, atualizar ou remover um usuário                                          |
| GET, POST               | `/empresas`                                       | Listar (filtros `?name=`, `?date=`) ou criar empresas                               |
| GET                     | `/empresas/nome/:nome`                            | Pesquisar empresas por razão social ou nome fantasia                                |
| GET                     | `/empresas/data/:data`                            | Pesquisar empresas pela data de cadastro (`AAAA-MM-DD`)                             |
| GET, PUT, DELETE        | `/empresas/:id`                                   | Consultar, atualizar ou remover uma empresa                                         |
| GET, POST               | `/espacos`                                        | Listar (filtros `?name=`, `?company_id=`, `?type=`, `?is_active=`) ou criar espaços |
| GET                     | `/espacos/nome/:nome`                             | Pesquisar espaços por nome                                                          |
| GET, PUT, DELETE        | `/espacos/:id`                                    | Consultar, atualizar ou remover um espaço                                           |
| GET                     | `/disponibilidades`                               | Listar disponibilidades                                                             |
| GET                     | `/disponibilidades/data/:data`                    | Pesquisar disponibilidades por data (`AAAA-MM-DD`)                                  |
| GET, PUT, DELETE        | `/disponibilidades/:id`                           | Consultar, atualizar ou remover uma disponibilidade                                 |
| POST                    | `/disponibilidades`                               | Criar uma disponibilidade                                                           |
| GET, POST               | `/reservas`                                       | Listar ou criar reservas                                                            |
| GET                     | `/reservas/data/:data`                            | Pesquisar reservas por data (`AAAA-MM-DD`)                                          |
| GET, PUT, DELETE        | `/reservas/:id`                                   | Consultar, atualizar ou remover uma reserva                                         |
| GET                     | `/reservas/options`                               | Opções limitadas de solicitantes e espaços para a equipe                            |
| POST                    | `/reservas/:id/approve`                           | Aprovar uma solicitação (ADMIN)                                                     |
| POST                    | `/reservas/:id/reject`                            | Rejeitar com justificativa (ADMIN)                                                  |
| POST                    | `/reservas/:id/cancel`                            | Cancelar preservando o registro e o histórico                                       |
| GET                     | `/agenda?from=AAAA-MM-DD&to=AAAA-MM-DD`           | Agenda de até 62 dias (ADMIN/RECEPTION)                                             |
| GET, POST               | `/bloqueios`                                      | Consultar ou criar manutenção/evento interno                                        |
| GET, PUT, PATCH, DELETE | `/bloqueios/:id`                                  | Consultar, editar ou remover bloqueio                                               |
| GET                     | `/portal/spaces`                                  | Catálogo de espaços ativos (CLIENT)                                                 |
| GET                     | `/portal/availability?space_id=1&date=AAAA-MM-DD` | Consultar janelas e períodos ocupados (CLIENT)                                      |
| GET, POST               | `/portal/reservations`                            | Consultar reservas próprias ou solicitar espaço (CLIENT)                            |
| PATCH                   | `/portal/reservations/:id/cancel`                 | Cancelar apenas a própria reserva (CLIENT)                                          |

Os IDs numéricos foram preservados; os campos relacionais (`company_id`, `space_id`, `user_id`) são chaves estrangeiras e a API ainda aceita os aliases antigos (`empresaId`, `espacoId`, `usuarioId`) na entrada. Novos IDs vêm de colunas `GENERATED BY DEFAULT AS IDENTITY`. Os erros de validação retornam HTTP 400, referências inexistentes HTTP 404 e erros inesperados HTTP 500.

### Prevenção de cadastros duplicados

Índices únicos de expressão do PostgreSQL protegem contra duplicidades, inclusive com requisições concorrentes. São considerados duplicados: usuários com o mesmo e-mail (ignorando maiúsculas/minúsculas e espaços externos) ou CPF/CNPJ (comparado apenas pelos dígitos); empresas com o mesmo CNPJ (apenas dígitos); espaços com o mesmo nome na mesma empresa (ignorando caixa e espaços externos); e disponibilidades do mesmo espaço com o mesmo dia recorrente e horário, ou com a mesma data específica e horário. As disponibilidades só são consideradas iguais quando os limites de início e fim são iguais; a regra não bloqueia, por si só, intervalos parcialmente sobrepostos.

Uma atualização pode manter os identificadores do próprio registro, mas não pode assumir os dados únicos de outro. Conflitos retornam HTTP `409 Conflict` com uma mensagem indicando o campo duplicado (o `utils/errorHandler.js` traduz o nome da restrição violada).

### Perfis, reservas e bloqueios

`ADMIN` tem gestão completa e é o único perfil que aprova ou rejeita. `RECEPTION` opera reservas, agenda, espaços, disponibilidades, empresas e bloqueios, mas não pode gerir usuários nem alterar pedidos para `APPROVED`/`REJECTED`. `CLIENT` usa as rotas `/portal`; a API deriva a identidade do token JWT e limita as consultas e os cancelamentos às próprias reservas.

Novas solicitações começam em `PENDING`. As transições de estado permitidas são `PENDING → APPROVED/REJECTED/CANCELLED` e `APPROVED → CANCELLED`; a rejeição exige justificativa. Cada solicitação, edição, aprovação, rejeição e cancelamento é gravado em `booking_status_history` e devolvido no campo `history` da reserva. `POST /reservas/:id/cancel` cancela de forma lógica e mantém a trilha de auditoria; `DELETE /reservas/:id` apaga o registro definitivamente.

As pesquisas por data usam o dia completo no fuso `BUSINESS_TIMEZONE`. Exclusões que deixariam registros órfãos são recusadas com HTTP `409`: empresa com espaços ou usuários, espaço com disponibilidades, reservas ou bloqueios, e usuário com reservas (ou o próprio usuário autenticado). Disponibilidades exigem `end_time` posterior a `start_time`.

Espaços aceitam `equipment` como lista estruturada de textos. `Bloqueio` representa um período pontual `MAINTENANCE` ou `INTERNAL_EVENT`; a API recusa bloqueios que se sobreponham a uma reserva ativa ou a outro bloqueio e também recusa novas reservas que atinjam esses períodos. O endpoint de agenda combina reservas, janelas, espaços e bloqueios.

O dashboard calcula para o mês corrente as horas aprovadas, ocupação relativa às horas de disponibilidade publicadas, pendências, espaços ativos e horas de início com maior procura.

Para migrar dados de uma instalação MongoDB anterior, veja `npm run migrate:mongo-to-postgres` no README da raiz.

## Testes

```bash
npm test
```

O comando usa o executor de testes nativo do Node.js. `test/schema.test.js` valida as restrições do banco em transações desfeitas e é ignorado se o PostgreSQL não estiver acessível. A execução da API e do importador requer o PostgreSQL ativo.
