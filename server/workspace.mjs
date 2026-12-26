/**
 * 团队数据目录：归属标记、权限与文件夹图标
 *
 * 每个团队是用户注册时选定的目录下的 <团队名>.AssetHub/，
 * 目录内放 workspace.json、db.sqlite、pages/、canvas-assets/ 等。
 * 本模块只负责「把目录准备成可挂载的团队库」：
 *   1. 归属标记 workspace.json（app / workspaceId / workspaceName）
 *   2. 目录 0700、文件 0600
 *   3. 品牌文件夹图标（纯装饰，失败静默）
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { APP_VERSION, BRANDING_DIR } from './config.mjs';
import { nowIso } from './util.mjs';

export const APP_ID = 'team-html-asset-hub';
export const SCHEMA_VERSION = 1;
const IGNORED_NAMES = new Set([
  '.DS_Store', 'Thumbs.db', 'desktop.ini', 'Icon\r', 'workspace.json', '.icon-stamp', '.assethub.ico'
]);

export function workspaceMetaFile(dir) {
  return path.join(dir, 'workspace.json');
}

function readMetaFile(dir) {
  const file = workspaceMetaFile(dir);
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  let meta;
  try {
    meta = JSON.parse(raw);
  } catch {
    throw new Error(`团队目录标记文件损坏：${file}`);
  }
  if (meta?.app && meta.app !== APP_ID) {
    throw new Error(`该目录属于另一个应用（${meta.app}），不是本资产库：${dir}`);
  }
  return meta;
}

function writeMetaFile(dir, { workspaceId, createdAt, workspaceName }) {
  const meta = {
    app: APP_ID,
    workspaceId,
    workspaceName,
    schemaVersion: SCHEMA_VERSION,
    appVersion: APP_VERSION,
    createdAt
  };
  fs.writeFileSync(workspaceMetaFile(dir), JSON.stringify(meta, null, 2) + '\n', { mode: 0o600 });
  return meta;
}

/** 递归收紧权限：目录 0700、文件 0600。符号链接跳过，失败不中断 */
export function hardenPermissions(dir, depth = 0) {
  try {
    fs.chmodSync(dir, 0o700);
  } catch { /* 网络盘等可能不支持 */ }
  if (depth > 6) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      hardenPermissions(full, depth + 1);
    } else if (entry.isFile()) {
      try { fs.chmodSync(full, 0o600); } catch { /* 同上 */ }
    }
  }
}

