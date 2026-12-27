import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { APP_DIR } from './config.mjs';
import { PORT } from './config.mjs';

const CONFIG_DIR = process.env.PRODUCT_WORKFLOW_CONFIG_DIR
  ? path.resolve(process.env.PRODUCT_WORKFLOW_CONFIG_DIR)
  : path.join(os.homedir(), '.product-workbench');
export const BINDING_FILE = path.join(CONFIG_DIR, 'product-workflow.json');
export function loadConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(BINDING_FILE, 'utf8'));
    return {
      schemaVersion: 1,
      activeTeamId: String(raw.activeTeamId || ''),
      agentToken: String(raw.agentToken || ''),
      serverUrl: String(raw.serverUrl || ''),
      teams: Array.isArray(raw.teams) ? raw.teams.filter(item => item && item.teamId && item.dataDir) : []
    };
  } catch {
    return { schemaVersion: 1, activeTeamId: '', agentToken: '', serverUrl: '', teams: [] };
  }
}

export function loadBinding() {
  return loadConfig();
}

export function productWorkflowAgentConfig() {
  const config = loadConfig();
  return { activeTeamId: config.activeTeamId, agentToken: config.agentToken, serverUrl: config.serverUrl };
}

/**
 * 把绑定文件里的 serverUrl 对齐到本次监听端口，并同步活动团队的目录信息。
 * 只改写 serverUrl 与 activeTeam（agentToken 保持不变），无需变化时不落盘。
 * 绑定文件不存在（从未登录过）时跳过——登录流程会用正确端口生成。
 */
