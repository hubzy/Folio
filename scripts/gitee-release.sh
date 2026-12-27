#!/bin/zsh
set -euo pipefail

# Folio Gitee Release 发布脚本
# 用法：scripts/gitee-release.sh <版本号，如 2.1.0> [Gitee 用户名/仓库]
# 前置：
#   1. Gitee 仓库已建好（默认 hubzy/folio，可用环境变量 FOLIO_GITEE_REPO 覆盖）
#   2. 环境变量 GITEE_TOKEN（Gitee 私人令牌，repo 权限）——没有就只构建不上传
# 产物：build/release/Folio-macOS-arm64.dmg + Folio-macOS-x64.dmg + FolioSetup.exe
#      （附件名必须含平台标识，应用的更新检查按名字匹配，见 server/update.mjs）

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="${1:?用法: gitee-release.sh <版本号>，例如 2.1.0}"
REPO="${2:-${FOLIO_GITEE_REPO:-hubzyy/folio}}"
TAG="v$VERSION"
# electron-builder 的原始产物目录
BUILD_OUT="$ROOT/packaging/electron/release"
# 统一改名后的暂存目录（附件名要带平台标识，更新检查按名字匹配）
OUT="$ROOT/build/release"

cd "$ROOT"

echo "==> 1/5 更新版本号到 $VERSION"
# 根 package.json 是版本唯一来源；packaging/electron 的版本会在打包时自动同步
node -e "
const fs = require('fs');
const p = '$ROOT/package.json';
const pkg = JSON.parse(fs.readFileSync(p, 'utf8'));
pkg.version = '$VERSION';
fs.writeFileSync(p, JSON.stringify(pkg, null, 2) + '\n');
"

echo "==> 2/5 构建前端"
npm run build

echo "==> 3/5 打包 macOS DMG"
npm run pack:mac

echo "==> 4/5 整理附件名到 $OUT"
mkdir -p "$OUT"
rm -f "$OUT"/*.dmg "$OUT"/*.exe
# 按 glob 匹配产物，不依赖具体版本号：
# electron-builder 产出 <product>-<ver>-arm64.dmg 与 <product>-<ver>.dmg，
# 这里改名成应用更新检查认得的 Folio-macOS-arm64.dmg / Folio-macOS-x64.dmg
found=0
for f in "$BUILD_OUT"/*-arm64.dmg; do
  [[ -f "$f" ]] || continue
  cp "$f" "$OUT/Folio-macOS-arm64.dmg"; found=1
done
for f in "$BUILD_OUT"/*.dmg; do
  [[ -f "$f" ]] || continue
  [[ "$f" == *-arm64.dmg ]] && continue
  cp "$f" "$OUT/Folio-macOS-x64.dmg"; found=1
done
# Windows 包（需在 Windows 构建机上执行 npm run pack:win），把 exe 拷进来即可
for f in "$BUILD_OUT"/*.exe; do
  [[ -f "$f" ]] && cp "$f" "$OUT/$(basename "$f")"
done
if [[ "$found" != "1" ]]; then
  print -u2 "在 $BUILD_OUT/ 没找到 dmg 产物，无法整理附件。请先执行 npm run pack:mac"
  exit 1
fi
echo "附件清单："
ls -1 "$OUT"

echo "==> 5/5 发布到 Gitee"
if [[ -z "${GITEE_TOKEN:-}" ]]; then
  print -u2 "未设置 GITEE_TOKEN，跳过上传。构建产物在 $OUT/，可手动到 https://gitee.com/$REPO/releases/new 上传。"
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