// ---------------------------------------------------------------- 文件夹图标
function readFinderInfo(target) {
  try {
    const hex = execFileSync('xattr', ['-px', 'com.apple.FinderInfo', target], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const buf = Buffer.from(hex.replace(/[^0-9a-f]/gi, ''), 'hex');
    if (buf.length >= 32) return Buffer.from(buf.subarray(0, 32));
  } catch { /* 没有该属性 */ }
  return Buffer.alloc(32);
}

const SET_ICON_JXA = `
ObjC.import('AppKit');
function run(argv) {
  const img = $.NSImage.alloc.initWithContentsOfFile(argv[0]);
  if (!img || img.isNil()) return 'ERR:无法读取 icns';
  const ok = $.NSWorkspace.sharedWorkspace.setIconForFileOptions(img, argv[1], 0);
  return ok ? 'OK' : 'ERR:setIcon 失败';
}`;

function hasCustomIconFlag(dir) {
  return (readFinderInfo(dir).readUInt16BE(8) & 0x0400) !== 0;
}

function icnsStamp(icns) {
  const st = fs.statSync(icns);
  return `${st.size}:${Math.round(st.mtimeMs)}`;
}

function applyMacIcon(dir) {
  const icns = path.join(BRANDING_DIR, 'folio.icns');
  if (!fs.existsSync(icns)) return false;
  const target = path.join(dir, 'Icon\r');
  const stampFile = path.join(dir, '.icon-stamp');
  const stamp = icnsStamp(icns);

  let current = '';
  try { current = fs.readFileSync(stampFile, 'utf8').trim(); } catch { /* 首次 */ }
  if (current === stamp && fs.existsSync(target) && hasCustomIconFlag(dir)) return true;

  try { fs.rmSync(target, { force: true }); } catch { /* 忽略 */ }

  const out = execFileSync('osascript', ['-l', 'JavaScript', '-e', SET_ICON_JXA, icns, dir], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim();
  if (out !== 'OK') throw new Error(`NSWorkspace.setIcon ${out || '无返回'}`);

  try { fs.chmodSync(target, 0o600); } catch { /* 网络盘可能不支持 */ }
  fs.writeFileSync(stampFile, stamp + '\n', { mode: 0o600 });
  return true;
}

function applyWindowsIcon(dir) {
  const ico = path.join(BRANDING_DIR, 'folio.ico');
  if (!fs.existsSync(ico)) return false;

  // 图标拷进团队目录，desktop.ini 只引用 ASCII 相对路径：
  // 应用目录常含中文，而 Explorer 解析 desktop.ini 时按 ANSI 处理，绝对中文路径会失效。
  const localIco = path.join(dir, '.assethub.ico');
  let useLocal = false;
  let iconChanged = false;
  try {
    let needCopy = true;
    try {
      const src = fs.statSync(ico);
      const dst = fs.statSync(localIco);
      needCopy = src.size !== dst.size;
    } catch { /* 首次或缺失 */ }
    if (needCopy) {
      try { execFileSync('attrib', ['-s', '-h', localIco], { stdio: 'ignore', windowsHide: true }); } catch { /* 文件不存在 */ }
      fs.copyFileSync(ico, localIco);
      iconChanged = true;
    }
    useLocal = true;
  } catch { /* 复制失败时退回绝对路径 */ }

  const iconRef = useLocal ? '.assethub.ico' : ico;
  const body = [
    '[.ShellClassInfo]',
    `IconResource=${iconRef},0`,
    '[ViewState]',
    'Mode=',
    'VId=',
    'FolderType=Generic',
    ''
  ].join('\r\n');
  const ini = path.join(dir, 'desktop.ini');
  let same = false;
  try { same = fs.readFileSync(ini, 'utf8') === body; } catch { /* 首次写 */ }
  if (!same) {
    // 隐藏/系统属性会让 Node 写入报 EPERM，先临时清除属性
    try { execFileSync('attrib', ['-r', dir], { stdio: 'ignore', windowsHide: true }); } catch { /* 忽略 */ }
    try { execFileSync('attrib', ['-s', '-h', '-r', ini], { stdio: 'ignore', windowsHide: true }); } catch { /* 文件不存在 */ }
    fs.writeFileSync(ini, body, { mode: 0o600 });
  }
  try {
    execFileSync('attrib', ['+s', '+h', ini], { stdio: 'ignore', windowsHide: true });
    if (useLocal) execFileSync('attrib', ['+s', '+h', localIco], { stdio: 'ignore', windowsHide: true });
    execFileSync('attrib', ['+r', dir], { stdio: 'ignore', windowsHide: true });
  } catch { /* 非 Windows 或有策略限制 */ }

  // 只在内容变化时刷新图标缓存，避免每次挂载都触发
  if (!same || iconChanged) {
    try { execFileSync('ie4uinit.exe', ['-show'], { stdio: 'ignore', windowsHide: true, timeout: 8000 }); } catch { /* 忽略 */ }
  }
  return true;
}

/** 给团队目录挂品牌图标；失败只告警，绝不影响启动 */
export function applyFolderIcon(dir) {
  if (!dir) return false;
  try {
    return process.platform === 'darwin' ? applyMacIcon(dir)
      : process.platform === 'win32' ? applyWindowsIcon(dir)
        : false;
  } catch (err) {
    console.warn(`[workspace] 文件夹图标设置失败（不影响使用）：${err.message}`);
    return false;
  }
}

/**
 * 准备团队目录：建目录、补归属标记、收紧权限、挂图标。
 * 新目录（刚注册）允许为空；已有内容但无标记的目录会拒绝，避免误用。
 */
export function prepareTeamDir(dir, name) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

  let meta = readMetaFile(dir);
  if (!meta?.workspaceId) {
    const dbFile = path.join(dir, 'db.sqlite');
    const pagesDir = path.join(dir, 'pages');
    const hasDb = fs.existsSync(dbFile);
    const hasPages = fs.existsSync(pagesDir) && fs.readdirSync(pagesDir).length > 0;
    const junk = fs.readdirSync(dir).filter(entry => !IGNORED_NAMES.has(entry));
    if (!hasDb && !hasPages && junk.length) {
      throw new Error(
        `该位置已有同名文件夹且不是本程序的团队库：${dir}\n` +
        `  发现：${junk.slice(0, 5).join('、')}${junk.length > 5 ? ' 等' : ''}\n` +
        `  请换一个存储位置或团队名称。`
      );
    }
    meta = writeMetaFile(dir, {
      workspaceId: 'ws_' + crypto.randomBytes(6).toString('hex'),
      createdAt: nowIso(),
      workspaceName: String(name || '资产库').trim() || '资产库'
    });
  }

  hardenPermissions(dir);
  applyFolderIcon(dir);
  return meta;
}
