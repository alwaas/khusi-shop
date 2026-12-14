param(
  [string]$PgBin = "C:\Program Files\PostgreSQL\18\bin",
  [string]$DataDir = "$PSScriptRoot\..\.pgdata"
)

$resolvedData = [System.IO.Path]::GetFullPath($DataDir)
if (Test-Path "$resolvedData\postmaster.pid") {
  & "$PgBin\pg_ctl.exe" -D $resolvedData stop -m fast
} else {
  Write-Host "Local PostgreSQL cluster is not running."
}
