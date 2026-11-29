$ErrorActionPreference = 'Stop'
$baseDir = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host '============================================================' -ForegroundColor Cyan
Write-Host '  INICIANDO SISTEMA - GESTAO DE ESPACOS' -ForegroundColor Cyan
Write-Host '============================================================' -ForegroundColor Cyan

$apiEnv = Join-Path $baseDir 'api\.env'
if (-not (Test-Path $apiEnv)) {
    Write-Error 'Configure api\.env a partir de api\.env.example e defina JWT_SECRET.'
    exit 1
}

# PostgreSQL: usa o container do docker-compose.yml quando o Docker está disponível.
# Sem Docker, a API usa o servidor apontado por DATABASE_URL em api\.env.
$docker = Get-Command docker -ErrorAction SilentlyContinue
if ($docker) {
    Write-Host 'Subindo PostgreSQL (docker compose) e aguardando ficar pronto...' -ForegroundColor Yellow
    Push-Location $baseDir
    try {
        & docker compose up -d --wait postgres
        if ($LASTEXITCODE -ne 0) { throw 'Não foi possível iniciar o PostgreSQL. O Docker Desktop está aberto?' }
    } finally {
        Pop-Location
    }
} else {
    Write-Host 'Docker não encontrado: usando o PostgreSQL configurado em DATABASE_URL (api\.env).' -ForegroundColor Yellow
}

Write-Host 'Criando o esquema e importando dados de demonstração que ainda não existam...' -ForegroundColor Yellow
Push-Location (Join-Path $baseDir 'api')
try {
    & npm run import-json
    if ($LASTEXITCODE -ne 0) { throw 'A importação falhou. Confira o PostgreSQL, DATABASE_URL em api\.env e os dados JSON.' }
} finally {
    Pop-Location
}

Write-Host 'Iniciando API e frontend em modo de desenvolvimento...' -ForegroundColor Yellow
Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoExit', '-Command', 'npm run dev') -WorkingDirectory (Join-Path $baseDir 'api')
Start-Sleep -Seconds 2
Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoExit', '-Command', 'npm run dev') -WorkingDirectory (Join-Path $baseDir 'frontend')

Write-Host ''
Write-Host 'Frontend:  http://localhost:3000' -ForegroundColor White
Write-Host 'API REST:  http://localhost:3001' -ForegroundColor White
Write-Host 'Swagger:   http://localhost:3001/api-docs' -ForegroundColor White
Write-Host 'Login local: joao@email.com / 123456' -ForegroundColor White
Write-Host 'Troque a senha antes de qualquer uso real.' -ForegroundColor Yellow
