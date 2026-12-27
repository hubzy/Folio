#!/bin/zsh
set -euo pipefail

# Folio 双通道发布脚本（Gitee + GitHub）
# 用法：scripts/release.sh <版本号，如 2.1.0> [--target gitee|github|all]
#
# 前置：
#   1. 对应平台的仓库已存在；GitHub 仓库需先把代码推上去（空仓库无法建 tag）
#   2. 环境变量：GITEE_TOKEN（Gitee 私人令牌）、GITHUB_TOKEN（GitHub 私人令牌）
#      —— 没配对应 token 就跳过该通道，仍会构建并整理好附件供手动上传
#
# 产物：build/release/Folio-macOS-arm64.dmg + Folio-macOS-x64.dmg + FolioSetup.exe
#      （附件名必须含平台标识，应用的更新检查按名字匹配，见 server/update.mjs）

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="${1:?用法: release.sh <版本号>，例如 2.1.0}"
shift || true
TARGET="all"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --target) TARGET="${2:-all}"; shift 2 ;;
    *) print -u2 "未知参数：$1"; exit 1 ;;
  esac
done

REPO_GITEE="${FOLIO_GITEE_REPO:-hubzyy/folio}"
REPO_GITHUB="${FOLIO_GITHUB_REPO:-hubzy/Folio}"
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
rm -f "$OUT"/*.dmg(N) "$OUT"/*.exe(N)
# 按 glob 匹配产物，不依赖具体版本号：
# electron-builder 产出 <product>-<ver>-arm64.dmg 与 <product>-<ver>.dmg，
# 这里改名成应用更新检查认得的 Folio-macOS-arm64.dmg / Folio-macOS-x64.dmg
found=0
for f in "$BUILD_OUT"/*-arm64.dmg(N); do
  [[ -f "$f" ]] || continue
  cp "$f" "$OUT/Folio-macOS-arm64.dmg"; found=1
done
for f in "$BUILD_OUT"/*.dmg(N); do
  [[ -f "$f" ]] || continue
  [[ "$f" == *-arm64.dmg ]] && continue
  cp "$f" "$OUT/Folio-macOS-x64.dmg"; found=1
done
# Windows 包（需在 Windows 构建机上执行 npm run pack:win），把 exe 拷进来即可
for f in "$BUILD_OUT"/*.exe(N); do
  [[ -f "$f" ]] && cp "$f" "$OUT/$(basename "$f")"
done
if [[ "$found" != "1" ]]; then
  print -u2 "在 $BUILD_OUT/ 没找到 dmg 产物，无法整理附件。请先执行 npm run pack:mac"
  exit 1
fi
echo "附件清单："
ls -1 "$OUT"

# ---------------------------------------------------------------- Gitee
publish_gitee() {
  echo ""
  echo "==> Gitee：创建 Release $TAG"
  if [[ -z "${GITEE_TOKEN:-}" ]]; then
    print -u2 "未设置 GITEE_TOKEN，跳过 Gitee 发布。附件已备好在 $OUT/"
    return 0
  fi
  # 若该 tag 已存在则复用，避免重复创建报错
  local existing
  existing=$(curl -sf "https://gitee.com/api/v5/repos/$REPO_GITEE/releases/tags/$TAG" \
    -H "access_token: $GITEE_TOKEN" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{console.log(JSON.parse(d).id||'')}catch{console.log('')}})" || true)
  local rid="$existing"
  if [[ -z "$rid" ]]; then
    rid=$(curl -sf -X POST "https://gitee.com/api/v5/repos/$REPO_GITEE/releases" \
      -H "Content-Type: application/json" \
      -H "access_token: $GITEE_TOKEN" \
      -d "{\"tag_name\":\"$TAG\",\"name\":\"Folio $VERSION\",\"body\":\"Folio $VERSION 发布\",\"prerelease\":false}" \
      | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{console.log(JSON.parse(d).id||'')}catch{console.log('')}})")
  fi
  if [[ -z "$rid" ]]; then
    print -u2 "Gitee 创建 Release 失败，跳过该通道"
    return 1
  fi
  echo "    Release id = $rid"
  for f in "$OUT"/*.dmg(N) "$OUT"/*.exe(N); do
    [[ -f "$f" ]] || continue
    echo "    上传 $(basename "$f")…"
    curl -sf -X POST "https://gitee.com/api/v5/repos/$REPO_GITEE/releases/$rid/attachments" \
      -H "access_token: $GITEE_TOKEN" \
      -F "file=@$f" >/dev/null && echo "      ✓ $(basename "$f")" || echo "      ✗ $(basename "$f") 上传失败"
  done
}

# ---------------------------------------------------------------- GitHub
publish_github() {
  echo ""
  echo "==> GitHub：创建 Release $TAG"
  if [[ -z "${GITHUB_TOKEN:-}" ]]; then
    print -u2 "未设置 GITHUB_TOKEN，跳过 GitHub 发布。附件已备好在 $OUT/"
    return 0
  fi
  # 前置检查：空仓库无法创建 tag（tag 需要指向已有提交）
  local branches
  branches=$(curl -sf "https://api.github.com/repos/$REPO_GITHUB/branches" \
    -H "Authorization: Bearer $GITHUB_TOKEN" -H "Accept: application/vnd.github+json" \
    | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{console.log(JSON.parse(d).length||0)}catch{console.log(0)}})" || echo 0)
  if [[ "$branches" == "0" ]]; then
    print -u2 "GitHub 仓库 $REPO_GITHUB 里还没有任何分支/提交，无法创建 tag。"
    print -u2 "  请先把代码推上去：git push github master:main"
    return 1
  fi
  local rid
  rid=$(curl -sf -X POST "https://api.github.com/repos/$REPO_GITHUB/releases" \
    -H "Authorization: Bearer $GITHUB_TOKEN" \
    -H "Accept: application/vnd.github+json" \
    -H "Content-Type: application/json" \
    -d "{\"tag_name\":\"$TAG\",\"name\":\"Folio $VERSION\",\"body\":\"Folio $VERSION 发布\",\"prerelease\":false,\"draft\":false}" \
    | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{console.log(JSON.parse(d).id||'')}catch{console.log('')}})")
  if [[ -z "$rid" ]]; then
    # 可能是 tag 已存在：复用该 tag 的 Release
    rid=$(curl -sf "https://api.github.com/repos/$REPO_GITHUB/releases/tags/$TAG" \
      -H "Authorization: Bearer $GITHUB_TOKEN" -H "Accept: application/vnd.github+json" \
      | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{console.log(JSON.parse(d).id||'')}catch{console.log('')}})")
  fi
  if [[ -z "$rid" ]]; then
    print -u2 "GitHub 创建 Release 失败，跳过该通道"
    return 1
  fi
  echo "    Release id = $rid"
  for f in "$OUT"/*.dmg(N) "$OUT"/*.exe(N); do
    [[ -f "$f" ]] || continue
    echo "    上传 $(basename "$f")…"
    # GitHub 附件走 uploads 子域，文件内容作为原始 body 上传
    curl -sf -X POST "https://uploads.github.com/repos/$REPO_GITHUB/releases/$rid/assets?name=$(basename "$f")" \
      -H "Authorization: Bearer $GITHUB_TOKEN" \
      -H "Accept: application/vnd.github+json" \
      -H "Content-Type: application/octet-stream" \
      --data-binary "@$f" >/dev/null && echo "      ✓ $(basename "$f")" || echo "      ✗ $(basename "$f") 上传失败"
  done
}

echo ""
echo "==> 5/5 发布"
case "$TARGET" in
  gitee) publish_gitee ;;
  github) publish_github ;;
  all)
    publish_gitee || true
    publish_github || true
    ;;
  *) print -u2 "未知 target：$TARGET（可选 gitee / github / all）"; exit 1 ;;
esac

echo ""
echo "完成。附件同时保留在 $OUT/，可手动到对应平台的 Release 页面上传。"
