param(
  [string]$PgBin = "C:\Program Files\PostgreSQL\18\bin",
  [string]$PgHost = "127.0.0.1",
  [int]$PgPort = 5433,
  [string]$PgUser = "postgres",
  [string]$DbName = "khusi_erp",
  [string]$BackupDir = ".\backups",
  [int]$RetentionDays = 14
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$outFile = Join-Path $BackupDir "khusi_erp_$timestamp.dump"

Write-Host "Starting PostgreSQL backup -> $outFile"
& "$PgBin\pg_dump.exe" -h $PgHost -p $PgPort -U $PgUser -Fc --no-owner --no-acl -f $outFile $DbName
if ($LASTEXITCODE -ne 0) { throw "pg_dump failed with exit code $LASTEXITCODE" }

$size = (Get-Item $outFile).Length
if ($size -le 0) { throw "Backup file is empty" }
Write-Host "Backup succeeded ($size bytes): $outFile"

$cutoff = (Get-Date).AddDays(-$RetentionDays)
Get-ChildItem -Path $BackupDir -Filter "khusi_erp_*.dump" | Where-Object { $_.LastWriteTime -lt $cutoff } | Remove-Item -Force
