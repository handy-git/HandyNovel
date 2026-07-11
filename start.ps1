$ErrorActionPreference = "Stop"

Set-Location -LiteralPath $PSScriptRoot

if (-not $env:ELECTRON_MIRROR) {
  $env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"
}

if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
  Write-Host "未找到 pnpm，请先安装 pnpm。"
  Read-Host "按 Enter 键退出"
  exit 1
}

Write-Host "正在构建 HandyNovel Windows x64 安装程序..."
Write-Host "项目目录：$(Get-Location)"
Write-Host ""

if (Test-Path -LiteralPath "dist") {
  Write-Host "正在清理旧的构建产物..."
  node -e "require('node:fs').rmSync('dist', { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })"
}

pnpm run desktop:dist:win

if ($LASTEXITCODE -ne 0) {
  Write-Host ""
  Write-Host "构建失败，退出代码：$LASTEXITCODE"
  Read-Host "按 Enter 键退出"
  exit $LASTEXITCODE
}

Write-Host ""
Write-Host "构建完成，Windows x64 安装程序位置："
if (Test-Path -LiteralPath "dist") {
  Get-ChildItem -LiteralPath "dist" -File -Filter "*.exe" |
    ForEach-Object { Write-Host $_.FullName }
} else {
  Write-Host "未找到 dist 目录。"
}

Write-Host ""
Read-Host "按 Enter 键退出"
