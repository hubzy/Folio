/* 团队 HTML 资源管理器 · 视图：所有项目 / 项目网格与画布 / 搜索 / 回收站 */
(function () {
  'use strict';
  const AH = window.AH;
  const S = AH.S;
  const esc = AH.esc;
  const I = AH.ICONS;

  const stateBadge = page => `<span class="state ${page.state}">${esc(AH.stateLabel(page.state))}</span>`;
  const tagChip = tag => `<span class="tag"><span class="d" style="background:${esc(tag.color)}"></span>${esc(tag.name)}</span>`;

  function coverThumb(project, w, h) {
    const pages = AH.pagesOfProject(project.id);
    if (!pages.length) return '<div class="empty">暂无页面</div>';
    const page = pages.slice().sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
    return `<div class="frame-wrap"><iframe sandbox="allow-scripts" loading="lazy" data-fit="1"
      data-vw="${page.viewportW || 1440}" data-vh="${page.viewportH || 900}"
      data-src="${AH.pageSrc(page)}"
      style="width:${page.viewportW || 1440}px;height:${page.viewportH || 900}px;border:0;pointer-events:none"></iframe></div>`;
  }

  function projectCard(p) {
    return `<article class="project-card" data-act="open-project" data-id="${p.id}">
      <div class="thumb">${coverThumb(p, 232, 142)}</div>
      <div class="pc-body">
        <span class="dot" style="background:${esc(p.color || '#185fa5')}"></span>
        <div style="min-width:0">
          <div class="nm">${esc(p.name)}</div>
          <div class="meta">${p.pageCount} 个页面 · ${p.groupCount} 个分组${p.status === 'archived' ? ' · 已归档' : ''}</div>
        </div>
        ${p.starred ? `<span class="star">★</span>` : ''}
        ${(p.status === 'archived' ? AH.canManage() : AH.canWrite()) ? `<button class="icon-btn" data-act="project-menu" data-id="${p.id}" title="项目设置" style="margin-left:auto">${I.more}</button>` : ''}
      </div>
    </article>`;
  }

  // ------------------------------------------------------------ 所有项目
  AH.renderAllProjects = function () {
    const q = S.route.query || {};
    const starredOnly = q.starred === '1';
    const archivedOnly = q.archived === '1';
    const folderId = q.category || '';
    const folder = folderId === 'none' ? { id: 'none', name: '未归类' } : AH.categoryById(folderId);
    let list = S.state.projects;
    if (archivedOnly) list = list.filter(p => p.status === 'archived');
    else if (folderId === 'none') list = list.filter(p => p.status !== 'archived' && !p.categoryId);
    else if (folderId) list = list.filter(p => p.status !== 'archived' && p.categoryId === folderId);
    else if (starredOnly) list = list.filter(p => p.starred && p.status !== 'archived');
    else list = list.filter(p => p.status !== 'archived');

    const title = archivedOnly ? '已归档项目' : folder ? folder.name : starredOnly ? '收藏项目' : '所有项目';
    const sub = archivedOnly
      ? '归档项目只读保留，可随时恢复'
      : folderId === 'none'
        ? '未归入任何文件夹的项目，可在项目设置中归类'
        : folder
          ? '文件夹内的项目，点击项目进入工作台'
          : starredOnly ? '侧栏标星的项目' : '团队 HTML 资产，按项目分组沉淀';

    const hintDismissed = localStorage.getItem('ah.assetsHint') === '1';
    const info = S.state.info || {};

    return `
      <div class="page-head">
        <div>
          <h1>${esc(title)}</h1>
          <div class="sub">${esc(sub)}</div>
        </div>
      </div>
      ${!hintDismissed ? `
        <div class="panel-block" style="display:flex;gap:12px;align-items:flex-start;background:#fbfcfe">
          <span class="hint-ic" style="color:#185fa5">${I.info}</span>
          <div style="flex:1;font-size:12px;line-height:1.75;color:#5b6776">
            <b style="color:#1d2733">资产目录</b>：<code style="background:#f1f4f8;border-radius:4px;padding:1px 6px">${esc(info.dataDir || 'data/')}</code><br>
            所有索引与版本 HTML 都保存在该目录，可直接用 rsync 备份或用编辑器打开。启动时通过 <code>--data</code> 参数或 <code>ASSET_HUB_DATA</code> 环境变量指定，默认是应用目录下的 <code>data</code>。
          </div>
          <button class="icon-btn" data-act="dismiss-hint" title="知道了">${I.close}</button>
        </div>` : ''}
      ${list.length ? `<div class="project-grid">${list.map(projectCard).join('')}</div>` : `
        <div class="empty-box">
          <h3>${archivedOnly ? '没有归档项目' : folder ? '该文件夹还没有项目' : starredOnly ? '还没有收藏的项目' : '还没有项目'}</h3>
          <p>${archivedOnly
            ? '在项目工作台的「项目设置」中归档项目。'
            : folderId === 'none'
              ? '在项目工作台的「项目设置」中为项目选择文件夹。'
              : folder
                ? '进入项目后，在「项目设置」中选择该文件夹即可归类。'
                : starredOnly
                  ? '进入项目后，在顶部「项目设置」里收藏，常用项目会出现在这里。'
                  : '新建项目后即可导入 HTML 页面并追加版本。'}</p>
          ${AH.canManage() && !folder && !archivedOnly && !starredOnly ? '<button class="btn primary" data-act="new-project">新建第一个项目</button>' : ''}
        </div>`}`;
  };

  // ------------------------------------------------------------ 页面卡片
  function pageCard(page) {
    const tags = AH.tagsOfPage(page).slice(0, 2);
    return `<article class="page-card" data-act="open-page" data-id="${page.id}">
      <div class="thumb">
        <span class="v-badge">v${page.currentRev}</span>
        <iframe sandbox="allow-scripts" loading="lazy" data-fit="1"
          data-vw="${page.viewportW || 1440}" data-vh="${page.viewportH || 900}"
          data-src="${AH.pageSrc(page)}"
          style="width:${page.viewportW || 1440}px;height:${page.viewportH || 900}px"></iframe>
        <div class="hover-actions">
          <button class="icon-btn" data-act="preview-page" data-id="${page.id}" title="新窗口预览">${I.external}</button>
          ${AH.canCreateShare() ? `<button class="icon-btn" data-act="share-page" data-id="${page.id}" title="只读分享">${I.share}</button>` : ''}
          ${AH.canWrite() ? `<button class="icon-btn" data-act="page-menu" data-id="${page.id}" title="页面操作">${I.more}</button>` : ''}
        </div>
      </div>
      <div class="body">
        <div class="title">${esc(page.title)}</div>
        <div class="meta">
          ${stateBadge(page)}
          <span>${AH.fmtRelative(page.updatedAt)}</span>
          ${page.externalDeps && page.externalDeps.length ? `<span class="ext-warn" title="外部依赖：${esc(page.externalDeps.join('、'))}">外链 ${page.externalDeps.length}</span>` : ''}
        </div>
        ${tags.length ? `<div class="tags">${tags.map(tagChip).join('')}</div>` : ''}
      </div>
    </article>`;
  }
  AH.pageCard = pageCard;

  // ------------------------------------------------------------ 项目视图
  function filteredPages() {
    const f = S.projectFilter || {};
    return pagesOf(f);
    function pagesOf() {
      let pages = AH.pagesOfProject(S.route.id);
      if (f.state) pages = pages.filter(p => p.state === f.state);
      if (f.tag) pages = pages.filter(p => (p.tags || []).includes(f.tag));
      return pages;
    }
  }

  AH.renderProject = function () {
    const project = AH.projectById(S.route.id);
    if (!project) return '<div class="empty-box"><h3>项目不存在</h3><p>请从所有项目中重新打开。</p></div>';
    if (S.projectFilterProject !== project.id) {
      S.projectFilter = { state: '', tag: '' };
      S.treeFilter = { q: '', state: '' };
      S.projectFilterProject = project.id;
    }
    const view = 'canvas';
    const pages = filteredPages();
    const groups = AH.groupsOfProject(project.id);
    const archived = project.status === 'archived';

    return `
      <div class="project-workspace">
        ${archived ? `<div class="panel-block" style="background:#fffaf0;border-color:#f5e6c9;font-size:12px;color:#7a5a1d;margin-bottom:12px">
          该项目已归档，仅可只读浏览。归档代替删除，页面与版本均完整保留。</div>` : ''}
        <div id="projectBody">${view === 'canvas' ? canvasHtml(project, groups, pages) : gridHtml(project, groups, pages)}</div>
      </div>`;
  };

  function gridHtml(project, groups, pages) {
    const sections = groups.map(g => {
      const gp = pages.filter(p => p.groupId === g.id);
      return `<section data-group="${g.id}">
        <div class="section-head">
          <h2>${esc(g.name)}${g.isDefault ? ' <span style="font-size:10px;font-weight:400;color:#aab3c0">默认</span>' : ''}</h2>
          <span class="cnt">${gp.length}</span>
          <span class="line"></span>
          ${AH.canWrite() && project.status !== 'archived' ? `
            <button class="btn-ghost" data-act="import-page" data-project="${project.id}" data-group="${g.id}">${I.plus}添加页面</button>` : ''}
          ${AH.canManage() && project.status !== 'archived' ? `
            <button class="icon-btn" data-act="group-menu" data-id="${g.id}" title="分组设置">${I.more}</button>` : ''}
        </div>
        ${gp.length ? `<div class="page-grid">${gp.map(pageCard).join('')}</div>` : `
          <div class="empty-box" style="padding:26px">
            <p style="margin-bottom:${AH.canWrite() && project.status !== 'archived' ? '12px' : '0'}">该分组暂无页面</p>
            ${AH.canWrite() && project.status !== 'archived' ? `<button class="btn" data-act="import-page" data-project="${project.id}" data-group="${g.id}">导入 HTML</button>` : ''}
          </div>`}
      </section>`;
    }).join('');
    return sections || '<div class="empty-box"><h3>还没有页面</h3><p>点击「新建页面」粘贴 HTML 或拖拽 .html 文件到此处。</p></div>';
  }

  // ------------------------------------------------------------ 画布
  function canvasHtml(project, groups, pages) {
    const baseScale = 0.32;
    const gapX = 64;
    const gapY = 96;
    const groupGap = 64;
    const maxRowWidth = 1560;
    let y = 72;
    let maxRight = 0;
    const frames = [];
    groups.forEach(g => {
      const gp = pages.filter(p => p.groupId === g.id);
      if (!gp.length) return;
      frames.push(`<div class="canvas-group-label" style="left:0;top:${y - 52}px">${esc(g.name)} · ${gp.length}</div>`);
      let x = 0;
      let rowH = 0;
      gp.forEach(p => {
        const w = Math.round((p.viewportW || 1440) * baseScale);
        const h = Math.round((p.viewportH || 900) * baseScale);
        if (x > 0 && x + w > maxRowWidth) { x = 0; y += rowH + gapY; rowH = 0; }
        frames.push(`<div class="canvas-frame" data-act="open-page" data-id="${p.id}"
            style="left:${x}px;top:${y}px;width:${w}px;height:${h}px">
            <span class="cf-label">${esc(p.title)}</span>
            <iframe sandbox="allow-scripts" loading="lazy" data-src="${AH.pageSrc(p)}"
              style="width:${p.viewportW || 1440}px;height:${p.viewportH || 900}px;transform:scale(${baseScale})"></iframe>
          </div>`);
        x += w + gapX;
        rowH = Math.max(rowH, h);
        maxRight = Math.max(maxRight, x);
      });
      y += Math.max(rowH, 240) + groupGap;
    });
    if (!pages.length) {
      return `<div class="canvas-wrap" id="canvasWrap">
        <div class="canvas-empty">
          <h3>${S.projectFilter?.state ? '没有符合条件的页面' : '暂无页面'}</h3>
          <p>${S.projectFilter?.state ? '调整左侧状态筛选，或清空筛选。' : '用顶部「导入 HTML」添加第一个页面。'}</p>
        </div>
      </div>`;
    }
    const innerWidth = Math.max(1000, maxRight + 60);
    return `
      <div class="canvas-wrap" id="canvasWrap">
        <div class="canvas-inner" id="canvasInner" style="width:${innerWidth}px;height:${y + 60}px">${frames.join('')}</div>
        <div class="canvas-hint">共 ${pages.length} 个页面 · 拖拽或滚轮平移 · Ctrl/⌘ + 滚轮缩放</div>
        <div class="canvas-controls">
          <button data-act="canvas-zoom" data-delta="-0.1" title="缩小">${I.zoomOut}</button>
          <span class="pct" id="canvasPct">100%</span>
          <button data-act="canvas-zoom" data-delta="0.1" title="放大">${I.zoomIn}</button>
          <button data-act="canvas-fit" title="适应窗口">${I.maximize}</button>
        </div>
      </div>`;
  }

  AH.initCanvas = function () {
    const wrap = document.getElementById('canvasWrap');
    const inner = document.getElementById('canvasInner');
    if (!wrap || !inner) return;
    const view = S.canvas || (S.canvas = { x: 24, y: 0, z: 0.9 });
    const apply = () => {
      inner.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;
      const pct = document.getElementById('canvasPct');
      if (pct) pct.textContent = Math.round(view.z * 100) + '%';
    };
    apply();

    const zoomAt = (px, py, nextZ) => {
      const z = Math.min(2.2, Math.max(0.1, nextZ));
      const wx = (px - view.x) / view.z;
      const wy = (py - view.y) / view.z;
      view.z = z;
      view.x = px - wx * z;
      view.y = py - wy * z;
      apply();
    };
    S.canvasZoomAt = zoomAt;

    let dragging = false;
    let sx = 0, sy = 0, ox = 0, oy = 0;
    const clearSelection = () => {
      const sel = window.getSelection && window.getSelection();
      if (sel && sel.rangeCount) sel.removeAllRanges();
    };
    // 禁止画布内触发文本选择与原生拖拽
    wrap.addEventListener('selectstart', e => e.preventDefault());
    wrap.addEventListener('dragstart', e => e.preventDefault());
    wrap.addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      if (e.target.closest('.canvas-frame') || e.target.closest('.canvas-controls')) return;
      e.preventDefault();
      clearSelection();
      dragging = true;
      wrap.classList.add('panning');
      document.body.classList.add('canvas-dragging');
      sx = e.clientX; sy = e.clientY; ox = view.x; oy = view.y;
    });
    const onMove = e => {
      if (!dragging) return;
      if (e.cancelable) e.preventDefault();
      view.x = ox + (e.clientX - sx);
      view.y = oy + (e.clientY - sy);
      apply();
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      wrap.classList.remove('panning');
      document.body.classList.remove('canvas-dragging');
      clearSelection();
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    if (S.canvasCleanup) S.canvasCleanup();
    S.canvasCleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      wrap.classList.remove('panning');
      document.body.classList.remove('canvas-dragging');
    };
    wrap.addEventListener('wheel', e => {
      e.preventDefault();
      const rect = wrap.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        zoomAt(e.clientX - rect.left, e.clientY - rect.top, view.z + (e.deltaY > 0 ? -0.08 : 0.08));
      } else {
        view.x -= e.deltaX;
        view.y -= e.deltaY;
        apply();
      }
    }, { passive: false });
  };

  // ------------------------------------------------------------ 搜索
  AH.renderSearch = function () {
    const q = S.route.query.q || '';
    setTimeout(() => loadSearch(q), 0);
    return `
      <div class="page-head">
        <div><h1>搜索</h1><div class="sub">标题、prompt 与 HTML 正文全文检索</div></div>
      </div>
      <div class="searchbox" style="width:100%;max-width:520px;margin-bottom:18px">
        ${I.search}<input id="searchInput" placeholder="输入关键词，例如：深西流向占比" value="${esc(q)}">
      </div>
      <div id="searchResults"><div class="loading-center"><span class="spinner"></span>正在检索…</div></div>`;
  };

  async function loadSearch(q, filters = {}) {
    const box = document.getElementById('searchResults');
    if (!box) return;
    if (!q) {
      box.innerHTML = '<div class="empty-box"><h3>输入关键词开始搜索</h3><p>支持中文正文、标题与生成 prompt。例如「深西」「询报价」「时效看板」。</p></div>';
      return;
    }
    const params = new URLSearchParams({ q, ...filters });
    try {
      const data = await AH.api('/api/search?' + params.toString());
      const items = data.items || [];
      box.innerHTML = `
        <div class="search-summary">找到 <b>${data.total}</b> 个结果 · 关键词「${esc(q)}」</div>
        ${items.map(it => {
          const tags = (it.tags || []).map(AH.tagById).filter(Boolean);
          return `<div class="result-item" data-act="open-page" data-id="${it.id}">
            <div class="rt"><b>${highlight(it.title, q)}</b>
              <span class="rp">${esc(it.projectName)} / ${esc(it.groupName)}</span>
              <span class="state ${it.state}">${esc(AH.stateLabel(it.state))}</span>
              <span class="rp" style="margin-left:auto">v${it.currentRev} · ${esc(AH.fmtDate(it.updatedAt))}</span>
            </div>
            <div class="snip">${highlight(it.snippet || '', q)}</div>
            ${tags.length ? `<div style="display:flex;gap:5px;margin-top:8px">${tags.map(tagChip).join('')}</div>` : ''}
          </div>`;
        }).join('') || '<div class="empty-box"><h3>没有匹配的页面</h3><p>换个关键词，或检查页面是否在回收站。</p></div>'}`;
    } catch (err) {
      box.innerHTML = `<div class="empty-box"><h3>搜索失败</h3><p>${esc(err.message)}</p></div>`;
    }
  }

  function highlight(text, q) {
    if (!text) return '';
    if (!q) return esc(text);
    const lower = String(text).toLowerCase();
    const needle = q.toLowerCase();
    let i = lower.indexOf(needle);
    if (i < 0) return esc(text);
    let out = '';
    let idx = 0;
    while (i >= 0) {
      out += esc(text.slice(idx, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>';
      idx = i + q.length;
      i = lower.indexOf(needle, idx);
    }
    return out + esc(text.slice(idx));
  }

  // ------------------------------------------------------------ 回收站
  AH.renderTrash = function () {
    setTimeout(loadTrash, 0);
    return `
      <div class="page-head">
        <div><h1>回收站</h1><div class="sub">删除的页面保留 30 天，可随时恢复；到期后可彻底清理</div></div>
        <div class="actions">
          ${S.state.caps.canEmptyTrash && AH.canManage() ? `<button class="btn danger" data-act="empty-trash">${I.trash}<span>清空回收站</span></button>` : ''}
        </div>
      </div>
      <div id="trashBody"><div class="loading-center"><span class="spinner"></span>正在读取回收站…</div></div>`;
  };

  async function loadTrash() {
    const box = document.getElementById('trashBody');
    if (!box) return;
    try {
      const data = await AH.api('/api/trash');
      if (!data.items.length) {
        box.innerHTML = '<div class="empty-box"><h3>回收站是空的</h3><p>删除页面后会先进入这里，30 天内都能恢复。</p></div>';
        return;
      }
      box.innerHTML = `
        <table class="table">
          <thead><tr><th>页面</th><th>所属项目 / 分组</th><th>版本</th><th>大小</th><th>删除时间</th><th>剩余</th><th></th></tr></thead>
          <tbody>${data.items.map(it => `
            <tr>
              <td><div class="ttl">${esc(it.title)}</div><div class="muted">${esc(AH.stateLabel(it.state))}</div></td>
              <td>${esc(it.projectName)}<div class="muted">${esc(it.groupName)}</div></td>
              <td>v${it.currentRev}</td>
              <td>${AH.fmtBytes(it.bytes)}</td>
              <td>${esc(AH.fmtDate(it.trashedAt, true))}</td>
              <td><span class="badge ${it.daysLeft <= 5 ? 'red' : 'amber'}">${it.daysLeft} 天</span></td>
              <td><div class="row-actions">
                ${AH.canWrite() ? `<button class="btn sm" data-act="restore-page" data-id="${it.id}">恢复</button>` : ''}
                ${S.state.caps.canPurge && AH.canManage() ? `<button class="btn sm danger" data-act="purge-page" data-id="${it.id}" data-title="${esc(it.title)}">彻底删除</button>` : ''}
              </div></td>
            </tr>`).join('')}
          </tbody>
        </table>
        <div style="font-size:11.5px;color:#8a94a3;margin-top:12px">共 ${data.total} 个页面 · 保留 ${data.retentionDays} 天 · 彻底删除会连同版本文件一起移除，不可恢复</div>`;
    } catch (err) {
      box.innerHTML = `<div class="empty-box"><h3>读取失败</h3><p>${esc(err.message)}</p></div>`;
    }
  }

  // ------------------------------------------------------------ afterRender
  AH.afterRender = function (root) {
    // 卡片 / 画布帧直连点击，确保缩略图、iframe 覆盖时也能稳定打开
    root.querySelectorAll('[data-act="open-page"], [data-act="open-project"]').forEach(card => {
      card.onclick = ev => {
        if (ev.target.closest('button')) return;
        ev.preventDefault();
        ev.stopPropagation();
        if (card.dataset.act === 'open-page') {
          const inWorkspace = document.body.classList.contains('project-mode');
          if (inWorkspace && AH.openDockedPage) return AH.openDockedPage(card.dataset.id);
          AH.go('#/page/' + card.dataset.id);
          return;
        }
        // 项目工作台独立成页：从项目列表进入时新开标签页；被浏览器拦截时回退为当前页跳转
        const projectUrl = location.pathname + '#/project/' + card.dataset.id;
        const win = window.open(projectUrl, '_blank');
        if (!win) location.href = projectUrl;
      };
    });
    if (S.route.name === 'project') {
      const qInput = document.getElementById('projectFilter');
      if (qInput) {
        let timer = null;
        qInput.oninput = () => {
          clearTimeout(timer);
          timer = setTimeout(() => {
            S.projectFilter.q = qInput.value.trim();
            S.projectFilterFocus = true;
            const pos = qInput.selectionStart;
            AH.renderContent();
            const next = document.getElementById('projectFilter');
            if (next) { next.focus(); next.setSelectionRange(pos, pos); }
          }, 220);
        };
      }
      const bindSel = (id, key) => {
        const el = document.getElementById(id);
        if (el) el.onchange = () => { S.projectFilter[key] = el.value; AH.renderContent(); };
      };
      bindSel('filterKind', 'kind');
      bindSel('filterState', 'state');
      bindSel('filterTag', 'tag');

      // 项目工作台固定使用画布视图；页面刷新后按实际 DOM 初始化画布
      if (S.canvasProject !== S.route.id) {
        S.canvas = null;
        S.canvasProject = S.route.id;
      }
      if (document.getElementById('canvasWrap')) AH.initCanvas();

      // 视图与画布按钮直连，避免极端情况下委托失效
      root.querySelectorAll('[data-act="set-view"], [data-act="canvas-zoom"], [data-act="canvas-fit"]').forEach(btn => {
        btn.onclick = ev => {
          ev.stopPropagation();
          const fn = handlers[btn.dataset.act];
          if (fn) fn(btn, ev);
        };
      });

      // 拖拽 HTML 入库
      if (AH.canWrite() && !root.dataset.dropBound) {
        root.dataset.dropBound = '1';
        const body = root;
        let depth = 0;
        body.addEventListener('dragenter', e => {
          if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
          e.preventDefault();
          depth++;
          body.classList.add('drop-active');
        });
        body.addEventListener('dragover', e => e.preventDefault());
        body.addEventListener('dragleave', () => {
          depth = Math.max(0, depth - 1);
          if (!depth) body.classList.remove('drop-active');
        });
        body.addEventListener('drop', async e => {
          e.preventDefault();
          depth = 0;
          body.classList.remove('drop-active');
          const file = [...(e.dataTransfer?.files || [])].find(f => /\.html?$/i.test(f.name));
          if (!file) return AH.toast('只支持 .html / .htm 文件', 'err');
          const html = await file.text();
          const hit = e.target.closest('[data-group]');
          AH.openImportModal({
            projectId: S.route.name === 'project' ? S.route.id : (S.state.pages.find(p => p.id === S.route.id)?.projectId || S.projectFilterProject || ''),
            groupId: hit ? hit.dataset.group : '',
            title: file.name.replace(/\.html?$/i, ''),
            html
          });
        });
      }
    }
    if (S.route.name === 'search') {
      const input = document.getElementById('searchInput');
      if (input) {
        input.onkeydown = e => {
          if (e.key === 'Enter') {
            AH.go(`#/search?q=${encodeURIComponent(input.value.trim())}`);
            setTimeout(() => document.getElementById('searchInput')?.focus(), 30);
          }
        };
      }
    }
    if (AH.afterAdminRender) AH.afterAdminRender(root);
  };

  // ------------------------------------------------------------ 内容区事件委托
  const handlers = {
    'open-project': el => window.open(location.pathname + '#/project/' + el.dataset.id, '_blank'),
    'open-page': el => AH.go('#/page/' + el.dataset.id),
    'preview-page': el => window.open(AH.pageSrc(AH.pageById(el.dataset.id) || { id: el.dataset.id, currentRev: 1 }), '_blank'),
    'share-page': el => AH.openShareModal({ scope: 'page', targetId: el.dataset.id }),
    'share-project': el => AH.openShareModal({ scope: 'project', targetId: el.dataset.id }),
    'import-page': el => AH.openImportModal({
      projectId: el.dataset.project || S.route.id,
      groupId: el.dataset.group || ''
    }),
    'new-project': () => AH.openNewProjectModal(),
    'new-group': el => AH.openNewGroupModal(el.dataset.id),
    'project-menu': el => AH.openProjectModal(el.dataset.id),
    'page-menu': el => AH.openPageMenu(el.dataset.id),
    'group-menu': el => AH.openGroupMenu(el.dataset.id),
    'dismiss-hint': () => { localStorage.setItem('ah.assetsHint', '1'); AH.renderContent(); },
    'set-view': el => {
      if (S.drawer?.dock) AH.closeDrawer();
      localStorage.setItem('ah.view', el.dataset.view);
      S.canvas = null;
      AH.renderContent();
    },
    'canvas-fit': () => {
      const wrap = document.getElementById('canvasWrap');
      const inner = document.getElementById('canvasInner');
      if (!wrap || !inner || !S.canvas) return;
      const z = Math.min((wrap.clientWidth - 80) / inner.offsetWidth, (wrap.clientHeight - 80) / inner.offsetHeight);
      S.canvas.z = Math.max(0.1, Math.min(1.2, z));
      S.canvas.x = 36;
      S.canvas.y = 24;
      inner.style.transform = `translate(${S.canvas.x}px, ${S.canvas.y}px) scale(${S.canvas.z})`;
      const pct = document.getElementById('canvasPct');
      if (pct) pct.textContent = Math.round(S.canvas.z * 100) + '%';
    },
    'canvas-zoom': el => {
      const wrap = document.getElementById('canvasWrap');
      if (!S.canvas || !wrap) return;
      const z = Math.min(2.2, Math.max(0.1, S.canvas.z + Number(el.dataset.delta)));
      if (S.canvasZoomAt) S.canvasZoomAt(wrap.clientWidth / 2, wrap.clientHeight / 2, z);
      else S.canvas.z = z;
    },
    'restore-page': async el => {
      try {
        await AH.api(`/api/pages/${el.dataset.id}/restore`, { method: 'POST' });
        AH.toast('页面已从回收站恢复', 'ok');
        loadTrash();
      } catch (err) { AH.toast(err.message, 'err'); }
    },
    'purge-page': async el => {
      const ok = await AH.confirm({
        title: '彻底删除页面',
        message: `将连同所有版本文件永久删除「${esc(el.dataset.title)}」，不可恢复。`,
        okText: '彻底删除',
        danger: true
      });
      if (!ok) return;
      try {
        await AH.api(`/api/pages/${el.dataset.id}/purge`, { method: 'DELETE' });
        AH.toast('已彻底删除');
        AH.renderShell();
        loadTrash();
      } catch (err) { AH.toast(err.message, 'err'); }
    },
    'empty-trash': async () => {
      const ok = await AH.confirm({
        title: '清空回收站',
        message: '将永久删除回收站中的全部页面及其版本文件，不可恢复。仅所有者可执行。',
        okText: '清空',
        danger: true
      });
      if (!ok) return;
      try {
        const res = await AH.api('/api/trash/empty', { method: 'POST' });
        AH.toast(`已清空 ${res.purged} 个页面`, 'ok');
        AH.renderShell();
        loadTrash();
      } catch (err) { AH.toast(err.message, 'err'); }
    },
    'unarchive': async el => {
      try {
        await AH.api(`/api/projects/${el.dataset.id}/unarchive`, { method: 'POST' });
        AH.toast('项目已取消归档', 'ok');
        AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
    }
  };

  // 事件委托挂在稳定的 #content 上；渲染只替换其 innerHTML，不替换容器本身
  const contentRoot = document.getElementById('content');
  contentRoot.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const fn = handlers[el.dataset.act];
    if (fn) {
      e.preventDefault();
      fn(el, e);
    }
  });

  contentRoot.addEventListener('click', e => {
    const goEl = e.target.closest('[data-go]');
    if (!goEl) return;
    e.preventDefault();
    AH.go(goEl.dataset.go);
  });
})();
