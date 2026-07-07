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

if ! command -v npm >/dev/null 2>&1; then
  echo "没有找到 npm，请先安装 Node.js，或确认 npm 在 PATH 中。"
  exit 1
fi

echo "开始构建 HandyNovel macOS 安装包..."
echo "项目目录：$(pwd)"
echo

npm run desktop:dist:mac

echo
echo "构建完成。安装包在项目根目录："
ls -lh HandyNovel-mac-arm64.dmg HandyNovel-mac-arm64.zip 2>/dev/null || true
