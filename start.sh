#!/usr/bin/env bash

set -e

cd "$(dirname "$0")"

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

if [ -f "$HOME/.zprofile" ]; then
  # shellcheck source=/dev/null
  . "$HOME/.zprofile"
fi

if [ -f "$HOME/.zshrc" ]; then
  # shellcheck source=/dev/null
  . "$HOME/.zshrc"
fi

if ! command -v pnpm >/dev/null 2>&1; then
  echo "没有找到 pnpm，请先安装 pnpm，或确认 pnpm 在 PATH 中。"
  exit 1
fi

echo "开始构建 HandyNovel macOS 安装包..."
echo "项目目录：$(pwd)"
echo

pnpm run desktop:dist:mac

echo
echo "构建完成。安装包位置："
ls -lh dist/HandyNovel-mac-arm64.dmg
