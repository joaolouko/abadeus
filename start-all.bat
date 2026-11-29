@echo off
setlocal
set "BASE_DIR=%~dp0"

echo ============================================================
echo   INICIANDO SISTEMA - GESTAO DE ESPACOS
echo ============================================================

if not exist "%BASE_DIR%api\.env" (
  echo ERRO: Configure api\.env a partir de api\.env.example e defina JWT_SECRET.
  pause
  exit /b 1
)

where docker >nul 2>&1
if errorlevel 1 (
  echo Docker nao encontrado: usando o PostgreSQL configurado em DATABASE_URL ^(api\.env^).
) else (
  echo Subindo PostgreSQL ^(docker compose^) e aguardando ficar pronto...
  pushd "%BASE_DIR%"
  docker compose up -d --wait postgres
  if errorlevel 1 (
    popd
    echo ERRO: Nao foi possivel iniciar o PostgreSQL. O Docker Desktop esta aberto?
    pause
    exit /b 1
  )
  popd
)

echo Criando o esquema e importando dados de demonstracao que ainda nao existam...
pushd "%BASE_DIR%api"
call npm run import-json
if errorlevel 1 (
  popd
  echo ERRO: A importacao falhou. Confira o PostgreSQL, DATABASE_URL em api\.env e os dados JSON.
  pause
  exit /b 1
)
popd

start "Backend API - Gestao de Espacos" cmd /k "cd /d ""%BASE_DIR%api"" && npm run dev"
timeout /t 3 /nobreak >nul
start "Frontend Next.js - Gestao de Espacos" cmd /k "cd /d ""%BASE_DIR%frontend"" && npm run dev"

echo ============================================================
echo   Frontend:  http://localhost:3000
echo   API REST:  http://localhost:3001
echo   Swagger:   http://localhost:3001/api-docs
echo   Login local: joao@email.com / 123456
echo   Troque a senha antes de qualquer uso real.
echo ============================================================
pause