export function refreshBindingServerUrl(team) {
  try {
    const config = loadConfig();
    if (!config.agentToken && !config.activeTeamId) return false;
    const expected = `http://127.0.0.1:${PORT}`;
    const entry = team ? {
      teamId: String(team.id),
      teamName: String(team.name || ''),
      dataDir: path.resolve(team.dir),
      artifactRoot: path.join(path.resolve(team.dir), 'product-workflow'),
      updatedAt: new Date().toISOString()
    } : null;
    let next = { ...config, serverUrl: expected };
    if (entry) {
      const teams = config.teams.filter(item => item.teamId !== entry.teamId);
      teams.push(entry);
      next = { ...next, activeTeamId: entry.teamId, activeTeam: entry, teams };
    }
    const unchanged = next.serverUrl === config.serverUrl
      && next.activeTeamId === config.activeTeamId
      && (!entry || JSON.stringify(next.activeTeam) === JSON.stringify(config.activeTeam));
    if (unchanged) return false;
    const temp = `${BINDING_FILE}.${process.pid}.tmp`;
    fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
    fs.writeFileSync(temp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(temp, BINDING_FILE);
    try { fs.chmodSync(CONFIG_DIR, 0o700); } catch { /* ACL 平台可能不支持 */ }
    try { fs.chmodSync(BINDING_FILE, 0o600); } catch { /* ACL 平台可能不支持 */ }
    return true;
  } catch (err) {
    console.warn(`[product-workflow] 无法刷新 Agent 绑定配置：${err.message}`);
    return false;
  }
}

export function writeProductWorkflowBinding(team) {
  if (!team?.id || !team?.dir) return null;
  const config = loadConfig();
  const entry = {
    teamId: String(team.id),
    teamName: String(team.name || ''),
    dataDir: path.resolve(team.dir),
    artifactRoot: path.join(path.resolve(team.dir), 'product-workflow'),
    updatedAt: new Date().toISOString()
  };
  const teams = config.teams.filter(item => item.teamId !== entry.teamId);
  teams.push(entry);
  const next = {
    schemaVersion: 1,
    activeTeamId: entry.teamId,
    activeTeam: entry,
    teams,
    serverUrl: `http://127.0.0.1:${PORT}`,
    agentToken: config.agentToken || crypto.randomBytes(32).toString('hex')
  };
  fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  const temp = `${BINDING_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temp, BINDING_FILE);
  try { fs.chmodSync(CONFIG_DIR, 0o700); } catch { /* ACL-based platforms may not support POSIX modes */ }
  try { fs.chmodSync(BINDING_FILE, 0o600); } catch { /* ACL-based platforms may not support POSIX modes */ }
  return next;
}

export function ensureProductWorkflowBinding(team) {
  if (!team?.id || !team?.dir) return null;
  const config = loadConfig();
  const existing = config.teams.find(item => item.teamId === team.id);
  if (config.activeTeamId === team.id && existing?.dataDir === path.resolve(team.dir)
      && config.agentToken && config.serverUrl) return config;
  return writeProductWorkflowBinding(team);
}

export function productWorkflowSetup(team) {
  const current = team ? loadConfig().teams.find(item => item.teamId === team.id) || null : null;
  return {
    ok: true,
    bindingFile: BINDING_FILE,
    bindingReady: Boolean(current && current.dataDir === path.resolve(team.dir)),
    activeTeam: team ? {
      teamId: team.id,
      teamName: team.name,
      dataDir: path.resolve(team.dir),
      artifactRoot: path.join(path.resolve(team.dir), 'product-workflow')
    } : null,
    skillBundlePath: path.join(APP_DIR, 'skills', 'folio'),
    installedAgents: {
      alma: fs.existsSync(path.join(os.homedir(), '.config', 'alma', 'skills', 'folio', 'SKILL.md')),
      codex: fs.existsSync(path.join(os.homedir(), '.codex', 'skills', 'folio', 'SKILL.md'))
    }
  };
}

export function installProductWorkflowSkill(agent) {
  const source = path.join(APP_DIR, 'skills', 'folio');
  if (!fs.existsSync(path.join(source, 'SKILL.md'))) throw new Error('应用内没有找到 folio Skill 文件');
  const targets = {
    alma: path.join(os.homedir(), '.config', 'alma', 'skills', 'folio'),
    codex: path.join(os.homedir(), '.codex', 'skills', 'folio')
  };
  const requested = agent === 'both' ? ['alma', 'codex'] : [agent];
  if (requested.some(key => !(key in targets))) throw new Error('Agent 类型不支持');

  const stamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
  const result = [];
  for (const key of requested) {
    const destination = targets[key];
    const files = [];
    const backupFiles = [];
    fs.mkdirSync(destination, { recursive: true, mode: 0o700 });
    const copyTree = (srcDir, rel = '') => {
      for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
        const nextRel = path.join(rel, entry.name);
        const srcPath = path.join(srcDir, entry.name);
        const destPath = path.join(destination, nextRel);
        if (fs.existsSync(destPath) && fs.lstatSync(destPath).isSymbolicLink()) {
          throw new Error(`目标路径是符号链接，已跳过：${destPath}`);
        }
        if (entry.isDirectory()) {
          fs.mkdirSync(destPath, { recursive: true, mode: 0o700 });
          copyTree(srcPath, nextRel);
          continue;
        }
        if (!entry.isFile()) continue;
        const nextData = fs.readFileSync(srcPath);
        if (fs.existsSync(destPath)) {
          if (fs.lstatSync(destPath).isSymbolicLink()) throw new Error(`目标文件是符号链接，已跳过：${destPath}`);
          const oldData = fs.readFileSync(destPath);
          if (oldData.equals(nextData)) continue;
          const backupPath = `${destPath}.backup-${stamp}`;
          fs.copyFileSync(destPath, backupPath, fs.constants.COPYFILE_EXCL);
          backupFiles.push(backupPath);
        }
        fs.writeFileSync(destPath, nextData, { mode: 0o600 });
        files.push(destPath);
      }
    };
    copyTree(source);
    result.push({ agent: key, path: destination, installed: true, updatedFiles: files.length, backupFiles });
  }
  return result;
}
