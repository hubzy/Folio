#!/bin/zsh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$ROOT/build/folio-icons"
mkdir -p "$WORK" "$ROOT/assets/branding"
export CLANG_MODULE_CACHE_PATH="$WORK/clang-module-cache"
export SWIFT_MODULECACHE_PATH="$WORK/swift-module-cache"
swift "$ROOT/scripts/generate-folio-icon.swift" "$WORK/folio.png"
for size in 16 32 64 128 256 512 1024; do
  sips -z "$size" "$size" "$WORK/folio.png" --out "$WORK/folio-${size}.png" >/dev/null
done
python3 - "$WORK" "$ROOT/assets/branding/folio.icns" "$ROOT/assets/branding/folio.ico" <<'PY'
import pathlib, struct, sys
work = pathlib.Path(sys.argv[1])
icns_path = pathlib.Path(sys.argv[2])
ico_path = pathlib.Path(sys.argv[3])
codes = [("icp4", 16), ("icp5", 32), ("icp6", 64), ("ic07", 128), ("ic08", 256), ("ic09", 512), ("ic10", 1024)]
chunks = []
for code, size in codes:
    payload = (work / f"folio-{size}.png").read_bytes()
    chunks.append(code.encode("ascii") + struct.pack(">I", len(payload) + 8) + payload)
body = b"".join(chunks)
icns_path.write_bytes(b"icns" + struct.pack(">I", len(body) + 8) + body)

png = (work / "folio-256.png").read_bytes()
header = struct.pack('<HHH', 0, 1, 1)
entry = struct.pack('<BBBBHHII', 0, 0, 0, 0, 1, 32, len(png), 22)
ico_path.write_bytes(header + entry + png)
PY
print "Generated assets/branding/folio.icns and folio.ico"
