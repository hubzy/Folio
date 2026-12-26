/* 团队 HTML 资源管理器 · 前端核心
 * 状态、路由、侧栏/顶栏、通用工具、Modal/Toast、缩略图懒加载
 * 依赖：views.js / drawer.js 先注册渲染函数，再由本文件 init
 */
(function () {
  'use strict';

  const AH = window.AH = window.AH || {};

  // ------------------------------------------------------------ 常量
  const KIND_LABEL = { board: '看板', form: '表单', list: '列表', detail: '详情', doc: '文档', other: '其他' };
  const STATE_LABEL = { draft: '草稿', ready: '就绪', delivered: '已交付', deprecated: '废弃' };
  const ROLE_LABEL = { owner: '所有者', admin: '管理员', design: '设计', dev: '开发', preview: '预览' };
  const ROLE_DESC = {
    owner: '全部权限 · 可清空回收站',
    admin: '成员/分享/归档管理 · 可切换三种模式',
    design: '可新建/编辑页面、追加版本、创建分享',
    dev: '只读预览 · 查看样式属性与 skill 提示',
    preview: '只读查看'
  };
  const EXPIRY_LABEL = { active: '生效中', expired: '已过期', revoked: '已吊销' };

  const S = AH.S = {
    state: null,
    mode: 'design',
    route: { name: 'all' },
    modal: null,
    drawer: null,
    devOverlay: null,
    selectedTags: [],
    treeFilter: { q: '', state: '' },
    loading: true
  };

  // ------------------------------------------------------------ 图标
  const icon = (path, extra = '') =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" ${extra}>${path}</svg>`;
  const ICONS = AH.ICONS = {
    grid: icon('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
    star: icon('<path d="M12 3.6l2.5 5.1 5.6.8-4.1 4 1 5.6-5-2.7-5 2.7 1-5.6-4.1-4 5.6-.8z"/>'),
    trash: icon('<path d="M4 7h16M9 7V4.8A1.8 1.8 0 0110.8 3h2.4A1.8 1.8 0 0115 4.8V7m-9 0l1 12.2A1.8 1.8 0 008.8 21h6.4a1.8 1.8 0 001.8-1.8L18 7M10 11v6M14 11v6"/>'),
    settings: icon('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.34 1.87l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.7 1.7 0 00-1.87-.34 1.7 1.7 0 00-1 1.55V21a2 2 0 11-4 0v-.09a1.7 1.7 0 00-1.11-1.55 1.7 1.7 0 00-1.87.34l-.06.06a2 2 0 11-2.83-2.83l.06-.06A1.7 1.7 0 004.6 15a1.7 1.7 0 00-1.55-1H3a2 2 0 110-4h.09A1.7 1.7 0 004.6 8.9a1.7 1.7 0 00-.34-1.87l-.06-.06a2 2 0 112.83-2.83l.06.06A1.7 1.7 0 009 4.54h.08a1.7 1.7 0 001-1.55V3a2 2 0 114 0v.09a1.7 1.7 0 001 1.55 1.7 1.7 0 001.87-.34l.06-.06a2 2 0 112.83 2.83l-.06.06A1.7 1.7 0 0019.4 9v.08a1.7 1.7 0 001.55 1H21a2 2 0 110 4h-.09a1.7 1.7 0 00-1.55 1z"/>'),
    users: icon('<path d="M16 21v-1.8a3.6 3.6 0 00-3.6-3.6H6.6A3.6 3.6 0 003 19.2V21M9.5 11.4a3.6 3.6 0 100-7.2 3.6 3.6 0 000 7.2zM21 21v-1.8a3.6 3.6 0 00-2.7-3.48M16.5 4.3a3.6 3.6 0 010 6.97"/>'),
    tag: icon('<path d="M20.6 13.4l-7.2 7.2a2 2 0 01-2.83 0l-7.2-7.2A2 2 0 013 12V4a1 1 0 011-1h8a2 2 0 011.41.59l7.19 7.19a2 2 0 010 2.83z"/><circle cx="8" cy="8" r="1.3"/>'),
    share: icon('<circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="M8.3 13.2l7.4 4.3M15.7 6.5L8.3 10.8"/>'),
    plus: icon('<path d="M12 5v14M5 12h14"/>'),
    search: icon('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
    close: icon('<path d="M6 6l12 12M18 6L6 18"/>'),
    external: icon('<path d="M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1h5"/>'),
    copy: icon('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 012-2h9"/>'),
    refresh: icon('<path d="M20 11a8 8 0 10-2.3 6M20 4v7h-7"/>'),
    download: icon('<path d="M12 3v12M7 11l5 5 5-5M4 20h16"/>'),
    more: icon('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'),
    chevron: icon('<path d="M9 6l6 6-6 6"/>'),
    layers: icon('<path d="M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5"/>'),
    code: icon('<path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/>'),
    file: icon('<path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5"/>'),
    check: icon('<path d="M4 12.5l5 5L20 6.5"/>'),
    zoomIn: icon('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5M11 8v6M8 11h6"/>'),
    zoomOut: icon('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5M8 11h6"/>'),
    maximize: icon('<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>'),
    upload: icon('<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>'),
    edit: icon('<path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/>'),
    eye: icon('<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/>'),
    info: icon('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'),
    archive: icon('<rect x="3" y="4" width="18" height="4" rx="1.2"/><path d="M5 8v11a1 1 0 001 1h12a1 1 0 001-1V8M10 12h4"/>'),
    home: icon('<path d="M3 11l9-8 9 8M5 9.5V20a1 1 0 001 1h4v-6h4v6h4a1 1 0 001-1V9.5"/>'),
    logout: icon('<path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/>'),
    restore: icon('<path d="M3 12a9 9 0 109-9 9 9 0 00-7.7 4.3M3 4v5h5"/>')
  };

  // ------------------------------------------------------------ 工具
  const esc = AH.esc = s => String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const fmtBytes = AH.fmtBytes = n => {
    if (n == null) return '—';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(2) + ' MB';
  };

  const fmtDate = AH.fmtDate = (iso, full) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    const p = n => String(n).padStart(2, '0');
    const time = `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
    return full ? `${d.getFullYear()}-${time}` : time;
  };

  const fmtRelative = AH.fmtRelative = iso => {
    if (!iso) return '';
    const diff = Date.now() - new Date(iso).getTime();
    if (diff < 60_000) return '刚刚';
    if (diff < 3600_000) return Math.floor(diff / 60_000) + ' 分钟前';
    if (diff < 86400_000) return Math.floor(diff / 3600_000) + ' 小时前';
    if (diff < 30 * 86400_000) return Math.floor(diff / 86400_000) + ' 天前';
    return fmtDate(iso);
  };

  AH.roleLabel = r => ROLE_LABEL[r] || r;
  AH.stateLabel = s => STATE_LABEL[s] || s;
  AH.kindLabel = k => KIND_LABEL[k] || '其他';
  AH.stateFlow = {
    draft: ['draft', 'ready'],
    ready: ['ready', 'draft', 'delivered', 'deprecated'],
    delivered: ['delivered', 'deprecated'],
    deprecated: ['deprecated', 'draft']
  };
  AH.roleDesc = r => ROLE_DESC[r] || '';
  AH.expiryLabel = s => EXPIRY_LABEL[s] || s;

  const projectById = AH.projectById = id => S.state?.projects.find(p => p.id === id) || null;
  const groupById = AH.groupById = id => S.state?.groups.find(g => g.id === id) || null;
  const tagById = AH.tagById = id => S.state?.tags.find(t => t.id === id) || null;
  AH.categories = () => S.state?.categories || [];
  AH.categoryById = id => AH.categories().find(c => c.id === id) || null;
  const pagesOfProject = AH.pagesOfProject = id => S.state?.pages.filter(p => p.projectId === id) || [];
  AH.pageById = id => S.state?.pages.find(p => p.id === id) || null;
  const groupsOfProject = AH.groupsOfProject = id => S.state?.groups.filter(g => g.projectId === id) || [];
  const tagsOfPage = AH.tagsOfPage = page => (page.tags || []).map(tagById).filter(Boolean);

  AH.pagesByGroup = (projectId) => {
    const groups = groupsOfProject(projectId);
    return groups.map(g => ({
      group: g,
      pages: S.state.pages.filter(p => p.groupId === g.id)
        .sort((a, b) => (a.sort || 0) - (b.sort || 0) || String(a.title).localeCompare(String(b.title), 'zh'))
    }));
  };

  // 当前模式下的有效能力（管理员切换模式 = 视图透镜，服务端权限不变）
  AH.caps = () => S.state?.caps || {};
  AH.canWrite = () => Boolean(AH.caps().canWrite) && S.mode === 'design';
  AH.canManage = () => Boolean(AH.caps().canManage) && S.mode === 'design';
  AH.canCreateShare = () => Boolean(AH.caps().canCreateShare) && S.mode === 'design';
  AH.canInspect = () => Boolean(AH.caps().canInspect) && S.mode === 'dev';
  AH.isAdminRole = () => ['owner', 'admin'].includes(S.state?.me?.role);

  // ------------------------------------------------------------ API
  AH.api = async function (path, opts = {}) {
    const { method = 'GET', body } = opts;
    const res = await fetch(path, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    let data = {};
    try { data = await res.json(); } catch { /* 非 JSON 响应 */ }
    if (res.status === 401) {
      location.href = '/login';
      throw new Error('登录已失效');
    }
    if (!res.ok) {
      const err = new Error(data.error || `请求失败（${res.status}）`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    if (data && data.state) {
      S.state = data.state;
      ensureMode();
      AH.renderShell();
    }
    return data;
  };

  AH.reloadState = async function () {
    S.state = await AH.api('/api/state');
    ensureMode();
    AH.renderShell();
  };

  // ------------------------------------------------------------ 提示 / 弹层
  AH.toast = function (msg, type) {
    const el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = msg;
    document.getElementById('toasts').appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity .2s';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 220);
    }, 2600);
  };

  AH.closeLayer = function () {
    const layer = document.getElementById('layer');
    const wasOpen = Boolean(S.modal);
    layer.innerHTML = '';
    S.modal = null;
    document.body.classList.remove('modal-open');
    const onClose = S.modalOnClose;
    S.modalOnClose = null;
    const back = S.modalReturnFocus;
    S.modalReturnFocus = null;
    if (onClose) onClose();
    if (wasOpen && back && back.isConnected && typeof back.focus === 'function') {
      setTimeout(() => back.focus(), 0);
    }
  };

  AH.openModal = function ({ title, body, foot, size = '', onMount, onClose }) {
    const layer = document.getElementById('layer');
    S.modalReturnFocus = document.activeElement && document.activeElement !== document.body
      ? document.activeElement : null;
    S.modalOnClose = onClose || null;
    layer.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal ${size}" role="dialog" aria-modal="true">
          <div class="modal-head"><h3>${esc(title)}</h3>
            <button class="icon-btn" data-close="1" title="关闭">${ICONS.close}</button></div>
          <div class="modal-body">${body}</div>
          ${foot ? `<div class="modal-foot">${foot}</div>` : ''}
        </div>
      </div>`;
    document.body.classList.add('modal-open');
    const backdrop = layer.querySelector('.modal-backdrop');
    backdrop.addEventListener('click', e => {
      if (e.target === backdrop) return AH.closeLayer();
      const hit = e.target.closest && e.target.closest('[data-close]');
      if (hit && backdrop.contains(hit)) AH.closeLayer();
    });
    S.modal = layer.querySelector('.modal');
    if (onMount) onMount(S.modal);
    const first = S.modal.querySelector('input,textarea,select');
    if (first) setTimeout(() => first.focus(), 30);
    return S.modal;
  };

  AH.confirm = function ({ title = '确认操作', message, okText = '确认', danger = false }) {
    return new Promise(resolve => {
      let done = false;
      const finish = v => { if (!done) { done = true; resolve(v); } AH.closeLayer(); };
      const modal = AH.openModal({
        title,
        size: 'sm',
        onClose: () => { if (!done) { done = true; resolve(false); } },
        body: `<div style="font-size:12.5px;color:#4b5766;line-height:1.8">${message}</div>`,
        foot: `<button class="btn" data-x="0">取消</button>
               <button class="btn ${danger ? 'danger' : 'primary'}" data-x="1">${esc(okText)}</button>`
      });
      modal.querySelector('[data-x="0"]').onclick = () => finish(false);
      modal.querySelector('[data-x="1"]').onclick = () => finish(true);
    });
  };

  AH.copyText = async function (text) {
    try {
      await navigator.clipboard.writeText(text);
      AH.toast('已复制到剪贴板', 'ok');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      AH.toast('已复制到剪贴板', 'ok');
    }
  };

  // ------------------------------------------------------------ 路由
  function parseHash() {
    const raw = (location.hash || '#/all').slice(1);
    const [pathPart, queryPart] = raw.split('?');
    const parts = pathPart.split('/').filter(Boolean);
    const query = {};
    if (queryPart) {
      new URLSearchParams(queryPart).forEach((v, k) => { query[k] = v; });
    }
    if (!parts.length) return { name: 'all', query };
    if (parts[0] === 'project') return { name: 'project', id: parts[1], query };
    if (parts[0] === 'page') return { name: 'page', id: parts[1], query };
    if (parts[0] === 'search') return { name: 'search', query };
    if (parts[0] === 'trash') return { name: 'trash', query };
    if (parts[0] === 'settings') return { name: 'settings', query };
    if (parts[0] === 'members') return { name: 'members', query };
    if (parts[0] === 'tags') return { name: 'tags', query };
    if (parts[0] === 'shares') return { name: 'shares', query };
    return { name: 'all', query };
  }

  AH.go = function (hash) {
    if (location.hash === hash) {
      AH.renderContent();
    } else {
      location.hash = hash;
    }
  };

  // ------------------------------------------------------------ 模式
  function ensureMode() {
    const caps = AH.caps();
    const saved = localStorage.getItem('ah.mode');
    const modes = caps.modes || ['design'];
    if (saved && modes.includes(saved)) S.mode = saved;
    else S.mode = caps.defaultMode || modes[0] || 'design';
    // 只读角色不能停留在设计模式
    if (S.mode === 'design' && !caps.canWrite) S.mode = caps.defaultMode || 'preview';
    document.body.dataset.mode = S.mode;
  }

  AH.setMode = function (mode) {
    const modes = AH.caps().modes || [];
    if (!modes.includes(mode)) return;
    if (S.mode === mode && document.body.dataset.mode === mode) return;
    S.mode = mode;
    localStorage.setItem('ah.mode', mode);
    document.body.dataset.mode = mode;
    AH.renderShell();
    AH.renderContent();
    if (S.drawer && !S.drawer.inline) AH.openPageDrawer(S.drawer.pageId, S.drawer.tab);
    if (S.devOverlay && mode !== 'dev') AH.closeDevOverlay();
  };

  // 兼容旧角色值（member/viewer）
  function normalizeRole(role) {
    if (role === 'member') return 'design';
    if (role === 'viewer') return 'preview';
    return role;
  }

  // ------------------------------------------------------------ 侧栏
  function sidebarHtml() {
    const st = S.state;
    if (!st) return '';
    const caps = st.caps;
    const r = S.route;
    const activeProjects = st.projects.filter(p => p.status !== 'archived');
    const archived = st.projects.filter(p => p.status === 'archived');
    const starred = activeProjects.filter(p => p.starred);
    const categories = st.categories || [];
    const catFilter = r.name === 'all' ? (r.query.category || '') : '';
    const uncategorized = activeProjects.filter(p => !p.categoryId);
    const isArchivedView = r.name === 'all' && r.query.archived === '1';
    const isAllView = r.name === 'all' && !r.query.category && !isArchivedView && r.query.starred !== '1';
    const pageRoute = r.name === 'page' ? st.pages.find(p => p.id === r.id) : null;
    const activeProjectId = r.name === 'project' ? r.id : pageRoute?.projectId;

    const projBtn = p => `
      <button class="proj-item ${activeProjectId === p.id ? 'on' : ''}" data-go="#/project/${p.id}">
        <span class="dot" style="background:${esc(p.color || '#185fa5')}"></span>
        <span class="nm">${esc(p.name)}</span>
        ${p.starred ? `<span class="star">★</span>` : ''}
        <span class="cnt">${p.pageCount}</span>
      </button>`;

    const manageItems = [];
    if (caps.canManage) {
      manageItems.push(['#/settings', '团队设置', ICONS.settings, 'settings']);
      manageItems.push(['#/members', '成员管理', ICONS.users, 'members']);
      manageItems.push(['#/shares', '分享管理', ICONS.share, 'shares']);
    }
    if (caps.canWrite) {
      manageItems.push(['#/tags', '标签管理', ICONS.tag, 'tags']);
    }

    return `
      <div class="brand">
        <svg viewBox="0 0 32 32" fill="none"><rect width="32" height="32" rx="9" fill="#0d2947"/>
          <path d="M10 13.5c0-3.2 2.7-5.8 6-5.8s6 2.6 6 5.8v5.2c0 3.6-2.4 6.3-6 6.3s-6-2.7-6-6.3v-5.2z" fill="#2b2b2f"/>
          <path d="M10.6 9.2l-1-4.4 3.5 2.2M21.4 9.2l1-4.4-3.5 2.2" fill="#2b2b2f"/>
          <circle cx="13.2" cy="13.4" r="1.7" fill="#f4c94b"/><circle cx="18.8" cy="13.4" r="1.7" fill="#f4c94b"/>
          <circle cx="13.2" cy="13.4" r=".7" fill="#2b2b2f"/><circle cx="18.8" cy="13.4" r=".7" fill="#2b2b2f"/>
          <path d="M14.6 16.6h2.8l-1.4 1.5-1.4-1.5z" fill="#e78f86"/>
        </svg>
        <div class="bt"><b>${esc(st.workspace.name.split(' · ')[0])}</b><span>${esc(st.workspace.name.split(' · ')[1] || '资产库')}</span></div>
        <span class="role-chip ${st.me.role}">${esc(AH.roleLabel(st.me.role))}</span>
      </div>

      ${caps.canManage ? `<button class="proj-new top" data-new="project" title="新建项目">${ICONS.plus}<span>新建项目</span></button>` : ''}

      <nav class="side-nav">
        <button class="side-item ${isAllView ? 'on' : ''}" data-go="#/all">
          <span class="ic">${ICONS.grid}</span>所有项目
          <span class="count">${activeProjects.length}</span>
        </button>
        <button class="side-item ${r.name === 'trash' ? 'on' : ''}" data-go="#/trash">
          <span class="ic">${ICONS.trash}</span>回收站
          <span class="count pill">${st.trashCount}</span>
        </button>
      </nav>

      <div class="side-sec">
        <div class="side-sec-head"><span>收藏</span><span class="side-cnt">${starred.length}</span></div>
        ${starred.map(p => `
          <div class="side-row">
            ${projBtn(p)}
            ${caps.canWrite ? `<button class="cat-more" data-proj-menu="${p.id}" title="项目设置">${ICONS.more}</button>` : ''}
          </div>`).join('') || '<div class="side-empty">暂无收藏项目</div>'}
      </div>

      <div class="side-sec">
        <div class="side-sec-head"><span>文件夹</span>
          ${caps.canManage ? `<button data-new="category" title="新建分类">+</button>` : ''}
        </div>
        ${categories.map(c => `
          <div class="side-row ${catFilter === c.id ? 'on' : ''}">
            <button class="side-item cat" data-go="#/all?category=${c.id}">
              <span class="ic">${ICONS.layers}</span><span class="nm">${esc(c.name)}</span><span class="count">${c.count || 0}</span>
            </button>
            ${caps.canManage ? `<button class="cat-more" data-cat-menu="${c.id}" title="文件夹设置">${ICONS.more}</button>` : ''}
          </div>`).join('') || '<div class="side-empty">暂无文件夹</div>'}
        ${uncategorized.length ? `
          <div class="side-row ${catFilter === 'none' ? 'on' : ''}">
            <button class="side-item cat" data-go="#/all?category=none">
              <span class="ic">${ICONS.layers}</span><span class="nm">未归类</span><span class="count">${uncategorized.length}</span>
            </button>
          </div>` : ''}
      </div>

      ${manageItems.length ? `
        <div class="side-sec">
          <div class="side-sec-head"><span>团队管理</span></div>
          ${manageItems.map(([href, label, ic, key]) => `
            <button class="side-item ${r.name === key ? 'on' : ''}" data-go="${href}">
              <span class="ic">${ic}</span>${label}
            </button>`).join('')}
        </div>` : ''}

      <div class="side-foot">
        <button class="side-item ${isArchivedView ? 'on' : ''}" data-go="#/all?archived=1">
          <span class="ic">${ICONS.archive}</span>归档<span class="count">${archived.length}</span>
        </button>
        <button class="user-row" data-user-menu="1" title="账号与角色">
          <span class="avatar">${esc(st.me.name.slice(0, 1).toUpperCase())}</span>
          <span class="un"><b>${esc(st.me.name)}</b><span>${esc(AH.roleDesc(st.me.role))}</span></span>
          <span class="role-chip ${st.me.role}">${esc(AH.roleLabel(st.me.role))}</span>
        </button>
      </div>`;
  }

  // ------------------------------------------------------------ 顶栏
  function crumbsHtml() {
    const st = S.state;
    const r = S.route;
    if (!st) return '';
    if (r.name === 'all') {
      return `<span class="cur">${r.query.starred ? '收藏项目' : '所有项目'}</span>`;
    }
    if (r.name === 'project') {
      const p = projectById(r.id);
      return `<a href="#/all">所有项目</a><span class="sep">/</span><span class="cur">${esc(p?.name || '项目')}</span>
        <span class="rev-chip">r${p?.revision ?? 1}</span>`;
    }
    if (r.name === 'page') {
      const pg = st.pages.find(x => x.id === r.id);
      const p = pg ? projectById(pg.projectId) : null;
      return `<a href="#/all">所有项目</a><span class="sep">/</span>
        <a href="#/project/${p?.id || ''}">${esc(p?.name || '项目')}</a><span class="sep">/</span>
        <span class="cur">${esc(pg?.title || '页面')}</span>`;
    }
    const map = { search: '搜索', trash: '回收站', settings: '团队设置', members: '成员管理', tags: '标签管理', shares: '分享管理' };
    return `<span class="cur">${map[r.name] || ''}</span>`;
  }

  function modeSwitchHtml() {
    const caps = AH.caps();
    if (!caps.modes || caps.modes.length < 2) return '';
    const labels = { preview: '预览', design: '设计', dev: '开发' };
    return `<div class="mode-switch" title="管理员可在三种模式间切换，仅影响界面入口">
      ${caps.modes.map(m => `<button class="${S.mode === m ? 'on' : ''}" data-mode="${m}">${labels[m]}</button>`).join('')}
    </div>`;
  }

  function topbarHtml() {
    const caps = AH.caps();
    return `
      <div class="crumbs">${crumbsHtml()}</div>
      <div class="top-spacer"></div>
      <div class="searchbox">
        ${ICONS.search}
        <input id="globalSearch" placeholder="搜索页面 / 正文 / prompt" value="${esc(S.route.name === 'search' ? (S.route.query.q || '') : '')}">
        <kbd>/</kbd>
      </div>
      ${modeSwitchHtml()}
      <button class="icon-btn" data-reload="1" title="刷新数据">${ICONS.refresh}</button>`;
  }

  // ------------------------------------------------------------ 项目工作台
  function projectContext() {
    const st = S.state;
    if (!st) return null;
    const r = S.route;
    if (r.name === 'page') {
      const pg = st.pages.find(p => p.id === r.id);
      const project = pg ? projectById(pg.projectId) : null;
      return project ? { project, page: pg } : null;
    }
    if (r.name === 'project') {
      const project = projectById(r.id);
      return project ? { project, page: null } : null;
    }
    return null;
  }

  function projectSidebarHtml(ctx) {
    const p = ctx.project;
    const tf = S.treeFilter || { q: '', state: '' };
    const q = String(tf.q || '').trim().toLowerCase();
    const allPages = AH.pagesOfProject(p.id);
    const groups = AH.groupsOfProject(p.id).filter(g => !S.share || allPages.some(pg => pg.groupId === g.id));
    const pages = allPages.filter(pg => !tf.state || pg.state === tf.state);
    const archived = p.status === 'archived';
    const activePageId = ctx.page?.id || S.drawer?.pageId;
    const filtering = Boolean(q || tf.state);
    const tree = groups.map(g => {
      const gp = pages.filter(pg => (pg.groupId === g.id) &&
        (!q || pg.title.toLowerCase().includes(q) || g.name.toLowerCase().includes(q)));
      if (!gp.length && filtering) return '';
      return `<div class="tree-group">
        <div class="tree-group-head">
          <span class="chev">${ICONS.chevron}</span>
          <span class="nm">${esc(g.name)}</span>
          <span class="cnt">${gp.length}</span>
          ${!archived && AH.canWrite() ? `<button class="tree-add" data-tb-group="${g.id}" title="向该分组导入">+</button>` : ''}
          ${!archived && AH.canManage() ? `<button class="tree-add" data-group-menu="${g.id}" title="分组设置">⋯</button>` : ''}
        </div>
        ${gp.map(pg => `<button class="tree-page ${activePageId === pg.id ? 'on' : ''}" data-page-open="${pg.id}" title="${esc(pg.title)}">
          <span class="tp-state ${pg.state}" title="状态：${esc(AH.stateLabel(pg.state))}">${esc(AH.stateLabel(pg.state).slice(0, 1))}</span>
          <span class="tp-nm">${esc(pg.title)}</span>
          <span class="tp-v">v${pg.currentRev}</span>
        </button>`).join('')}
      </div>`;
    }).join('');
    return `
      <div class="brand project-brand">
        ${S.share ? `<span class="back-all" title="只读分享">${ICONS.grid}</span>` : `<a class="back-all" href="#/all" title="返回所有项目">${ICONS.grid}</a>`}
        <div class="bt"><b>${esc(p.name)}</b><span>${archived ? '已归档 · 只读' : `${p.pageCount} 个页面 · ${p.groupCount} 个分组`}</span></div>
        ${S.share ? '<span class="share-tag">只读</span>' : (AH.canManage() ? `<button class="icon-btn" data-project-menu="${p.id}" title="项目设置">${ICONS.more}</button>` : '')}
      </div>
      <div class="tree-filter">
        <div class="side-search">${ICONS.search}
          <input id="treeFilter" placeholder="搜索页面 / 分组" value="${esc(tf.q || '')}">
        </div>
        <select id="treeState" class="tree-state-select" title="按状态筛选">
          <option value="">全部状态</option>
          ${Object.entries(STATE_LABEL).map(([v, l]) => `<option value="${v}" ${tf.state === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </div>
      <div class="side-sec" style="flex:1;overflow:auto">
        <div class="side-sec-head"><span>页面与分组</span></div>
        <div class="project-tree">${tree || '<div class="tree-empty">没有匹配的页面</div>'}</div>
      </div>
      <div class="side-foot">
        ${S.share ? '<span class="tree-foot-note">只读分享 · 可浏览与切换页面</span>' : '<a class="tree-foot-link" href="#/all">← 返回所有项目</a>'}
      </div>`;
  }

  function projectTopbarHtml(ctx) {
    const p = ctx.project;
    const archived = p.status === 'archived';
    const f = S.projectFilter || {};
    return `
      <div class="crumbs">
        ${S.share ? '<span class="cur">' + esc(p.name) + '</span>' : `<a href="#/all">所有项目</a><span class="sep">/</span><span class="cur">${esc(p.name)}</span>`}
        <span class="rev-chip">${p.pageCount} 页</span>
        ${S.share ? `<span class="badge blue">${S.share.scope === 'page' ? '单页只读分享' : '项目只读分享'}</span>` : (archived ? '<span class="badge red">已归档</span>' : '')}
      </div>
      <div class="top-spacer"></div>
      ${modeSwitchHtml()}
      ${!archived && AH.canCreateShare() ? `<button class="btn" data-tb="share" title="分享项目">${ICONS.share}<span>分享</span></button>` : ''}
      ${!archived && AH.canWrite() ? `<button class="btn primary" data-tb="import" title="导入 HTML">${ICONS.upload}<span>导入</span></button>` : ''}`;
  }

  function editorTopbarHtml(page) {
    const p = AH.projectById(page.projectId);
    return `
      <div class="crumbs ed-top-crumbs">
        <button class="btn-ghost ed-top-back" data-ed-back-top title="返回项目工作台">${ICONS.chevron}<span>返回</span></button>
        <span class="sep">/</span>
        <a href="#/project/${p.id}">${esc(p.name)}</a><span class="sep">/</span>
        <span class="cur">${esc(page.title)}</span>
        <span class="rev-chip">v${page.currentRev}</span>
        <span class="state ${page.state}">${esc(AH.stateLabel(page.state))}</span>
      </div>
      <div class="top-spacer"></div>`;
  }

  // 可复用的栏宽拖拽：handle 放在面板边缘，宽度写内联样式 + CSS 变量并本地持久化
  AH.initSplitter = function (handle, { panel, side = 'right', min = 200, max = 420, key = 'panel', varName = '', onChange } = {}) {
    if (!handle || !panel) return;
    const clamp = w => Math.round(Math.max(min, Math.min(max, w)));
    const setWidth = w => {
      const next = clamp(w);
      panel.style.width = next + 'px';
      if (varName) document.documentElement.style.setProperty(varName, next + 'px');
      if (onChange) onChange(next);
      return next;
    };
    const saved = Number(localStorage.getItem('ah.size.' + key));
    setWidth(saved > 0 ? saved : panel.getBoundingClientRect().width);
    if (handle.dataset.splitterReady) return;
    handle.dataset.splitterReady = '1';
    let startX = 0, startW = 0, active = false;
    const move = ev => {
      if (!active) return;
      const dx = ev.clientX - startX;
      setWidth(side === 'left' ? startW - dx : startW + dx);
    };
    const up = () => {
      if (!active) return;
      active = false;
      document.body.classList.remove('resizing');
      localStorage.setItem('ah.size.' + key, String(clamp(panel.getBoundingClientRect().width)));
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
    };
    handle.addEventListener('pointerdown', ev => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      active = true;
      startX = ev.clientX;
      startW = panel.getBoundingClientRect().width;
      document.body.classList.add('resizing');
      handle.setPointerCapture?.(ev.pointerId);
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
      handle.addEventListener('pointercancel', up);
    });
  };

  // ------------------------------------------------------------ 外壳渲染
  AH.renderShell = function () {
    if (!S.state) return;
    ensureMode();
    const ctx = projectContext();
    const inProject = Boolean(ctx);
    const editorPage = S.route.name === 'page' && !S.share
      ? S.state.pages.find(p => p.id === S.route.id) : null;
    const inEditor = Boolean(editorPage);
    document.body.classList.toggle('editor-mode', inEditor);
    document.body.classList.toggle('project-mode', inProject || inEditor);
    document.getElementById('sidebar').innerHTML = inEditor ? '' : (inProject ? projectSidebarHtml(ctx) : sidebarHtml());
    document.getElementById('topbar').innerHTML = inEditor
      ? editorTopbarHtml(editorPage)
      : (inProject ? projectTopbarHtml(ctx) : topbarHtml());
    bindShell();
  };

  function bindShell() {
    // 只绑定外壳内的导航/模式按钮。注意不能全局选 [data-mode]：
    // <body data-mode="..."> 也带该属性，误绑会让任意点击触发整页重渲染。
    document.querySelectorAll('#sidebar [data-go], #topbar [data-go]').forEach(el => {
      el.onclick = () => {
        const to = el.dataset.go;
        // 项目页是独立工作台：从项目列表进入时新开标签页
        if (to.startsWith('#/project/')) {
          window.open(location.pathname + to, '_blank');
          return;
        }
        AH.go(to);
      };
    });
    document.querySelectorAll('#topbar [data-mode]').forEach(el => {
      el.onclick = () => AH.setMode(el.dataset.mode);
    });
    const newProject = document.querySelector('[data-new="project"]');
    if (newProject) newProject.onclick = () => AH.openNewProjectModal();
    const newCategory = document.querySelector('[data-new="category"]');
    if (newCategory) newCategory.onclick = () => AH.openCategoryModal();
    document.querySelectorAll('#sidebar [data-cat-menu]').forEach(el => {
      el.onclick = e => { e.stopPropagation(); AH.openCategoryModal(el.dataset.catMenu); };
    });
    document.querySelectorAll('#sidebar [data-proj-menu]').forEach(el => {
      el.onclick = e => { e.stopPropagation(); AH.openProjectModal(el.dataset.projMenu); };
    });
    const reload = document.querySelector('[data-reload]');
    if (reload) reload.onclick = async () => {
      await AH.reloadState();
      AH.renderContent();
      AH.toast('数据已刷新');
    };
    const userBtn = document.querySelector('[data-user-menu]');
    if (userBtn) userBtn.onclick = () => openUserMenu();

    const search = document.getElementById('globalSearch');
    if (search) {
      search.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          const q = search.value.trim();
          AH.go(q ? `#/search?q=${encodeURIComponent(q)}` : '#/all');
          search.blur();
        }
        if (e.key === 'Escape') search.blur();
      });
    }

    // 项目工作台：左侧页面树 / 顶部工具条
    const ctx = projectContext();
    if (ctx) {
      const pid = ctx.project.id;
      document.querySelectorAll('#sidebar [data-page-open]').forEach(el => {
        el.onclick = () => AH.openDockedPage(el.dataset.pageOpen);
      });
      document.querySelectorAll('#sidebar [data-tb-group]').forEach(el => {
        el.onclick = e => { e.stopPropagation(); AH.openImportModal({ projectId: pid, groupId: el.dataset.tbGroup }); };
      });
      document.querySelectorAll('#sidebar [data-group-menu]').forEach(el => {
        el.onclick = e => { e.stopPropagation(); AH.openGroupMenu(el.dataset.groupMenu); };
      });
      const projMenu = document.querySelector('#sidebar [data-project-menu]');
      if (projMenu) projMenu.onclick = () => AH.openProjectModal(pid);
      const tb = act => document.querySelector(`#topbar [data-tb="${act}"]`);
      const shareBtn = tb('share');
      if (shareBtn) shareBtn.onclick = () => AH.openShareModal({ scope: 'project', targetId: pid });
      const importBtn = tb('import');
      if (importBtn) importBtn.onclick = () => AH.openImportModal({ projectId: pid });

      // 左侧列表筛选：搜索只作用于树；状态同时筛选画布
      const treeFilter = document.getElementById('treeFilter');
      if (treeFilter) {
        let timer = null;
        treeFilter.oninput = () => {
          clearTimeout(timer);
          timer = setTimeout(() => {
            S.treeFilter.q = treeFilter.value.trim();
            const pos = treeFilter.selectionStart;
            AH.renderShell();
            const next = document.getElementById('treeFilter');
            if (next) { next.focus(); next.setSelectionRange(pos, pos); }
          }, 180);
        };
      }
      const treeState = document.getElementById('treeState');
      if (treeState) {
        treeState.onchange = () => {
          S.treeFilter.state = treeState.value;
          S.projectFilter.state = treeState.value;
          AH.renderShell();
          AH.renderContent();
        };
      }
    }

    // 左侧栏宽拖拽（编辑器页由 editor.js 自己挂载）
    const sidebarEl = document.getElementById('sidebar');
    const sidebarRz = document.getElementById('sidebarResizer');
    if (sidebarEl && !document.body.classList.contains('editor-mode')) {
      let rz = sidebarRz;
      if (!rz) {
        rz = document.createElement('div');
        rz.id = 'sidebarResizer';
        rz.className = 'side-resizer';
        document.getElementById('app').append(rz);
      }
      rz.style.display = '';
      AH.initSplitter(rz, {
        panel: sidebarEl, side: 'right', min: 200, max: 420,
        key: 'sidebar', varName: '--sidebar-w'
      });
    } else if (sidebarRz) {
      sidebarRz.style.display = 'none';
    }
  }

  function openUserMenu() {
    const st = S.state;
    const modal = AH.openModal({
      title: '账号信息',
      size: 'sm',
      body: `
        <div class="person" style="margin-bottom:14px">
          <span class="avatar" style="width:38px;height:38px;flex:0 0 38px;font-size:14px">${esc(st.me.name.slice(0, 1))}</span>
          <div><b style="font-size:14px">${esc(st.me.name)}</b>
          <div style="font-size:11.5px;color:#8a94a3">${esc(st.me.email)} · ${esc(AH.roleLabel(st.me.role))}</div></div>
        </div>
        <div class="kv-line"><span>角色权限</span><span>${esc(AH.roleDesc(st.me.role))}</span></div>
        <div class="kv-line"><span>当前模式</span><span>${({ preview: '预览', design: '设计', dev: '开发' })[S.mode]}</span></div>
        <div class="kv-line"><span>工作区</span><span>${esc(st.workspace.name)}</span></div>`,
      foot: `<button class="btn" data-x="close">关闭</button>
             <button class="btn danger" data-x="logout">${ICONS.logout}<span>退出登录</span></button>`
    });
    modal.querySelector('[data-x="close"]').onclick = () => AH.closeLayer();
    modal.querySelector('[data-x="logout"]').onclick = async () => {
      await fetch('/api/auth/logout', { method: 'POST' });
      location.href = '/login';
    };
  }

  // ------------------------------------------------------------ 缩略图懒加载
  let observer = null;

  function fitFrame(frame) {
    if (frame.closest('.canvas-frame') || frame.closest('.drawer-preview')) return;
    const vw = Number(frame.dataset.vw);
    const vh = Number(frame.dataset.vh);
    const box = frame.parentElement;
    if (!vw || !vh || !box || !box.clientWidth) return;
    const scale = Math.max(box.clientWidth / vw, box.clientHeight / vh);
    frame.style.width = vw + 'px';
    frame.style.height = vh + 'px';
    frame.style.transform = `scale(${scale.toFixed(4)})`;
    frame.style.transformOrigin = 'top left';
  }
  AH.fitFrames = function (root) {
    (root || document).querySelectorAll('iframe[data-fit]').forEach(fitFrame);
  };

  AH.initThumbs = function (root) {
    const frames = (root || document).querySelectorAll('iframe[data-src]');
    if (!frames.length) return;
    if (!('IntersectionObserver' in window)) {
      frames.forEach(f => { f.src = f.dataset.src; f.removeAttribute('data-src'); });
      AH.fitFrames(root);
      return;
    }
    if (!observer) {
      observer = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          const f = entry.target;
          if (f.dataset.src) {
            f.src = f.dataset.src;
            f.removeAttribute('data-src');
          }
          observer.unobserve(f);
        });
      }, { rootMargin: '240px 0px' });
    }
    frames.forEach(f => observer.observe(f));
    requestAnimationFrame(() => AH.fitFrames(root));
  };

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => AH.fitFrames(document), 120);
  });

  AH.thumbHtml = function (page, width, height, opts = {}) {
    const scale = width / (page.viewportW || 1440);
    const frameH = Math.round((page.viewportH || 900) * scale);
    const src = AH.pageSrc(page);
    return `<iframe sandbox="allow-scripts" loading="lazy" data-src="${src}"
      style="width:${page.viewportW || 1440}px;height:${page.viewportH || 900}px;transform:scale(${scale.toFixed(4)});${frameH < height ? '' : ''}"></iframe>`;
  };

  // 登录态与只读分享共用同一套页面渲染入口
  AH.pageSrc = function (page, rev) {
    if (S.share) {
      return `/s/${encodeURIComponent(S.share.token)}/${page.id}?embed=1${rev ? '&rev=' + rev : ''}`;
    }
    return `/view/${page.id}?rev=${rev || page.currentRev}`;
  };
  AH.pageDetailApi = function (pageId) {
    return S.share
      ? `/api/share/${encodeURIComponent(S.share.token)}/pages/${pageId}`
      : '/api/pages/' + pageId;
  };

  // ------------------------------------------------------------ 内容路由
  AH.renderContent = function () {
    const el = document.getElementById('content');
    if (!S.state) {
      el.innerHTML = '<div class="loading-center"><span class="spinner"></span>正在载入资产库…</div>';
      return;
    }
    const r = S.route;
    const renderers = {
      all: 'renderAllProjects',
      project: 'renderProject',
      search: 'renderSearch',
      trash: 'renderTrash',
      settings: 'renderSettings',
      members: 'renderMembers',
      tags: 'renderTags',
      shares: 'renderShares'
    };
    if (r.name === 'page') {
      const pg = S.state.pages.find(p => p.id === r.id);
      if (!pg) {
        el.innerHTML = '<div class="empty-box"><h3>页面不存在</h3><p>可能已被移入回收站或删除。</p><a class="btn" href="#/all">返回所有项目</a></div>';
        return;
      }
      if (AH.renderPageEditor && !S.share) {
        const tab = r.query.tab || 'versions';
        el.innerHTML = AH.renderPageEditor(pg.id, tab);
        if (AH.initPageEditor) AH.initPageEditor(pg.id, tab);
        return;
      }
      // 分享模式：沿用项目工作台布局
      const savedRoute = S.route;
      S.route = { name: 'project', id: pg.projectId, query: {} };
      el.innerHTML = AH.renderProject();
      AH.initThumbs(el);
      if (AH.afterRender) AH.afterRender(el);
      S.route = savedRoute;
      if (document.body.classList.contains('project-mode') && AH.openDockedPage) {
        AH.openDockedPage(r.id, r.query.tab || 'versions');
      } else {
        AH.openPageDrawer(r.id, r.query.tab || 'versions');
      }
      return;
    }
    const fn = AH[renderers[r.name]];
    if (!fn) {
      el.innerHTML = '<div class="empty-box"><h3>页面不存在</h3></div>';
      return;
    }
    el.innerHTML = fn();
    AH.initThumbs(el);
    if (AH.afterRender) AH.afterRender(el);
  };

  // ------------------------------------------------------------ 事件委托（全局）
  function bindGlobal() {
    window.addEventListener('hashchange', () => {
      S.route = parseHash();
      closeDrawer();
      AH.renderShell();
      AH.renderContent();
    });

    document.addEventListener('keydown', e => {
      const target = e.target;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (e.key === 'Escape') {
        if (S.devOverlay) { AH.closeDevOverlay(); return; }
        if (S.modal) { AH.closeLayer(); return; }
        if (S.drawer) {
          const docked = S.drawer.dock;
          const pid = S.drawer.projectId;
          closeDrawer();
          if (!docked && pid) AH.go('#/project/' + pid);
          return;
        }
      }
      if (!typing && e.key === '/') {
        e.preventDefault();
        const input = document.getElementById('globalSearch');
        if (input) input.focus();
      }
      if (!typing && e.key === 'Enter' && S.modal) {
        const primary = S.modal.querySelector('.modal-foot .btn.primary, .modal-foot .btn.danger');
        if (primary) primary.click();
      }
    });
  }

  function closeDrawer() {
    if (S.drawer) {
      S.drawer = null;
      const d = document.querySelector('.drawer');
      const b = document.querySelector('.backdrop');
      if (d) d.remove();
      if (b) b.remove();
    }
  }
  AH.closeDrawer = closeDrawer;

  // 供 drawers 实现覆盖
  AH.openPageDrawer = AH.openPageDrawer || function () { AH.toast('抽屉尚未加载'); };
  AH.closeDevOverlay = AH.closeDevOverlay || function () {};

  // ------------------------------------------------------------ 启动
  function shareBootInfo() {
    if (window.__SHARE_BOOT__) return window.__SHARE_BOOT__;
    const m = location.pathname.match(/^\/s\/([^/]+)(?:\/([^/]+))?$/);
    return m ? { token: m[1], pageId: m[2] || null } : null;
  }

  async function initShare(boot) {
    document.body.classList.add('share-mode');
    S.share = { token: boot.token, pageId: boot.pageId || null };
    document.getElementById('content').innerHTML = '<div class="loading-center"><span class="spinner"></span>正在载入分享内容…</div>';
    try {
      const data = await AH.api('/api/share/' + encodeURIComponent(boot.token));
      S.share.scope = data.share.scope;
      S.share.targetId = data.share.targetId;
      S.state = {
        me: { id: 'share', name: '只读访客', email: '', role: 'preview' },
        caps: {
          role: 'preview', canWrite: false, canInspect: false, canManage: false,
          canManageProjects: false, canManageMembers: false, canManageShares: false,
          canCreateShare: false, canPurge: false, canEmptyTrash: false,
          modes: ['preview'], defaultMode: 'preview'
        },
        info: { dataDir: '', appDir: '', port: '', version: '' },
        workspace: data.workspace,
        projects: [data.project],
        groups: data.groups,
        pages: data.pages,
        tags: data.tags,
        trashCount: 0,
        stats: {},
        members: [],
        shares: []
      };
      S.route = { name: 'project', id: data.project.id, query: {} };
      ensureMode();
      AH.renderShell();
      AH.renderContent();
      if (boot.pageId && data.pages.some(p => p.id === boot.pageId) && AH.openDockedPage) {
        AH.openDockedPage(boot.pageId);
      }
    } catch (err) {
      document.getElementById('app').innerHTML = `
        <div class="share-fail">
          <div class="share-fail-box">
            <h1>链接已失效</h1>
            <p>${esc(err.status === 410 ? '该分享链接已被吊销或已超过有效期。' : err.message || '无法读取分享内容。')}<br>如需继续查看，请联系分享人重新生成链接。</p>
          </div>
        </div>`;
    }
  }

  AH.init = async function () {
    const boot = shareBootInfo();
    bindGlobal();
    if (boot) return initShare(boot);
    S.route = parseHash();
    document.getElementById('content').innerHTML = '<div class="loading-center"><span class="spinner"></span>正在载入资产库…</div>';
    try {
      S.state = await AH.api('/api/state');
      ensureMode();
      AH.renderShell();
      AH.renderContent();
    } catch (err) {
      if (err.status === 401) {
        location.href = '/login';
        return;
      }
      document.getElementById('content').innerHTML = `
        <div class="empty-box"><h3>无法连接服务</h3><p>${esc(err.message)}</p>
        <button class="btn primary" onclick="location.reload()">重试</button></div>`;
    }
  };

  window.addEventListener('load', () => AH.init());
})();
