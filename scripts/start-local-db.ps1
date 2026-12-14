param(
  [string]$PgBin = "C:\Program Files\PostgreSQL\18\bin",
  [string]$DataDir = "$PSScriptRoot\..\.pgdata",
  [int]$Port = 5433
)

$ErrorActionPreference = "Stop"
$resolvedData = [System.IO.Path]::GetFullPath($DataDir)

if (-not (Test-Path "$PgBin\pg_ctl.exe")) {
  throw "PostgreSQL 18 binaries not found at $PgBin. Install PostgreSQL or pass -PgBin."
}

if (-not (Test-Path "$resolvedData\PG_VERSION")) {
  Write-Host "Initializing local PostgreSQL cluster at $resolvedData..."
  & "$PgBin\initdb.exe" -D $resolvedData -U postgres -A trust -E UTF8 --no-locale
  if ($LASTEXITCODE -ne 0) { throw "initdb failed" }
}

& "$PgBin\pg_isready.exe" -h 127.0.0.1 -p $Port 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
  Write-Host "Starting PostgreSQL on 127.0.0.1:$Port..."
  & "$PgBin\pg_ctl.exe" -D $resolvedData -l "$resolvedData\postgres.log" -o "-p $Port" start
  if ($LASTEXITCODE -ne 0) { throw "pg_ctl start failed" }
} else {
  Write-Host "PostgreSQL already running on 127.0.0.1:$Port."
}

$existing = & "$PgBin\psql.exe" -h 127.0.0.1 -p $Port -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname='khusi_erp';"
if ($existing -ne "1") {
  Write-Host "Creating database khusi_erp..."
  & "$PgBin\psql.exe" -h 127.0.0.1 -p $Port -U postgres -c "CREATE DATABASE khusi_erp;"
}

$existingTest = & "$PgBin\psql.exe" -h 127.0.0.1 -p $Port -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname='khusi_erp_test';"
if ($existingTest -ne "1") {
  Write-Host "Creating database khusi_erp_test..."
  & "$PgBin\psql.exe" -h 127.0.0.1 -p $Port -U postgres -c "CREATE DATABASE khusi_erp_test;"
}

Write-Host "PostgreSQL ready at 127.0.0.1:$Port."
