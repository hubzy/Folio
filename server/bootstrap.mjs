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
  loadRegistry, listTeams, adoptLegacyTeams, registerTeamDir, teamByDir, mountTeam
} from './teams.mjs';
import { getDb, newDb, saveDb } from './store.mjs';
import { runWithTeam } from './context.mjs';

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

/** 供测试/脚本直接创建空库时使用，保证默认字段齐全 */
export function createEmptyDb() {
  return newDb();
}
