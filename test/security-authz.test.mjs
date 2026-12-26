import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function availablePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function startIsolatedServer() {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'asset-hub-security-'));
  const port = await availablePort();
  const child = spawn(process.execPath, [
    'server.mjs', '--port', String(port), '--host', '127.0.0.1', '--data', dataDir, '--dev'
  ], {
    cwd: ROOT,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });

  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      await rm(dataDir, { recursive: true, force: true });
      throw new Error(`隔离服务启动失败：\n${output}`);
    }
    try {
      const response = await fetch(`${base}/api/auth/members`);
      if (response.ok) return { base, child, dataDir, output: () => output };
    } catch {
      // 服务尚未监听，继续等待启动。
    }
    await delay(100);
  }
  child.kill();
  await rm(dataDir, { recursive: true, force: true });
  throw new Error(`等待隔离服务启动超时：\n${output}`);
}

async function stopIsolatedServer(context) {
  if (context.child.exitCode === null) {
    const exited = once(context.child, 'exit');
    context.child.kill();
    await exited;
  }
  await rm(context.dataDir, { recursive: true, force: true });
}

async function request(base, pathname, { method = 'GET', cookie = '', body } = {}) {
  const response = await fetch(base + pathname, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data };
}

async function login(base, member, code) {
  const response = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ member, code })
  });
  assert.equal(response.status, 200, `登录失败：${member}`);
  const cookie = String(response.headers.get('set-cookie') || '').split(';')[0];
  assert.match(cookie, /^sid=/);
  return cookie;
}

/** 通过「邀请成员 → 激活」创建一名设计角色成员，替代原演示种子账号 */
async function inviteDesigner(base, ownerCookie) {
  const invited = await request(base, '/api/members', {
    method: 'POST', cookie: ownerCookie,
    body: { name: '安全回归设计员', email: `designer-${Date.now()}@local`, role: 'design' }
  });
  assert.equal(invited.status, 200, JSON.stringify(invited.data));
  const joined = await request(base, '/api/join', {
    method: 'POST',
    body: {
      code: invited.data.inviteCode,
      name: '安全回归设计员',
      email: invited.data.member.email,
      accessCode: '111111'
    }
  });
  assert.equal(joined.status, 200, JSON.stringify(joined.data));
}

function assertDenied(result, status, code) {
  assert.equal(result.status, status, JSON.stringify(result.data));
  assert.equal(result.data?.code, code, JSON.stringify(result.data));
}

