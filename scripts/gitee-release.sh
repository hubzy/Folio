#!/bin/zsh
set -euo pipefail

# Folio Gitee Release 发布脚本
# 用法：scripts/gitee-release.sh <版本号，如 2.1.0> [Gitee 用户名/仓库]
# 前置：
#   1. Gitee 仓库已建好（默认 hubzy/folio，可用环境变量 FOLIO_GITEE_REPO 覆盖）
#   2. 环境变量 GITEE_TOKEN（Gitee 私人令牌，repo 权限）——没有就只构建不上传
# 产物：build/release/Folio-macOS-arm64.dmg + FolioSetup.exe（需 Windows 构建机）

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="${1:?用法: gitee-release.sh <版本号>，例如 2.1.0}"
REPO="${2:-${FOLIO_GITEE_REPO:-hubzyy/folio}}"
TAG="v$VERSION"
OUT="$ROOT/build/release"

cd "$ROOT"

echo "==> 1/4 更新 package.json 版本号到 $VERSION"
node -e "
const fs = require('fs');
const p = '$ROOT/package.json';
const pkg = JSON.parse(fs.readFileSync(p, 'utf8'));
pkg.version = '$VERSION';
fs.writeFileSync(p, JSON.stringify(pkg, null, 2) + '\n');
"

echo "==> 2/4 构建前端"
npm run build

echo "==> 3/4 打包 macOS DMG"
npm run package:mac
# Windows 包需在 Windows 构建机上运行 npm run package:windows，产物拷回 build/release 后再执行本脚本上传

echo "==> 4/4 发布到 Gitee"
if [[ -z "${GITEE_TOKEN:-}" ]]; then
  print -u2 "未设置 GITEE_TOKEN，跳过上传。构建产物在 build/release/，可手动到 https://gitee.com/$REPO/releases/new 上传。"
  exit 0
fi

# 创建 tag（如果本地是 git 仓库）
if git -C "$ROOT" rev-parse --git-dir >/dev/null 2>&1; then
  git tag -f "$TAG" 2>/dev/null || true
fi

# 建 Release
RELEASE_JSON=$(curl -sf -X POST "https://gitee.com/api/v5/repos/$REPO/releases" \
  -H "Content-Type: application/json" \
  -d "{\"access_token\":\"$GITEE_TOKEN\",\"tag_name\":\"$TAG\",\"name\":\"Folio $VERSION\",\"body\":\"Folio $VERSION 发布\",\"target_commitish\":\"master\",\"prerelease\":false}")
if [[ -z "$RELEASE_JSON" ]]; then
  print -u2 "创建 Release 失败，请检查 GITEE_TOKEN 与仓库地址 $REPO"
  exit 1
fi

# 上传附件
UPLOAD_COUNT=0
RID=$(echo "$RELEASE_JSON" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{console.log(JSON.parse(d).id||'')}catch{console.log('')}})")
for f in "$OUT"/*.dmg "$OUT"/*.exe; do
  [[ -f "$f" ]] || continue
  if [[ -z "$RID" ]]; then
    print -u2 "拿不到 release id，附件请手动上传：$(basename "$f")"
    continue
  fi
  echo "    上传 $(basename "$f")…"
  curl -sf -X POST "https://gitee.com/api/v5/repos/$REPO/releases/$RID/attachments" \
    -F "access_token=$GITEE_TOKEN" \
    -F "file=@$f" >/dev/null && UPLOAD_COUNT=$((UPLOAD_COUNT+1))
done

echo ""
echo "完成：https://gitee.com/$REPO/releases/tag/$TAG（上传 $UPLOAD_COUNT 个附件）"
