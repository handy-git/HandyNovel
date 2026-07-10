$ErrorActionPreference = "Stop"

Set-Location -LiteralPath $PSScriptRoot

if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
  Write-Host "pnpm not found. Please install pnpm first."
  Read-Host "Press Enter to exit"
  exit 1
}

Write-Host "Building HandyNovel Windows installer..."
Write-Host "Project directory: $(Get-Location)"
Write-Host ""

pnpm run desktop:dist:win

Write-Host ""
Write-Host "Build complete. Windows package location:"
if (Test-Path -LiteralPath "dist") {
  Get-ChildItem -LiteralPath "dist" -File |
    Where-Object { $_.Extension -in ".exe", ".zip" } |
    ForEach-Object { Write-Host $_.FullName }
} else {
  Write-Host "dist directory not found."
}

Write-Host ""
Read-Host "Press Enter to exit"