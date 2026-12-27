#!/usr/bin/env node
/**
 * 团队 HTML 资源管理器 · 单进程服务端入口
 *
 *   node server.mjs --port 5288
 *
 * 设计要点（对应 html-asset-hub-spec.md）：
 *   - 索引 data/db.sqlite（node:sqlite） + 版本文件 data/pages/<pageId>/r<n>.html
 *   - 先写内容文件，成功后再写索引
 *   - 版本不可变，回滚 = 旧内容存成新版本
 *   - /view/:id 用 CSP sandbox 隔离执行；分享页不带登录态
 *   - 项目只归档不删除，页面进回收站 30 天
 *
 * 后端只输出三类内容：SPA 外壳（web/dist）、JSON（/api/*）与被管理的资产内容
 * （/view、/raw、分享嵌入页）。登录 / 加入 / 失效提示等界面全部由 Vue 负责。
 * 具体实现分层见 server/ 目录。
 */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { PORT, HOST, REGISTRY_DIR, UI_DIR, DEV_MODE } from './server/config.mjs';
import { send, sendJson, fail, serveStatic, parseCookies } from './server/http.mjs';
import { init, syncAgentBindingPort } from './server/bootstrap.mjs';
import { serveShare } from './server/share.mjs';
import { serveView, serveRaw } from './server/static.mjs';
import { handleApi } from './server/api.mjs';
import { runWithTeam } from './server/context.mjs';
import { verifySession } from './server/session.mjs';
import { listTeams, mountTeam, findTeamByShareToken } from './server/teams.mjs';
import { ensureProductWorkflowBinding } from './server/product-workflow-binding.mjs';
import { handleProductWorkflowAgentApi } from './server/product-workflow-agent.mjs';

// 数据目录默认只允许当前账号访问：新建文件 0600、目录 0700（配合 workspace.mjs 的显式 chmod）
process.umask(0o077);

/** 会话 Cookie -> 团队上下文（未登录或团队不存在返回 null） */
function teamFromCookie(req) {
  const data = verifySession(parseCookies(req).sid);
  if (!data?.tid) return null;
  try {
    const team = mountTeam(data.tid);
    if (team) {
      try { ensureProductWorkflowBinding(team); }
      catch (err) { console.warn(`[product-workflow] 无法更新 Agent 绑定配置：${err.message}`); }
    }
    return team;
  } catch { return null; }
}

/** /s/<token> 或 /api/share/<token> -> 持有该分享的团队 */
function teamFromSharePath(pathname) {
  const m = pathname.match(/^\/(?:api\/share|s)\/([^/]+)/);
  return m ? findTeamByShareToken(m[1]) : null;
}

function isPublicApi(pathname) {
  return pathname.startsWith('/api/auth/') || pathname === '/api/join'
    || pathname.startsWith('/api/teams') || pathname.startsWith('/api/system/');
}

// ---------------------------------------------------------------- 主路由
const server = http.createServer(async (req, res) => {
  const started = Date.now();
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    return fail(res, 400, '非法请求');
  }
  const pathname = decodeURIComponent(url.pathname);
  const method = req.method;

  res.on('finish', () => {
    if (pathname.startsWith('/api/')) {
      console.log(`[api] ${method} ${pathname} ${res.statusCode} ${Date.now() - started}ms`);
    }
  });

  try {
    if (pathname === '/api/health' && method === 'GET') {
      return sendJson(res, 200, { ok: true, app: 'folio-workbench' });
    }
    if (pathname === '/api/product-workflow/agent-project') {
      return await handleProductWorkflowAgentApi(req, res);
    }
    if (pathname.startsWith('/api/')) {
      if (isPublicApi(pathname)) return await handleApi(req, res, url);
      const ctx = pathname.startsWith('/api/share/')
        ? teamFromSharePath(pathname)
        : teamFromCookie(req);
      if (!ctx) {
        return pathname.startsWith('/api/share/')
          ? fail(res, 410, '链接已失效')
          : fail(res, 401, '请先登录');
      }
      return await runWithTeam(ctx, () => handleApi(req, res, url));
    }

    // 只读分享的嵌入页由后端返回正文（不经过 SPA 外壳）；非嵌入 /s/ 留给 SPA 路由
    if (pathname.startsWith('/s/') && url.searchParams.get('embed') === '1') {
      const ctx = teamFromSharePath(pathname);
      if (!ctx) {
        res.writeHead(410, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('分享链接已失效');
      }
      return await runWithTeam(ctx, () => serveShare(req, res, url, pathname, true));
    }

    if (/^\/(view|raw)\//.test(pathname)) {
      const ctx = teamFromCookie(req);
      if (!ctx) return fail(res, 401, '请先登录');
      return await runWithTeam(ctx, async () => {
        if (await serveView(req, res, url, pathname)) return;
        await serveRaw(req, res, url, pathname);
      });
    }

    if (pathname === '/favicon.ico') {
      if (await serveStatic(UI_DIR, req, res, pathname)) return;
      res.writeHead(204);
      return res.end();
    }

    if (method === 'GET') {
      const served = await serveStatic(UI_DIR, req, res, pathname);
      if (served) return;
      // 前端路由兜底：无扩展名的路径一律返回 SPA 外壳（web/dist/index.html）
      if (!pathname.includes('.')) {
        const data = await fsp.readFile(path.join(UI_DIR, 'index.html'));
        return send(res, 200, data, { 'Content-Type': 'text/html; charset=utf-8' });
      }
    }

    return fail(res, 404, '资源不存在');
  } catch (err) {
    console.error('[error]', req.method, pathname, err);
    if (!res.headersSent) fail(res, 500, err.message || '服务器内部错误');
  }
});

async function main() {
  if (!DEV_MODE && !fs.existsSync(path.join(UI_DIR, 'index.html'))) {
    console.error('[ui] 未找到 web/dist/index.html，请先运行 npm run build');
    process.exit(1);
  }
  await init();
  // 绑定文件的 serverUrl 无条件对齐本次端口：Folio.app 每次启动随机端口，
  // 未重新登录时 Agent 不应拿着旧端口调接口。
  syncAgentBindingPort();
  server.on('error', err => {
    if (err && err.code === 'EADDRINUSE') {
      console.error('');
      console.error(`启动失败：端口 ${PORT} 已被占用。`);
      console.error('  · 开发调试请用：npm run dev:api');
      console.error('  · 桌面客户端默认用 5289（与开发态 5288 隔离），可用 FOLIO_PORT 指定其他端口');
      console.error(`  · 或换一个端口启动：node server.mjs --port ${PORT + 1}`);
      console.error('');
      process.exit(1);
    }
    throw err;
  });
  server.listen(PORT, HOST, () => {
    console.log('');
    console.log('  团队 HTML 资源管理器');
    console.log(`  访问地址   http://127.0.0.1:${PORT}`);
    console.log(`  界面       ${DEV_MODE ? '开发代理模式（前端用 npm run dev，访问 http://localhost:5173）' : `Vue 版（${UI_DIR}）`}`);
    console.log(`  注册表     ${REGISTRY_DIR}`);
    console.log(`  团队数量   ${listTeams().length}${listTeams().length ? '：' + listTeams().map(t => t.name).join('、') : '（等待注册）'}`);
    console.log('');
  });
}

main().catch(err => {
  console.error('启动失败：', err);
  process.exit(1);
});
