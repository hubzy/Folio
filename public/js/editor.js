/* 页面编辑器：参考设计工具的「图标栏 + 左面板 + 画布 + 右检查器」结构，区块可插槽扩展 */
(function () {
  'use strict';
  const AH = window.AH;
  const S = AH.S;
  const esc = AH.esc;
  const I = AH.ICONS;

  // ------------------------------------------------------------ 槽位注册
  // 后续新增面板 / 属性区 / 工具栏时，只需 registerEditorSlot，不动主布局
  AH.editorSlots = {
    rail: [], leftTop: [], leftBottom: [],
    canvasTop: [], canvasBottom: [], toolbar: [],
    inspectorTop: [], inspectorBottom: []
  };
  AH.registerEditorSlot = function (name, def) {
    if (!AH.editorSlots[name] || !def || typeof def.render !== 'function') return () => {};
    AH.editorSlots[name].push(def);
    return () => {
      AH.editorSlots[name] = AH.editorSlots[name].filter(d => d !== def);
    };
  };
  function slotHtml(name, ctx) {
    return (AH.editorSlots[name] || []).map(d => {
      try { return d.render(ctx) || ''; } catch (err) { return ''; }
    }).join('');
  }
  AH.editorSlotHtml = slotHtml;

  const STATES = { draft: '草稿', ready: '就绪', delivered: '已交付', deprecated: '废弃' };
  const MODE_LABEL = { preview: '预览', design: '设计', dev: '开发' };

  // 左栏页面树：支持按标题/分组名搜索与按状态过滤
  function buildTree(page, project, groups, pages, filter = {}) {
    const kw = String(filter.q || '').trim().toLowerCase();
    const st = filter.state || '';
    return groups.map(g => {
      const gp = pages.filter(p => p.groupId === g.id
        && (!st || p.state === st)
        && (!kw || p.title.toLowerCase().includes(kw) || g.name.toLowerCase().includes(kw)));
      if (!gp.length) return '';
      return `<div class="ed-group">
        <div class="ed-group-h"><span>${esc(g.name)}</span><span>${gp.length}</span></div>
        ${gp.map(p => `<button class="ed-page ${p.id === page.id ? 'on' : ''}" data-ed-page="${p.id}">
          <span class="d" style="background:${esc(p.color || project?.color || '#185fa5')}"></span>
          <span class="t">${esc(p.title)}</span>
          <span class="ed-st ${p.state}" title="状态：${esc(AH.stateLabel(p.state))}">${esc(AH.stateLabel(p.state))}</span>
          <span class="v">v${p.currentRev}</span>
        </button>`).join('')}
      </div>`;
    }).join('');
  }

  // ------------------------------------------------------------ 结构
  AH.renderPageEditor = function (pageId, tab = 'versions') {
    const page = S.state.pages.find(p => p.id === pageId);
    if (!page) return '<div class="empty-box"><h3>页面不存在</h3></div>';
    const project = AH.projectById(page.projectId);
    const groups = AH.groupsOfProject(page.projectId);
    const pages = AH.pagesOfProject(page.projectId);
    const ctx = { page, project, groups, pages, tab };
    const tf = S.treeFilter || { q: '', state: '' };
    const tree = buildTree(page, project, groups, pages, tf);
    const rails = [
      ['pages', I.layers, '页面'],
      ['versions', I.file, '版本'],
      ['info', I.info, '信息'],
      ...(AH.canInspect() ? [['dev', I.code, '开发']] : [])
    ];
    const inspTabs = [
      ['info', I.info, '信息'],
      ['versions', I.file, '版本'],
      ...(AH.canInspect() ? [['dev', I.code, '开发']] : [])
    ];
    return `
      <div class="editor" id="pageEditor" data-page="${page.id}">
        <aside class="editor-rail">
          <button class="ed-rail-btn" data-ed-back title="返回项目工作台">${I.chevron}</button>
          <span class="ed-rail-sep"></span>
          ${rails.map(([k, ic, l]) => `<button class="ed-rail-btn" data-ed-rail="${k}" title="${l}">${ic}</button>`).join('')}
          ${slotHtml('rail', ctx)}
          <span class="ed-rail-foot"><span class="avatar">${esc(S.state.me.name.slice(0, 1))}</span></span>
        </aside>

        <section class="editor-left" id="editorLeft">
          <div class="ed-panel-head"><span>页面与分组</span>
            <button class="icon-btn" data-ed-project title="在项目工作台打开">${I.external}</button></div>
          <div class="ed-tree-filter">
            <div class="side-search">${I.search}
              <input id="edTreeSearch" placeholder="搜索页面 / 分组" value="${esc(tf.q || '')}">
            </div>
            <select id="edTreeState" class="tree-state-select" title="按状态筛选">
              <option value="">全部状态</option>
              ${Object.entries(STATES).map(([v, l]) => `<option value="${v}" ${tf.state === v ? 'selected' : ''}>${l}</option>`).join('')}
            </select>
          </div>
          <div class="ed-tree" id="edTree">${tree || '<div class="side-empty">没有匹配的页面</div>'}</div>
          ${slotHtml('leftTop', ctx)}
          <div class="ed-panel-head sub"><span>当前页版本</span><span id="edVerCount">—</span></div>
          <div class="ed-versions" id="edVersions"><div class="ed-hint">载入版本…</div></div>
          ${slotHtml('leftBottom', ctx)}
          <div class="ed-resizer right" data-resize="editor-left" title="拖动调整栏宽"></div>
        </section>

        <section class="editor-canvas" id="editorCanvas">
          <div class="ed-canvas-top">${slotHtml('canvasTop', ctx)}
            <span class="ed-canvas-label">${esc(page.title)}</span>
            <span class="ed-canvas-meta">${page.viewportW || 1440}×${page.viewportH || 900}</span>
          </div>
          <div class="ed-viewport" id="edViewport">
            <div class="ed-stage" id="edStage">
              <iframe sandbox="allow-scripts" id="edFrame" src="${AH.pageSrc(page)}"
                style="width:${page.viewportW || 1440}px;height:${page.viewportH || 900}px"></iframe>
            </div>
          </div>
          <div class="ed-floatbar">
            <button data-ed-zoom="out" title="缩小">−</button>
            <button class="zoom-label" data-ed-zoom="fit" title="适应画布">100%</button>
            <button data-ed-zoom="in" title="放大">+</button>
            <span class="sep"></span>
            <button data-ed-tool="interact" title="切换交互 / 拖拽">${I.eye || I.grid}</button>
            <button data-ed-tool="reload" title="刷新预览">${I.refresh}</button>
            <button data-ed-tool="preview" title="新窗口打开">${I.external}</button>
            ${S.share ? '' : `<button data-ed-tool="download" title="下载当前版本">${I.download}</button>`}
            ${AH.canCreateShare() ? `<button data-ed-tool="share" title="分享页面">${I.share}</button>` : ''}
            ${slotHtml('toolbar', ctx)}
          </div>
          ${slotHtml('canvasBottom', ctx)}
        </section>

        <aside class="editor-right" id="editorRight">
          <div class="ed-right-rail">
            ${inspTabs.map(([k, ic, l]) => `<button data-ed-insp="${k}" title="${l}">${ic}</button>`).join('')}
            ${(AH.caps().modes || []).length > 1 ? `
              <span class="ed-rail-sep"></span>
              ${AH.caps().modes.map(m => `<button class="${S.mode === m ? 'on' : ''}" data-ed-mode="${m}" title="切换到${MODE_LABEL[m]}模式">${MODE_LABEL[m].slice(0, 1)}</button>`).join('')}` : ''}
          </div>
          <div class="ed-inspector" id="editorInspector"><div class="loading-center"><span class="spinner"></span>载入页面…</div></div>
          ${slotHtml('inspectorTop', ctx)}
          ${slotHtml('inspectorBottom', ctx)}
          <div class="ed-resizer left" data-resize="editor-right" title="拖动调整栏宽"></div>
        </aside>
      </div>`;
  };

  // ------------------------------------------------------------ 交互
  AH.initPageEditor = function (pageId, tab = 'versions') {
    const page = S.state.pages.find(p => p.id === pageId);
    const root = document.getElementById('pageEditor');
    if (!page || !root) return;
    const projectId = page.projectId;
    const project = AH.projectById(projectId);
    const groups = AH.groupsOfProject(projectId);
    const pages = AH.pagesOfProject(projectId);
    const viewport = document.getElementById('edViewport');
    const stage = document.getElementById('edStage');
    const frame = document.getElementById('edFrame');
    const label = root.querySelector('.ed-floatbar .zoom-label');
    const vw = page.viewportW || 1440;
    const vh = page.viewportH || 900;
    const view = { s: 1, x: 0, y: 0, manual: false };
    let rev = page.currentRev;

    const applyView = () => {
      stage.style.transform = `translate(${Math.round(view.x)}px, ${Math.round(view.y)}px) scale(${view.s.toFixed(4)})`;
      label.textContent = Math.round(view.s * 100) + '%';
    };
    const fit = () => {
      const pad = 56;
      const s = Math.min((viewport.clientWidth - pad * 2) / vw, (viewport.clientHeight - pad * 2) / vh);
      view.s = Math.max(0.12, Math.min(1.5, s || 0.5));
      view.x = (viewport.clientWidth - vw * view.s) / 2;
      view.y = (viewport.clientHeight - vh * view.s) / 2;
      view.manual = false;
      applyView();
    };
    const zoomAt = (factor, cx, cy) => {
      const next = Math.max(0.1, Math.min(3, view.s * factor));
      const rect = viewport.getBoundingClientRect();
      const px = (cx ?? rect.width / 2);
      const py = (cy ?? rect.height / 2);
      view.x = px - (px - view.x) * (next / view.s);
      view.y = py - (py - view.y) * (next / view.s);
      view.s = next; view.manual = true; applyView();
    };
    requestAnimationFrame(fit);

    // 平移（未开启交互时）
    let drag = null;
    viewport.addEventListener('pointerdown', e => {
      if (e.button !== 0 || root.classList.contains('ed-interact')) return;
      if (e.target.closest('.ed-floatbar')) return;
      e.preventDefault();
      drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
      viewport.classList.add('panning');
      viewport.setPointerCapture?.(e.pointerId);
    });
    viewport.addEventListener('pointermove', e => {
      if (!drag) return;
      view.x = drag.vx + (e.clientX - drag.x);
      view.y = drag.vy + (e.clientY - drag.y);
      view.manual = true;
      applyView();
    });
    const endDrag = () => { drag = null; viewport.classList.remove('panning'); };
    viewport.addEventListener('pointerup', endDrag);
    viewport.addEventListener('pointercancel', endDrag);
    viewport.addEventListener('wheel', e => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const rect = viewport.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.08 : 0.93, e.clientX - rect.left, e.clientY - rect.top);
    }, { passive: false });

    root.querySelectorAll('[data-ed-zoom]').forEach(b => {
      b.onclick = () => {
        const k = b.dataset.edZoom;
        if (k === 'fit') return fit();
        zoomAt(k === 'in' ? 1.12 : 0.89);
      };
    });

    const openPreview = () => window.open(AH.pageSrc(page, rev), '_blank');
    root.querySelectorAll('[data-ed-tool]').forEach(b => {
      b.onclick = () => {
        const k = b.dataset.edTool;
        if (k === 'interact') {
          root.classList.toggle('ed-interact');
          b.classList.toggle('on', root.classList.contains('ed-interact'));
        } else if (k === 'reload') {
          frame.src = AH.pageSrc(page, rev);
        } else if (k === 'preview') {
          openPreview();
        } else if (k === 'download') {
          window.open(`/raw/${page.id}?rev=${rev}`, '_blank');
        } else if (k === 'share') {
          AH.openShareModal({ scope: 'page', targetId: page.id });
        }
      };
    });

    // 右侧模式切换（原顶部工具栏能力，移入检查器侧栏）
    root.querySelectorAll('[data-ed-mode]').forEach(b => {
      b.onclick = () => AH.setMode(b.dataset.edMode);
    });

    // 左侧页面树 / 返回 / 项目
    root.querySelector('[data-ed-back]').onclick = () => AH.go('#/project/' + projectId);
    root.querySelector('[data-ed-project]').onclick = () => window.open(location.pathname + '#/project/' + projectId, '_blank');
    const treeBox = document.getElementById('edTree');
    const bindTree = () => {
      treeBox.querySelectorAll('[data-ed-page]').forEach(b => {
        b.onclick = () => AH.go('#/page/' + b.dataset.edPage + '?tab=' + tab);
      });
    };
    bindTree();
    // 搜索 / 状态过滤只作用于左栏列表，不重建画布，保留当前缩放与平移
    const rerenderTree = () => {
      const q = document.getElementById('edTreeSearch')?.value || '';
      const st = document.getElementById('edTreeState')?.value || '';
      S.treeFilter = { q: q.trim(), state: st };
      treeBox.innerHTML = buildTree(page, project, groups, pages, { q, state: st }) || '<div class="side-empty">没有匹配的页面</div>';
      bindTree();
    };
    let treeTimer = null;
    const searchEl = document.getElementById('edTreeSearch');
    const stateEl = document.getElementById('edTreeState');
    if (searchEl) {
      searchEl.oninput = () => {
        clearTimeout(treeTimer);
        treeTimer = setTimeout(rerenderTree, 150);
      };
    }
    if (stateEl) stateEl.onchange = rerenderTree;

    // 版本列表（由详情接口回填）
    const verBox = document.getElementById('edVersions');
    const verCount = document.getElementById('edVerCount');
    const renderVersions = detail => {
      const revs = [...(detail.revs || [])].sort((a, b) => b.n - a.n);
      verCount.textContent = revs.length ? String(revs.length) : '0';
      verBox.innerHTML = revs.length ? revs.map(r => `
        <button class="ed-ver ${r.n === rev ? 'on' : ''}" data-ed-rev="${r.n}">
          <span class="n">v${r.n}</span>
          <span class="note">${esc(r.note || '未命名版本')}</span>
          ${r.n === page.currentRev ? '<span class="cur">当前</span>' : (r.restoredFrom ? `<span class="cur">v${r.restoredFrom}</span>` : '')}
        </button>`).join('') : '<div class="ed-hint">还没有版本</div>';
      verBox.querySelectorAll('[data-ed-rev]').forEach(b => {
        b.onclick = () => {
          rev = Number(b.dataset.edRev);
          frame.src = AH.pageSrc(page, rev);
          verBox.querySelectorAll('.ed-ver').forEach(x => x.classList.toggle('on', x === b));
        };
      });
    };
    AH.onInlineLoaded = detail => { if (root.isConnected) renderVersions(detail); };

    // 右侧检查器（复用详情抽屉的内容与动作）
    AH.mountInlineDrawer(document.getElementById('editorInspector'), page.id, tab);
    const setInspTab = k => {
      root.querySelectorAll('[data-ed-insp]').forEach(x => x.classList.toggle('on', x.dataset.edInsp === k));
      root.querySelectorAll('[data-ed-rail]').forEach(x => x.classList.toggle('on', x.dataset.edRail === k));
      AH.switchInlineTab(k);
    };
    root.querySelectorAll('[data-ed-insp]').forEach(b => { b.onclick = () => setInspTab(b.dataset.edInsp); });
    root.querySelectorAll('[data-ed-rail]').forEach(b => {
      b.onclick = () => {
        const k = b.dataset.edRail;
        if (k === 'pages') {
          root.querySelectorAll('[data-ed-rail]').forEach(x => x.classList.toggle('on', x === b));
          document.getElementById('edTree')?.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        }
        if (k === 'versions') verBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        setInspTab(k);
      };
    });
    root.querySelectorAll('[data-ed-insp]').forEach(x => x.classList.toggle('on', x.dataset.edInsp === tab));
    root.querySelectorAll('[data-ed-rail]').forEach(x => x.classList.toggle('on', x.dataset.edRail === (tab === 'versions' ? 'versions' : tab)));

    // 左右栏宽拖拽（本地持久化，画布 flex 自适应）
    if (AH.initSplitter) {
      AH.initSplitter(root.querySelector('[data-resize="editor-left"]'), {
        panel: document.getElementById('editorLeft'), side: 'right',
        min: 220, max: 380, key: 'edLeft', varName: '--ed-left-w'
      });
      AH.initSplitter(root.querySelector('[data-resize="editor-right"]'), {
        panel: document.getElementById('editorRight'), side: 'left',
        min: 280, max: 480, key: 'edRight', varName: '--ed-right-w'
      });
    }
  };
})();
