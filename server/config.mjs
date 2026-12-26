/**
 * 启动配置：命令行参数 / 环境变量 / 路径与全局常量
 *
 * 拆分自原 server.mjs 顶部配置区，取值、默认值与启动日志行为保持不变。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 本文件位于 server/，上一级即原 server.mjs 所在的项目根目录
const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
export const APP_DIR = path.resolve(SERVER_DIR, '..');
export const BRANDING_DIR = path.join(APP_DIR, 'assets', 'branding');

export const APP_VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(APP_DIR, 'package.json'), 'utf8')).version || '0.0.0';
  } catch {
    return '0.0.0';
  }
})();

function readArg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  if (i >= 0) {
    const v = process.argv[i + 1];
    if (v && !v.startsWith('--')) return v;
    return true;
  }
  const env = process.env['ASSET_HUB_' + name.toUpperCase()];
  return env || fallback;
}

export const PORT = Number(readArg('port', process.env.PORT || 5288));
export const HOST = String(readArg('host', '0.0.0.0'));

/** 文件名白名单：去掉路径分隔符、控制字符与首尾点号 */
export function safeFileName(raw) {
  const cleaned = String(raw || '')
    .replace(/[/\\:*?"<>|\u0000-\u001f]/g, '')
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '')
    .trim();
  return cleaned || '团队';
}

// 兼容旧的单团队启动方式（--data）：仍会注册成团队，便于测试与平滑升级
function argValue(name) {
  const i = process.argv.indexOf('--' + name);
  if (i >= 0) {
    const v = process.argv[i + 1];
    return v && !v.startsWith('--') ? v : '';
  }
  return process.env['ASSET_HUB_' + name.toUpperCase()] || '';
}

export const LEGACY_DATA_HOME = argValue('data') ? path.resolve(argValue('data')) : '';
export const LEGACY_DIR_NAME = safeFileName(readArg('name', 'AssetHub'));

// 注册表目录：只存 teams.json 与会话签名密钥，不存任何团队数据；与可替换的应用安装目录分开。
const USER_CONFIG_DIR = path.join(os.homedir(), '.product-workbench');
export const REGISTRY_DIR = path.resolve(String(
  readArg('registry', LEGACY_DATA_HOME ? path.join(LEGACY_DATA_HOME, '.registry') : path.join(USER_CONFIG_DIR, 'registry'))
));
export const TEAMS_FILE = path.join(REGISTRY_DIR, 'teams.json');
export const APP_SECRET_FILE = path.join(REGISTRY_DIR, '.secret');

// 开发代理模式：API 独立启动，不要求 web/dist 存在；前端由 Vite（5173）提供
export const DEV_MODE = Boolean(readArg('dev', false));
export const MAX_HTML_BYTES = 8 * 1024 * 1024;
export const TRASH_DAYS = 30;
export const SESSION_DAYS = 30;

// 前端固定托管 Vue SPA 构建产物 web/dist（public/ 仅保留旧版源码与样式基准）
export const WEB_DIST = path.join(APP_DIR, 'web', 'dist');
export const UI_DIR = WEB_DIST;
