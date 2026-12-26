#!/bin/sh
# 清理 ExFAT 卷上 git 目录里的 ._ AppleDouble 伴生垃圾
# 触发场景: git 报 "non-monotonic index ._pack-*.idx" 或 fsck "badRefName: ._master"
# 用法: sh scripts/clean-exfat-meta.sh
cd "$(dirname "$0")/.." || exit 1
find .git -name '._*' -delete
# web/dist 同理, vite 构建清理会因 ._ 而 ENOTEMPTY
rm -rf web/dist
echo "已清理 __ .git 伴生文件与 web/dist"
