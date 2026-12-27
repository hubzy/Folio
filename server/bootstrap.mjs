/**
 * 启动初始化：加载团队注册表，按需挂载团队
 *
 * 新版不再在启动时绑定单个数据目录：
 *   - 只准备注册表目录与会话密钥
 *   - 旧版单团队数据（--data 或 data/AssetHub）自动登记成团队
 *   - 其余团队在登录/首次访问时由 teams.mjs 惰性挂载
 */
import fs from 'node:fs';
import path from 'node:path';
import { LEGACY_DATA_HOME, LEGACY_DIR_NAME } from './config.mjs';
import { nowIso, uid, sha256 } from './util.mjs';
import { loadAppSecret } from './session.mjs';
import { prepareTeamDir } from './workspace.mjs';
import {
  loadRegistry, listTeams, adoptLegacyTeams, registerTeamDir, teamByDir, mountTeam, getTeam
} from './teams.mjs';
import { getDb, newDb, saveDb } from './store.mjs';
import { runWithTeam } from './context.mjs';
import { loadBinding, refreshBindingServerUrl } from './product-workflow-binding.mjs';

// ---------------------------------------------------------------- 启动初始化
/** 旧版 --data 单团队：登记并挂载；空库时补初始管理员 */
async function ensureLegacyTeam() {
  if (!LEGACY_DATA_HOME) return;
  const dir = path.join(LEGACY_DATA_HOME, LEGACY_DIR_NAME);
  if (!fs.existsSync(dir)) prepareTeamDir(dir, '外运华南');
  const entry = teamByDir(dir) || registerTeamDir(dir, '外运华南');
  const ctx = mountTeam(entry.id);

  if (ctx.db.members.length) return;
  await runWithTeam(ctx, async () => {
    const db = getDb();
    db.members.push({
      id: uid('usr_'),
      name: 'hubzy',
      email: 'hubzy@local',
      role: 'owner',
      status: 'active',
      accessCodeHash: sha256('888888'),
      inviteCode: '',
      credentialVersion: 1,
      createdAt: nowIso(),
      lastSeenAt: null
    });
    await saveDb();
    console.log('[init] 空库启动，初始管理员 hubzy / 访问码 888888');
  });
}

export async function init() {
  loadAppSecret();
  loadRegistry();
  adoptLegacyTeams();
  await ensureLegacyTeam();

  const teams = listTeams();
  console.log(`[teams] 已登记 ${teams.length} 个团队${teams.length ? '：' + teams.map(t => t.name).join('、') : '（等待注册）'}`);
}

/**
 * 绑定文件的 serverUrl 无条件对齐本次监听端口。
 * Folio.app 每次启动随机分配端口，而 serverUrl 原本只在登录时刷新——
 * 应用重启、用户未重新登录时，Agent 会拿着旧端口调接口，产物全部调空。
 * 只改写 serverUrl（agentToken 与团队目录保持不变），无需变化时不落盘。
 * 绑定文件尚未生成（从未登录过）时跳过，登录流程会带正确端口生成。
 */
export function syncAgentBindingPort() {
  const team = getTeam(loadBinding()?.activeTeamId || '');
  if (!team) return false;
  return refreshBindingServerUrl(team);
}

/** 供测试/脚本直接创建空库时使用，保证默认字段齐全 */
export function createEmptyDb() {
  return newDb();
}
