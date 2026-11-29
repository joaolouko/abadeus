# Gestão de Espaços

Aplicação full-stack para administrar usuários, empresas, espaços, disponibilidades e reservas. API REST Express e frontend Next.js, com persistência em **PostgreSQL** (modelo relacional da especificação técnica do SGEC).

## Tecnologias

- **API:** Node.js, Express, node-postgres (`pg`, SQL parametrizado sem ORM), JWT, bcryptjs, Swagger/OpenAPI 3.
- **Interface:** Next.js App Router, React, TypeScript, Axios e Tailwind CSS, com a identidade visual da Abadeus (marinho `#000134`, coral `#CC464D`, fonte Poppins — tokens em `frontend/app/globals.css`).
- **Banco:** PostgreSQL 16 — por padrão o container do `docker-compose.yml`, em `postgres://postgres:postgres@127.0.0.1:5433/gestao_espacos`.

## Pré-requisitos

- Node.js 20.9 ou superior e npm.
- Docker Desktop (recomendado) **ou** um PostgreSQL 15+ já instalado. O esquema usa a extensão `btree_gist`, que vem com o PostgreSQL padrão.

## Executar localmente

### 1. Iniciar o PostgreSQL

Na raiz do projeto:

```bash
docker compose up -d --wait postgres
```

O container expõe a porta **5433** no host (para não conflitar com um PostgreSQL local na 5432; troque com a variável `PG_HOST_PORT`). Os dados ficam no volume Docker `pg-data`.

Sem Docker, crie uma base `gestao_espacos` no seu PostgreSQL e aponte `DATABASE_URL` em `api/.env` para ela. As tabelas são criadas automaticamente pela API a partir de `api/db/schema.sql`.

### 2. Configurar e iniciar a API

Noutro terminal:

```bash
cd api
npm ci
cp .env.example .env
```

No PowerShell, use `Copy-Item .env.example .env` no lugar de `cp`. Abra `api/.env` e defina um segredo próprio para os tokens, por exemplo, gerando-o com:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Guarde o resultado em `JWT_SECRET` no ficheiro `api/.env`; não o publique nem o envie para o repositório. As restantes configurações mantêm os valores locais do exemplo. Inicie a API:

```bash
npm run dev
```

Ao iniciar, a API popula o banco automaticamente com os dados de demonstração de `api/data/*.json` (empresas, usuários, espaços, disponibilidades semanais e reservas). Nada é apagado ou substituído: os usuários de demonstração que faltarem são sempre criados, e as demais tabelas só recebem dados se estiverem vazias. Para desligar esse comportamento, defina `SEED_ON_START=false` em `api/.env`. Para executar em produção local, pode usar `npm start`.

- API: <http://localhost:3001>
- Swagger UI: <http://localhost:3001/api-docs>
- Especificação OpenAPI: <http://localhost:3001/swagger.json>

### 3. Iniciar o frontend

Noutro terminal:

```bash
cd frontend
npm ci
cp .env.example .env.local
npm run dev
```

No PowerShell, use `Copy-Item .env.example .env.local`. O exemplo aponta para `http://localhost:3001`; ajuste `NEXT_PUBLIC_API_URL` apenas se a API estiver noutra porta. A aplicação fica disponível em <http://localhost:3000>. Para um build de produção, use `npm run build` e depois `npm start`.

### Inicialização automática no Windows

Também pode executar `start-all.bat` ou `start-all.ps1` na raiz do projeto. O script sobe o PostgreSQL com `docker compose` (ou usa o `DATABASE_URL` configurado, se não houver Docker), executa `npm run import-json` na API e só depois inicia a API e o frontend. A importação é idempotente: cria os dados de demonstração que faltarem, incluindo o usuário administrador, sem substituir os registros existentes.

## Login de demonstração

Assim que a API inicia, a base de dados de demonstração inclui contas para testar cada perfil:

| Perfil    | E-mail                    | Senha local |
| --------- | ------------------------- | ----------- |
| ADMIN     | `joao@email.com`          | `123456`    |
| CLIENT    | `cliente.demo@email.com`  | `123456`    |
| CLIENT    | `maria@email.com`         | `123456`    |
| CLIENT    | `carlos@email.com`        | `123456`    |
| RECEPTION | `recepcao.demo@email.com` | `123456`    |

Essas credenciais são exclusivamente para avaliação/desenvolvimento local. Os usuários são inseridos no PostgreSQL pela própria API ao iniciar e as senhas são armazenadas como hashes bcrypt em `password_hash`; o hash nunca é devolvido pela API. Troque as credenciais antes de qualquer utilização real.

## Entidades e campos

Os nomes abaixo são as colunas das tabelas PostgreSQL e os campos enviados pela API. Os rótulos da interface permanecem em português.

| Tabela                                                         | Rota                |
| -------------------------------------------------------------- | ------------------- |
| `users`                                                        | `/usuarios`         |
| `companies`                                                    | `/empresas`         |
| `spaces`                                                       | `/espacos`          |
| `space_availability`                                           | `/disponibilidades` |
| `space_blocks`                                                 | `/bloqueios`        |
| `bookings` + `booking_status_history` (devolvido em `history`) | `/reservas`         |

