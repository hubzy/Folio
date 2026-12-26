/**
 * 鉴权与会话：团队选择、登录、注册、加入与系统目录选择
 *
 * 会话令牌由会话模块统一签发（带团队 id）；本模块负责：
 *   - 登录页需要的团队列表 / 成员列表
 *   - 登录（校验访问码）与加入（邀请码）
 *   - 注册新团队（账号 + 访问密码 + 团队名称 + 存储位置）
 *   - 调用系统文件夹选择框
 */
import { execFileSync } from 'node:child_process';
import { nowIso, sha256 } from './util.mjs';
import { send, sendJson, fail, readJson, parseCookies } from './http.mjs';
import { getDb, saveDb } from './store.mjs';
import { publicMember } from './roles.mjs';
import { currentTeam, runWithTeam } from './context.mjs';
import { signSession, verifySession, sessionCookie, clearCookie } from './session.mjs';
import { listTeams, getTeam, mountTeam, createTeam } from './teams.mjs';
import { writeProductWorkflowBinding } from './product-workflow-binding.mjs';

/** 从 Cookie 读取会话并校验到当前团队 */
export function readSession(req) {
  const token = parseCookies(req).sid;
  const data = verifySession(token);
  if (!data) return null;
  const ctx = currentTeam();
  if (!ctx || ctx.id !== data.tid) return null;
  const member = getDb()?.members.find(m => m.id === data.mid);
  if (!member || member.status !== 'active') return null;
  if (member.credentialVersion !== data.cv) return null;
  return member;
}

function soleTeamId() {
  const teams = listTeams();
  return teams.length === 1 ? teams[0].id : '';
}

function resolveTeamId(value) {
  return String(value || '').trim() || soleTeamId();
}

/** 在团队上下文中执行，返回团队上下文 */
function withTeam(teamId, fn) {
  if (!getTeam(teamId)) return null;
  let ctx;
  try {
    ctx = mountTeam(teamId);
  } catch (err) {
    return { error: [400, err instanceof Error ? err.message : '团队无法打开'] };
  }
  if (!ctx) return null;
  return runWithTeam(ctx, () => fn(ctx));
}

function publicTeam(team) {
  return listTeams().find(t => t.id === team.id) || null;
}