test('项目与画布安全边界回归（独立数据）', { timeout: 30000 }, async t => {
  const context = await startIsolatedServer();
  t.after(() => stopIsolatedServer(context));
  const { base } = context;
  const owner = await login(base, 'hubzy', '888888');
  await inviteDesigner(base, owner);
  const designer = await login(base, '安全回归设计员', '111111');

  const privateProjectResult = await request(base, '/api/projects', {
    method: 'POST', cookie: owner,
    body: { name: '安全回归私有项目', visibility: 'private' }
  });
  assert.equal(privateProjectResult.status, 200);
  const privateProject = privateProjectResult.data.project;
  const marker = `PRIVATE_CANVAS_${Date.now()}`;
  const privateItemResult = await request(base, '/api/canvas/items', {
    method: 'POST', cookie: owner,
    body: {
      projectId: privateProject.id, type: 'text', title: marker,
      content: marker, x: 10, y: 20
    }
  });
  assert.equal(privateItemResult.status, 200);
  const privateItem = privateItemResult.data.item;

  await t.test('设计成员不能修改他人私有项目', async () => {
    const result = await request(base, `/api/projects/${privateProject.id}`, {
      method: 'PATCH', cookie: designer, body: { name: '越权修改后的项目名' }
    });
    assertDenied(result, 403, 'PROJECT_FORBIDDEN');
  });

  await t.test('空批量请求不泄露私有画布元素', async () => {
    const withoutScope = await request(base, '/api/canvas/items/batch', {
      method: 'POST', cookie: designer, body: { items: [] }
    });
    assertDenied(withoutScope, 403, 'PROJECT_SCOPE_REQUIRED');
    assert.equal(JSON.stringify(withoutScope.data).includes(marker), false);

    const privateScope = await request(base, '/api/canvas/items/batch', {
      method: 'POST', cookie: designer,
      body: { projectId: privateProject.id, items: [] }
    });
    assertDenied(privateScope, 403, 'PROJECT_FORBIDDEN');
    assert.equal(JSON.stringify(privateScope.data).includes(marker), false);
  });

  await t.test('设计成员不能修改或删除私有画布元素', async () => {
    const patched = await request(base, `/api/canvas/items/${privateItem.id}`, {
      method: 'PATCH', cookie: designer, body: { content: '越权修改', x: 999 }
    });
    assertDenied(patched, 403, 'PROJECT_FORBIDDEN');

    const removed = await request(base, `/api/canvas/items/${privateItem.id}`, {
      method: 'DELETE', cookie: designer
    });
    assertDenied(removed, 403, 'PROJECT_FORBIDDEN');

    const current = await request(base, `/api/canvas/${privateProject.id}`, { cookie: owner });
    assert.equal(current.status, 200);
    assert.equal(current.data.items[0].content, marker);
    assert.equal(current.data.items[0].x, 10);
  });

  await t.test('归档项目禁止追加版本、导入和编辑', async () => {
    const teamProjectResult = await request(base, '/api/projects', {
      method: 'POST', cookie: owner, body: { name: '安全回归归档项目', visibility: 'team' }
    });
    assert.equal(teamProjectResult.status, 200);
    const project = teamProjectResult.data.project;
    const pageResult = await request(base, '/api/pages', {
      method: 'POST', cookie: owner,
      body: {
        projectId: project.id, title: '归档前页面',
        html: '<!doctype html><html><head><title>归档前页面</title></head><body>v1</body></html>'
      }
    });
    assert.equal(pageResult.status, 200);
    const page = pageResult.data.page;
    const itemResult = await request(base, '/api/canvas/items', {
      method: 'POST', cookie: owner,
      body: { projectId: project.id, type: 'text', title: '归档前元素', x: 30, y: 40 }
    });
    assert.equal(itemResult.status, 200);
    const item = itemResult.data.item;

    const archived = await request(base, `/api/projects/${project.id}/archive`, {
      method: 'POST', cookie: owner
    });
    assert.equal(archived.status, 200);

    const attempts = [
      ['追加版本', `/api/pages/${page.id}/revisions`, 'POST', owner, { html: '<html><body>v2</body></html>' }],
      ['导入页面', '/api/pages', 'POST', owner, { projectId: project.id, title: '归档后导入', html: '<html><body>import</body></html>' }],
      ['编辑页面', `/api/pages/${page.id}`, 'PATCH', designer, { title: '归档后修改' }],
      ['编辑项目', `/api/projects/${project.id}`, 'PATCH', designer, { name: '归档后项目名' }],
      ['编辑画布元素', `/api/canvas/items/${item.id}`, 'PATCH', designer, { x: 999 }],
      ['新增画布元素', '/api/canvas/items', 'POST', designer, { projectId: project.id, type: 'text', x: 1, y: 1 }]
    ];
    for (const [name, pathname, method, cookie, body] of attempts) {
      const result = await request(base, pathname, { method, cookie, body });
      assertDenied(result, 409, 'PROJECT_ARCHIVED');
      assert.equal(result.data.error.includes('归档'), true, name);
    }

    const currentPage = await request(base, `/api/pages/${page.id}`, { cookie: owner });
    assert.equal(currentPage.status, 200, '归档项目仍应可读');
    assert.equal(currentPage.data.page.title, '归档前页面');
    assert.equal(currentPage.data.page.currentRev, 1);
    const currentCanvas = await request(base, `/api/canvas/${project.id}`, { cookie: owner });
    assert.equal(currentCanvas.data.items.find(entry => entry.id === item.id).x, 30);
  });

  // 复制/粘贴用例的源项目、目标项目与节点
  const cloneSourceResult = await request(base, '/api/projects', {
    method: 'POST', cookie: owner, body: { name: '复制源项目' }
  });
  assert.equal(cloneSourceResult.status, 200);
  const cloneSource = cloneSourceResult.data.project;
  const cloneTargetResult = await request(base, '/api/projects', {
    method: 'POST', cookie: owner, body: { name: '复制目标项目' }
  });
  assert.equal(cloneTargetResult.status, 200);
  const cloneTarget = cloneTargetResult.data.project;

  const cloneHtml = '<!doctype html><html><head><title>复制源页面</title></head><body><h1>SOURCE_HTML</h1></body></html>';
  const clonePageResult = await request(base, '/api/pages', {
    method: 'POST', cookie: owner,
    body: { projectId: cloneSource.id, title: '复制源页面', html: cloneHtml }
  });
  assert.equal(clonePageResult.status, 200);
  const clonePage = clonePageResult.data.page;

  const clonePageItemResult = await request(base, '/api/canvas/items', {
    method: 'POST', cookie: owner,
    body: {
      projectId: cloneSource.id, type: 'page', refId: clonePage.id,
      title: '复制源页面', x: 100, y: 100, w: 400, h: 260
    }
  });
  assert.equal(clonePageItemResult.status, 200);
  const clonePageItem = clonePageItemResult.data.item;

  const cloneTextResult = await request(base, '/api/canvas/items', {
    method: 'POST', cookie: owner,
    body: { projectId: cloneSource.id, type: 'text', content: 'COPY_TEXT', x: 100, y: 400 }
  });
  assert.equal(cloneTextResult.status, 200);
  const cloneTextItem = cloneTextResult.data.item;

  const cloneEdgeResult = await request(base, '/api/canvas/edges', {
    method: 'POST', cookie: owner,
    body: { projectId: cloneSource.id, fromId: cloneTextItem.id, toId: clonePageItem.id, label: '流向' }
  });
  assert.equal(cloneEdgeResult.status, 200);

  await t.test('跨项目复制节点：页面深拷贝、连线重映射', async () => {
    const cloned = await request(base, '/api/canvas/clone', {
      method: 'POST', cookie: designer,
      body: {
        sourceProjectId: cloneSource.id,
        targetProjectId: cloneTarget.id,
        items: [
          { id: cloneTextItem.id, x: 10, y: 20 },
          { id: clonePageItem.id, x: 10, y: 80 }
        ],
        edges: [{ fromId: cloneTextItem.id, toId: clonePageItem.id, label: '流向' }]
      }
    });
    assert.equal(cloned.status, 200, JSON.stringify(cloned.data));

    const clonedItems = cloned.data.items;
    assert.equal(clonedItems.length, 2);
    assert.equal(clonedItems.every(item => item.projectId === cloneTarget.id), true);
    assert.equal(clonedItems.every(item => item.id !== cloneTextItem.id && item.id !== clonePageItem.id), true);
    assert.equal(clonedItems.find(item => item.type === 'text').content, 'COPY_TEXT');

    // 跨项目页面必须是目标项目内的独立页面，且携带当前 HTML
    assert.equal(cloned.data.pages.length, 1);
    const copiedPageId = cloned.data.pages[0];
    assert.notEqual(copiedPageId, clonePage.id);
    const copiedPage = await request(base, `/api/pages/${copiedPageId}`, { cookie: designer });
    assert.equal(copiedPage.status, 200);
    assert.equal(copiedPage.data.page.projectId, cloneTarget.id);
    const copiedRaw = await fetch(`${base}/api/pages/${copiedPageId}/revisions/1/raw`, {
      headers: { Cookie: designer }
    });
    assert.equal(copiedRaw.status, 200);
    assert.equal((await copiedRaw.text()).includes('SOURCE_HTML'), true);

    // 连线端点映射到副本，而不是源节点
    assert.equal(cloned.data.edges.length, 1);
    const clonedIds = new Set(clonedItems.map(item => item.id));
    assert.equal(clonedIds.has(cloned.data.edges[0].fromId), true);
    assert.equal(clonedIds.has(cloned.data.edges[0].toId), true);
    assert.equal(clonedItems.find(item => item.type === 'page').refId, copiedPageId);

    // 副本页面可以独立追加版本，源页面内容不受影响
    const appended = await request(base, `/api/pages/${copiedPageId}/revisions`, {
      method: 'POST', cookie: designer,
      body: { html: '<!doctype html><html><body>COPY_V2</body></html>' }
    });
    assert.equal(appended.status, 200);
    const sourceRaw = await fetch(`${base}/api/pages/${clonePage.id}/revisions/${clonePage.currentRev}/raw`, {
      headers: { Cookie: owner }
    });
    assert.equal((await sourceRaw.text()).includes('SOURCE_HTML'), true);
  });

  await t.test('同项目复制节点：页面卡片复用原页面', async () => {
    const cloned = await request(base, '/api/canvas/clone', {
      method: 'POST', cookie: designer,
      body: {
        sourceProjectId: cloneSource.id,
        targetProjectId: cloneSource.id,
        items: [{ id: clonePageItem.id, x: 600, y: 600 }],
        edges: []
      }
    });
    assert.equal(cloned.status, 200, JSON.stringify(cloned.data));
    assert.equal(cloned.data.pages.length, 0, '同项目复制不应新建页面');
    assert.equal(cloned.data.items[0].refId, clonePage.id);
    assert.notEqual(cloned.data.items[0].id, clonePageItem.id);
  });

  await t.test('复制粘贴沿用现有权限规则', async () => {
    const fromPrivate = await request(base, '/api/canvas/clone', {
      method: 'POST', cookie: designer,
      body: {
        sourceProjectId: privateProject.id,
        targetProjectId: cloneTarget.id,
        items: [{ id: privateItem.id, x: 0, y: 0 }],
        edges: []
      }
    });
    assertDenied(fromPrivate, 403, 'PROJECT_FORBIDDEN');
    assert.equal(JSON.stringify(fromPrivate.data).includes(marker), false);

    const archivedProjectResult = await request(base, '/api/projects', {
      method: 'POST', cookie: owner, body: { name: '复制归档目标' }
    });
    const archivedProject = archivedProjectResult.data.project;
    const archived = await request(base, `/api/projects/${archivedProject.id}/archive`, {
      method: 'POST', cookie: owner
    });
    assert.equal(archived.status, 200);
    const toArchived = await request(base, '/api/canvas/clone', {
      method: 'POST', cookie: designer,
      body: {
        sourceProjectId: cloneSource.id,
        targetProjectId: archivedProject.id,
        items: [{ id: cloneTextItem.id, x: 0, y: 0 }],
        edges: []
      }
    });
    assertDenied(toArchived, 409, 'PROJECT_ARCHIVED');

    const foreignItem = await request(base, '/api/canvas/clone', {
      method: 'POST', cookie: designer,
      body: {
        sourceProjectId: cloneSource.id,
        targetProjectId: cloneTarget.id,
        items: [{ id: privateItem.id, x: 0, y: 0 }],
        edges: []
      }
    });
    assert.equal(foreignItem.status, 400);
    assert.equal(foreignItem.data.error.includes('源节点'), true);
  });

  await t.test('粘贴外部 HTML 片段会包装成完整页面', async () => {
    const result = await request(base, '/api/canvas/page', {
      method: 'POST', cookie: designer,
      body: { projectId: cloneTarget.id, html: '<div><h1>PASTED_FRAGMENT</h1></div>', x: 0, y: 0 }
    });
    assert.equal(result.status, 200, JSON.stringify(result.data));
    assert.equal(result.data.page.projectId, cloneTarget.id);
    assert.equal(result.data.page.currentRev, 1);
    const raw = await fetch(`${base}/api/pages/${result.data.page.id}/revisions/1/raw`, {
      headers: { Cookie: designer }
    });
    const html = await raw.text();
    assert.match(html, /<!doctype html>/i);
    assert.equal(html.includes('PASTED_FRAGMENT'), true);
  });

});