| Entidade                               | Campos principais                                                                                                                                                                                                                                 |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Usuários (`/usuarios`)                 | `id`, `name`, `email`, `password_hash` (somente persistência), `role` (`ADMIN`, `CLIENT`, `RECEPTION`), `cpf_cnpj`, `company_id`, `created_at`; `phone` é mantido como campo opcional de compatibilidade.                                         |
| Empresas (`/empresas`)                 | `id`, `corporate_name`, `trade_name`, `cnpj`, `phone`, `created_at`; `email` continua opcional para compatibilidade com o cadastro anterior.                                                                                                      |
| Espaços (`/espacos`)                   | `id`, `name`, `type` (`COWORKING`, `LAB`, `MEETING_ROOM`), `capacity`, `description`, `equipment` (lista de equipamentos), `is_active`, `company_id` (referência numérica à empresa).                                                             |
| Disponibilidades (`/disponibilidades`) | `id`, `space_id`, `day_of_week` (0 domingo a 6 sábado), `start_time`, `end_time`, `is_external_allowed`. `valid_on` é uma extensão opcional para conservar disponibilidades legadas de uma data específica; sem ela, a disponibilidade é semanal. |
| Reservas (`/reservas`)                 | `id`, `space_id`, `user_id`, `start_datetime`, `end_datetime`, `status` (`PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`), `rejection_reason`, `created_at`, `history` (trilha de alterações).                                                     |
| Bloqueios (`/bloqueios`)               | `id`, `space_id`, `kind` (`MAINTENANCE` ou `INTERNAL_EVENT`), título/descrição, início/fim e responsável.                                                                                                                                         |

`id` são colunas `IDENTITY` e as referências são chaves estrangeiras reais (`REFERENCES`). Datas de reservas são `TIMESTAMPTZ` e trafegam como ISO 8601 em UTC; `start_time`/`end_time` são `TIME` (devolvidos como `HH:MM`) e `valid_on` é `DATE` (`AAAA-MM-DD`).

## Rotas principais

Todas as rotas de gestão continuam sob os caminhos anteriores e exigem token Bearer obtido em `POST /auth/login`. `ADMIN` e `RECEPTION` podem usar as rotas de gestão; a gestão de usuários é restrita a `ADMIN`.

- Autenticação: `POST /auth/login`, `GET /auth/me`, `POST /auth/logout`.
- Dashboard: `GET /dashboard/stats`.
- Portal CLIENT: `GET /portal/spaces`, `GET /portal/availability`, `GET/POST /portal/reservations` e cancelamento de reservas próprias.
- Agenda: `GET /agenda?from=AAAA-MM-DD&to=AAAA-MM-DD`; visualizações mensais, semanais e diárias no frontend.
- Manutenção e eventos internos: CRUD em `/bloqueios`, com validação de conflito no backend.
- CRUD de usuários, empresas, espaços, disponibilidades e reservas: `GET /`, `GET /:id`, `POST /`, `PUT /:id`, `PATCH /:id`, `DELETE /:id` nos respetivos caminhos.
- Busca por nome (parcial, sem diferenciar maiúsculas/minúsculas): `GET /usuarios/nome/:nome`, `GET /empresas/nome/:nome` (razão social ou nome fantasia) e `GET /espacos/nome/:nome`; também por `?name=` na listagem.
- Busca por data (`AAAA-MM-DD`, no fuso `BUSINESS_TIMEZONE`): `GET /reservas/data/:data` (início da reserva), `GET /disponibilidades/data/:data`, `GET /usuarios/data/:data` e `GET /empresas/data/:data` (data de cadastro).
- Exclusões com vínculos são recusadas com HTTP `409`: empresa com espaços/usuários, espaço com disponibilidades/reservas/bloqueios e usuário com reservas (ou o próprio usuário autenticado).

`ADMIN` possui gestão completa e pode aprovar/rejeitar reservas. `RECEPTION` controla a operação sem acesso à gestão de usuários nem poder de aprovação. `CLIENT` recebe um portal separado, só pode solicitar/cancelar reservas próprias e nunca define o próprio `user_id` ou estado da reserva.

Toda solicitação inicia em `PENDING`; a equipe ADMIN pode aprovar ou rejeitar, com justificativa obrigatória para rejeição. O cancelamento (`POST /reservas/:id/cancel`) mantém a reserva e seu histórico; `DELETE /reservas/:id` apaga o registro definitivamente. Os bloqueios de manutenção e eventos são gravados em `space_blocks` e entram tanto na agenda quanto na verificação de disponibilidade.

### Prevenção de cadastros duplicados

Índices únicos de expressão no PostgreSQL impedem usuários com e-mail ou CPF/CNPJ repetido, empresas com CNPJ repetido, espaços com o mesmo nome dentro da mesma empresa e disponibilidades com o mesmo espaço/dia (ou data específica) e horário. Comparações de e-mail e nomes ignoram caixa e espaços; CPF/CNPJ são comparados pelos dígitos. Criar ou atualizar com uma chave já usada por outro registro retorna HTTP `409 Conflict` (a API traduz o nome da restrição violada numa mensagem amigável). Por serem do próprio banco, as regras valem também para requisições simultâneas.

