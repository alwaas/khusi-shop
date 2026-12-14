param(
  [Parameter(Mandatory = $true)][string]$DumpFile,
  [string]$PgBin = "C:\Program Files\PostgreSQL\18\bin",
  [string]$PgHost = "127.0.0.1",
  [int]$PgPort = 5433,
  [string]$PgUser = "postgres",
  [string]$TargetDb = "khusi_erp_restore_verify"
)

$ErrorActionPreference = "Stop"
if (-not (Test-Path $DumpFile)) { throw "Dump file not found: $DumpFile" }

Write-Host "Creating clean restore database $TargetDb..."
& "$PgBin\psql.exe" -h $PgHost -p $PgPort -U $PgUser -d postgres -c "DROP DATABASE IF EXISTS `"$TargetDb`";"
if ($LASTEXITCODE -ne 0) { throw "Drop DB failed" }
& "$PgBin\psql.exe" -h $PgHost -p $PgPort -U $PgUser -d postgres -c "CREATE DATABASE `"$TargetDb`";"
if ($LASTEXITCODE -ne 0) { throw "Create DB failed" }

Write-Host "Restoring $DumpFile into $TargetDb..."
& "$PgBin\pg_restore.exe" -h $PgHost -p $PgPort -U $PgUser -d $TargetDb --no-owner --no-acl $DumpFile
if ($LASTEXITCODE -ne 0) { throw "pg_restore failed with exit code $LASTEXITCODE" }

Write-Host "Restore verification into $TargetDb completed successfully."
