$ErrorActionPreference = "Stop"

Set-Location -LiteralPath $PSScriptRoot

if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
  Write-Host "没有找到 pnpm，请先安装 pnpm，或确认 pnpm 在 PATH 中。"
  Read-Host "按 Enter 退出"
  exit 1
}

Write-Host "开始构建 HandyNovel Windows 安装包..."
Write-Host "项目目录：$(Get-Location)"
Write-Host ""

pnpm run desktop:dist:win

Write-Host ""
Write-Host "构建完成。Windows 包位置："
if (Test-Path -LiteralPath "dist") {
  Get-ChildItem -LiteralPath "dist" -File |
    Where-Object { $_.Extension -in ".exe", ".zip" } |
    ForEach-Object { Write-Host $_.FullName }
} else {
  Write-Host "未找到 dist 目录。"
}

Write-Host ""
Read-Host "按 Enter 退出"
