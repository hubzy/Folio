#!/usr/bin/env node
/**
 * 生成应用图标资源（固定品牌图标，可重复执行）
 *
 *   node tools/build-icon.mjs
 *
 * 输入  assets/branding/icon.svg
 * 输出  assets/branding/icon-1024.png     通用大图（登录页 / 文档用）
 *       assets/branding/assethub.icns     macOS 文件夹图标（Icon\r 使用）
 *       assets/branding/assethub.ico      Windows 文件夹图标（desktop.ini 使用）
 *
 * 依赖：Chrome/Chromium（渲染矢量） + macOS 的 sips/iconutil（打 icns）。
 * 非 macOS 环境只更新 png 与 ico，icns 保持原样。
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'assets', 'branding');
const SVG = path.join(DIR, 'icon.svg');
const ICO_SIZES = [16, 24, 32, 40, 48, 64, 96, 128, 256];

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean);
  return candidates.find(p => fs.existsSync(p));
}

/** 启动无头浏览器；Windows 下 Edge 直接 spawn 会静默退出，改走 Start-Process */
function runHeadless(chrome, args) {
  if (process.platform === 'win32') {
    const quote = value => `'${value.replace(/'/g, "''")}'`;
    const script = `$p = Start-Process -FilePath ${quote(chrome)} -ArgumentList @(${args.map(quote).join(',')}) -Wait -PassThru; exit $p.ExitCode`;
    execFileSync('powershell.exe', ['-NoProfile', '-Command', script], { stdio: 'ignore' });
    return;
  }
  execFileSync(chrome, args, { stdio: 'ignore' });
}

/** 用无头浏览器把 SVG 渲染成指定尺寸的透明 PNG */
function renderPng(chrome, size, out, profile) {
  const html = path.join(os.tmpdir(), `assethub-icon-${size}.html`);
  fs.writeFileSync(html, `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;padding:0;background:transparent;overflow:hidden}
img{display:block;width:${size}px;height:${size}px}
</style></head><body><img src="file://${SVG.replace(/\\/g, '/')}"></body></html>`);
  runHeadless(chrome, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--no-first-run',
    `--user-data-dir=${profile}`,
    '--force-device-scale-factor=1', '--default-background-color=00000000',
    '--run-all-compositor-stages-before-draw', '--virtual-time-budget=2000',
    `--window-size=${size},${size}`, `--screenshot=${out}`, `file://${html}`
  ]);
  fs.rmSync(html, { force: true });
  if (!fs.existsSync(out)) throw new Error(`渲染失败：${size}px`);
}

/** 单尺寸 PNG 打包成 ICO（Vista+ 支持 PNG 负载，免多尺寸 BMP） */
function writeIco(pngs, out) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const entries = Buffer.alloc(16 * pngs.length);
  let offset = 6 + 16 * pngs.length;
  for (let i = 0; i < pngs.length; i++) {
    const { size, buf } = pngs[i];
    const at = i * 16;
    entries.writeUInt8(size >= 256 ? 0 : size, at);
    entries.writeUInt8(size >= 256 ? 0 : size, at + 1);
    entries.writeUInt8(0, at + 2);
    entries.writeUInt8(0, at + 3);
    entries.writeUInt16LE(1, at + 4);
    entries.writeUInt16LE(32, at + 6);
    entries.writeUInt32LE(buf.length, at + 8);
    entries.writeUInt32LE(offset, at + 12);
    offset += buf.length;
  }
  fs.writeFileSync(out, Buffer.concat([header, entries, ...pngs.map(p => p.buf)]));
}

/** Windows 下从 1024 源图用高质量插值生成各尺寸，避开 Edge 在 96/128 的裁切问题 */
function scalePngsWindows(src, outDir, sizes) {
  const quote = value => `'${value.replace(/'/g, "''")}'`;
  const map = sizes.map(size => `${size} = ${quote(path.join(outDir, `i${size}.png`))}`).join('\n');
  const script = `
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile(${quote(src)})
$targets = @{
${map}
}
$attr = New-Object System.Drawing.Imaging.ImageAttributes
$attr.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)
foreach ($key in @($targets.Keys | Sort-Object)) {
  $s = [int]$key
  $bmp = [System.Drawing.Bitmap]::new($s, $s, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)
  $rect = [System.Drawing.Rectangle]::new(0, 0, $s, $s)
  $g.DrawImage($src, $rect, 0, 0, $src.Width, $src.Height, [System.Drawing.GraphicsUnit]::Pixel, $attr)
  $g.Dispose()
  $bmp.Save($targets[$key], [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}
$src.Dispose()
`;
  execFileSync('powershell.exe', ['-NoProfile', '-Command', script], { stdio: 'ignore' });
}

async function main() {
  if (!fs.existsSync(SVG)) throw new Error(`缺少源文件 ${SVG}`);
  const chrome = findChrome();
  const big = path.join(DIR, 'icon-1024.png');

  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'assethub-icon-'));
  const profile = path.join(tmp, 'browser-profile');
  if (chrome) {
    renderPng(chrome, 1024, big, profile);
    console.log(`[icon] icon-1024.png ${(fs.statSync(big).size / 1024).toFixed(0)}KB`);
  } else if (!fs.existsSync(big)) {
    throw new Error('未找到 Chrome/Chromium，且缺少 icon-1024.png');
  }

  const icoPngs = [];
  if (process.platform === 'win32') {
    // Edge 在部分尺寸会截断/空白，Windows 改为从 1024 源图缩放出全部尺寸
    scalePngsWindows(big, tmp, ICO_SIZES);
    for (const size of ICO_SIZES) {
      icoPngs.push({ size, buf: fs.readFileSync(path.join(tmp, `i${size}.png`)) });
    }
  } else {
    for (const size of ICO_SIZES) {
      const file = path.join(tmp, `i${size}.png`);
      renderPng(chrome, size, file, profile);
      icoPngs.push({ size, buf: fs.readFileSync(file) });
    }
  }
  writeIco(icoPngs, path.join(DIR, 'assethub.ico'));
  console.log(`[icon] assethub.ico ${ICO_SIZES.join('/')}`);

  if (process.platform === 'darwin') {
    const iconset = path.join(tmp, 'AssetHub.iconset');
    await fsp.mkdir(iconset, { recursive: true });
    const plan = [
      [16, 'icon_16x16.png'], [32, 'icon_16x16@2x.png'], [32, 'icon_32x32.png'],
      [64, 'icon_32x32@2x.png'], [128, 'icon_128x128.png'], [256, 'icon_128x128@2x.png'],
      [256, 'icon_256x256.png'], [512, 'icon_256x256@2x.png'],
      [512, 'icon_512x512.png'], [1024, 'icon_512x512@2x.png']
    ];
    for (const [size, name] of plan) {
      execFileSync('sips', ['-z', String(size), String(size), big, '--out', path.join(iconset, name)], { stdio: 'ignore' });
    }
    const icns = path.join(DIR, 'assethub.icns');
    execFileSync('iconutil', ['-c', 'icns', iconset, '-o', icns], { stdio: 'inherit' });
    console.log(`[icon] assethub.icns ${(fs.statSync(icns).size / 1024).toFixed(0)}KB`);
  } else {
    console.log('[icon] 非 macOS，跳过 icns');
  }

  await fsp.rm(tmp, { recursive: true, force: true });
}

main().catch(err => {
  console.error('[icon] 失败：', err.message);
  process.exit(1);
});