### Validação automática de reservas

Ao criar ou alterar uma reserva ativa (`PENDING`/`APPROVED`), a API exige uma disponibilidade aplicável ao `space_id`, à data e ao dia da semana. O intervalo completo, incluindo sua duração, precisa caber em uma única janela. Reservas no mesmo espaço não podem se sobrepor; os intervalos são semiabertos, então uma reserva pode começar exatamente quando a anterior termina. Reservas `REJECTED`/`CANCELLED` não ocupam o recurso. Conflitos ou horários fora da janela retornam HTTP `409`.

**Uso externo (`is_external_allowed`):** solicitantes externos (perfil `CLIENT` — autônomos, pesquisadores e empresas) só podem reservar dentro de janelas com `is_external_allowed = true`. Janelas com `false` ficam reservadas para uso interno: a API recusa a reserva de um `CLIENT` nelas com HTTP `409` (inclusive quando a equipe registra a reserva em nome dele) e o portal do solicitante nem as exibe. A regra é reavaliada ao trocar o espaço, o horário, o solicitante ou ao aprovar a reserva.

O horário de negócio usa `BUSINESS_TIMEZONE` (por padrão `America/Sao_Paulo`, configurável em `api/.env`). A validação é executada no backend dentro de uma transação que trava a linha do espaço (`SELECT ... FOR UPDATE`), o que serializa operações concorrentes por espaço mesmo com várias instâncias da API. Como garantia extra, a restrição `bookings_no_overlap` (`EXCLUDE USING gist`) impede no próprio banco duas reservas `PENDING`/`APPROVED` sobrepostas no mesmo espaço.

A criação de usuário recebe `password` (texto simples apenas no request protegido); o backend gera o hash. Nunca envie nem defina `password_hash` pelo frontend. Os dados de resposta e `/auth/me` não incluem credenciais.

## Migrar dados do MongoDB para o PostgreSQL

Se você já usava a versão MongoDB e quer levar os dados, **faça primeiro uma cópia de segurança**:

```bash
mongodump --uri="mongodb://127.0.0.1:27017/gestao_espacos" --out=./backup-antes-da-migracao
```

Com o MongoDB antigo e o PostgreSQL no ar:

```bash
cd api
npm install --no-save mongodb
npm run migrate:mongo-to-postgres
```

O script lê `MONGODB_URI`/`MONGODB_DATABASE` (padrão `mongodb://127.0.0.1:27017` e `gestao_espacos`) e grava no `DATABASE_URL`. Ele:

- copia empresas, usuários, espaços, disponibilidades, bloqueios e reservas **preservando os ids numéricos**, e transforma o `history` embutido em linhas de `booking_status_history`;
- reconhece os campos legados em português (`nome`, `telefone`, `senha`, `espacoId`, `horaInicio`...), converte senhas em texto puro para bcrypt e traduz status antigos (`confirmada` → `APPROVED` etc.);
- ignora registros cujo id já exista no PostgreSQL ou que violem alguma regra (duplicidade, referência ausente, sobreposição), listando cada um no final — pode ser executado de novo com segurança;
- roda numa única transação e **não altera o MongoDB**.

Em base nova, não é necessário migrar; use apenas `npm run import-json` para dados de demonstração. `npm run reset-data` é destrutivo: esvazia as tabelas (`TRUNCATE`) e recarrega os JSON de amostra. Execute-o somente quando aceitar perder esses dados.

## Testes

```bash
cd api
npm test
```

Os testes unitários e da especificação Swagger não exigem banco; `test/schema.test.js` valida as restrições do PostgreSQL dentro de transações desfeitas (é ignorado se o banco estiver fora do ar). O teste E2E (`E2E_ADMIN_PASSWORD=123456 npm run test:e2e`) pode criar, atualizar e excluir registos; execute-o apenas contra uma base descartável e nunca contra dados que queira preservar:

```bash
cd api
npm run test:e2e
```

Frontend:

```bash
cd frontend
npm run lint
npm run build
```

## Formatação de código

O projeto usa [Prettier](https://prettier.io/) com a configuração da raiz (`.prettierrc.json`): na API, 4 espaços e aspas simples; no frontend, 2 espaços e aspas duplas. O `.editorconfig` alinha o editor às mesmas regras e o `.gitattributes` normaliza os finais de linha. Em cada pasta (`api` ou `frontend`):

```bash
npm run format        # aplica a formatação
npm run format:check  # apenas verifica
```

## Arquivos de configuração

- `api/.env.example`: porta, `DATABASE_URL` do PostgreSQL, fuso de negócio (`BUSINESS_TIMEZONE`) e variável para segredo JWT.
- `frontend/.env.example`: URL pública da API.
- `docker-compose.yml`: container PostgreSQL 16 de desenvolvimento.
- `api/db/schema.sql`: esquema relacional (tabelas, chaves estrangeiras, restrições e índices), aplicado de forma idempotente a cada inicialização da API.

Não inclua `.env`, `.env.local`, `node_modules`, `.next` ou cópias de segurança no arquivo de entrega.
