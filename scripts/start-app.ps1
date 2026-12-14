$ErrorActionPreference = "Stop"
$root = [System.IO.Path]::GetFullPath("$PSScriptRoot\..")
Set-Location $root

if (-not (Test-Path ".env")) {
  Copy-Item ".env.example" ".env"
}

& "$PSScriptRoot\start-local-db.ps1"
pnpm exec prisma migrate deploy
pnpm run prisma:seed

if (-not (Test-Path ".next\BUILD_ID")) {
  pnpm run build
}

Write-Host "Starting Khusi ERP on http://localhost:3000 ..."
pnpm run start