// ---------------------------------------------------------------- 系统目录选择框
function isLocalRequest(req) {
  const addr = String(req.socket?.remoteAddress || '');
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function pickFolder() {
  if (process.platform === 'win32') {
    const script = [
      'Add-Type -AssemblyName System.Windows.Forms;',
      '$d = New-Object System.Windows.Forms.FolderBrowserDialog;',
      "$d.Description = '选择团队存储位置';",
      '$d.ShowNewFolderButton = $true;',
      "if ($d.ShowDialog() -eq 'OK') { [Console]::Out.Write($d.SelectedPath) }"
    ].join(' ');
    const out = execFileSync('powershell.exe', ['-NoProfile', '-STA', '-Command', script], {
      encoding: 'utf8',
      timeout: 180000,
      windowsHide: false
    });
    return out.trim();
  }
  if (process.platform === 'darwin') {
    const out = execFileSync('osascript', ['-e', 'POSIX path of (choose folder with prompt "选择团队存储位置")'], {
      encoding: 'utf8',
      timeout: 180000
    });
    return out.trim();
  }
  const out = execFileSync('zenity', ['--file-selection', '--directory', '--title=选择团队存储位置'], {
    encoding: 'utf8',
    timeout: 180000
  });
  return out.trim();
}

// ---------------------------------------------------------------- 鉴权 API
export async function handleAuthApi(req, res, url) {
  const pathname = url.pathname;

  // 团队列表：登录页与注册页共用
  if (pathname === '/api/teams' && req.method === 'GET') {
    return sendJson(res, 200, { teams: listTeams() }), true;
  }

  // 注册团队：账号 / 访问密码 / 团队名称 / 存储位置
  if (pathname === '/api/teams/register' && req.method === 'POST') {
    const body = await readJson(req);
    const teamName = String(body.teamName || '').trim();
    const account = String(body.account || '').trim();
    const accessCode = String(body.accessCode || '').trim();
    const storageDir = String(body.storageDir || '').trim();

    if (!account) return fail(res, 400, '请填写注册账号'), true;
    if (account.length > 30) return fail(res, 400, '账号最多 30 个字符'), true;
    if (!/^\d{6,12}$/.test(accessCode)) return fail(res, 400, '访问密码建议 6 位数字（允许 6–12 位）'), true;
    if (!teamName) return fail(res, 400, '请填写团队名称'), true;
    if (!storageDir) return fail(res, 400, '请选择存储位置'), true;

    try {
      const { team } = createTeam({ name: teamName, storageDir, account, accessCode });
      send(res, 200, JSON.stringify({
        ok: true,
        team: publicTeam(team)
      }), {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      return true;
    } catch (err) {
      return fail(res, 400, err instanceof Error ? err.message : '创建团队失败'), true;
    }
  }

  // 登录页成员列表：按团队返回显示名与角色
  if (pathname === '/api/auth/members' && req.method === 'GET') {
    const teams = listTeams();
    const teamId = resolveTeamId(url.searchParams.get('team'));
    if (!teamId) {
      return sendJson(res, 200, { teams, members: [], workspace: null, info: { dataDir: '' } }), true;
    }
    const team = getTeam(teamId);
    if (!team) return fail(res, 404, '团队不存在'), true;
    const payload = withTeam(teamId, () => {
      const db = getDb();
      return {
        teams: listTeams(),
        team: publicTeam(team),
        members: db.members
          .filter(m => m.status !== 'disabled')
          .map(m => ({ id: m.id, name: m.name, role: m.role, status: m.status })),
        workspace: { name: db.workspace.name },
        info: { dataDir: currentTeam().dir }
      };
    });
    if (payload?.error) return fail(res, payload.error[0], payload.error[1]), true;
    return sendJson(res, 200, payload), true;
  }

  if (pathname === '/api/auth/login' && req.method === 'POST') {
    const body = await readJson(req);
    const teamId = resolveTeamId(body.team);
    if (!teamId) return fail(res, 400, '请选择团队'), true;
    if (!getTeam(teamId)) return fail(res, 404, '团队不存在'), true;

    const result = withTeam(teamId, () => {
      const db = getDb();
      const member = db.members.find(m =>
        m.id === body.member || m.email === body.member || m.name === body.member
      );
      if (!member) return { error: [401, '成员不存在'] };
      if (member.status === 'disabled') return { error: [403, '该成员已被禁用'] };
      if (member.status === 'invited') return { error: [403, '账号尚未激活，请先通过邀请链接加入'] };
      if (!member.accessCodeHash || sha256(String(body.code || '').trim()) !== member.accessCodeHash) {
        return { error: [401, '访问码不正确'] };
      }
      member.lastSeenAt = nowIso();
      return { member };
    });

    if (result?.error) return fail(res, result.error[0], result.error[1]), true;
    const member = result.member;
    await withTeam(teamId, () => saveDb());
    try { withTeam(teamId, ctx => writeProductWorkflowBinding(ctx)); }
    catch (err) { console.warn(`[product-workflow] 无法更新 Agent 绑定配置：${err.message}`); }
    send(res, 200, JSON.stringify({
      ok: true,
      me: publicMember(member),
      team: publicTeam(getTeam(teamId))
    }), {
      'Content-Type': 'application/json; charset=utf-8',
      'Set-Cookie': sessionCookie(signSession({ tid: teamId, mid: member.id, cv: member.credentialVersion })),
      'Cache-Control': 'no-store'
    });
    return true;
  }

  if (pathname === '/api/auth/logout' && req.method === 'POST') {
    send(res, 200, JSON.stringify({ ok: true }), {
      'Content-Type': 'application/json; charset=utf-8',
      'Set-Cookie': clearCookie()
    });
    return true;
  }

  if (pathname === '/api/join' && req.method === 'POST') {
    const body = await readJson(req);
    const teamId = resolveTeamId(body.team);
    if (!teamId) return fail(res, 400, '请选择团队'), true;
    if (!getTeam(teamId)) return fail(res, 404, '团队不存在'), true;

    const code = String(body.code || '').trim();
    const result = withTeam(teamId, () => {
      const db = getDb();
      const member = db.members.find(m => m.inviteCode && m.inviteCode === code);
      if (!member || member.status !== 'invited') return { error: [400, '邀请码未找到或已被使用'] };
      const inviteDeadline = new Date(member.inviteExpiresAt || new Date(member.createdAt).getTime() + 7 * 86400_000).getTime();
      if (Date.now() > inviteDeadline) return { error: [400, '邀请码已过期（超过 7 天）'] };
      const name = String(body.name || '').trim();
      const email = String(body.email || '').trim();
      const accessCode = String(body.accessCode || '').trim();
      if (!name) return { error: [400, '请填写显示名'] };
      if (!email || !email.includes('@')) return { error: [400, '请填写有效邮箱'] };
      if (accessCode.length < 6) return { error: [400, '访问码至少 6 位'] };
      if (db.members.some(m => m.email === email && m.id !== member.id)) return { error: [409, '该邮箱已被使用'] };
      member.name = name;
      member.email = email;
      member.status = 'active';
      member.accessCodeHash = sha256(accessCode);
      member.inviteCode = '';
      member.inviteExpiresAt = null;
      member.lastSeenAt = nowIso();
      return { member };
    });

    if (result?.error) return fail(res, result.error[0], result.error[1]), true;
    const member = result.member;
    await withTeam(teamId, () => saveDb());
    try { withTeam(teamId, ctx => writeProductWorkflowBinding(ctx)); }
    catch (err) { console.warn(`[product-workflow] 无法更新 Agent 绑定配置：${err.message}`); }
    send(res, 200, JSON.stringify({ ok: true }), {
      'Content-Type': 'application/json; charset=utf-8',
      'Set-Cookie': sessionCookie(signSession({ tid: teamId, mid: member.id, cv: member.credentialVersion }))
    });
    return true;
  }

  // 系统文件夹选择框：注册页「选择存储位置」（只在服务端本机可用）
  if (pathname === '/api/system/pick-folder' && req.method === 'POST') {
    if (!isLocalRequest(req)) {
      return fail(res, 403, '文件夹选择框只在服务端本机可用，请直接填写路径'), true;
    }
    try {
      const selected = pickFolder();
      if (!selected) return sendJson(res, 200, { ok: true, path: '', canceled: true }), true;
      return sendJson(res, 200, { ok: true, path: selected }), true;
    } catch (err) {
      return fail(res, 501, `无法打开系统文件夹选择框：${err.message}`), true;
    }
  }

  return false;
}
