/* 团队 HTML 资源管理器 · 页面抽屉 / 弹窗 / 开发检查 */
(function () {
  'use strict';
  const AH = window.AH;
  const S = AH.S;
  const esc = AH.esc;
  const I = AH.ICONS;

  const STATES = { draft: '草稿', ready: '就绪', delivered: '已交付', deprecated: '废弃' };
  const FLOW_HINT = {
    draft: '草稿可转为「就绪」',
    ready: '就绪可转回「草稿」，或标记为「已交付」「废弃」',
    delivered: '已交付仅可标记为「废弃」',
    deprecated: '废弃可通过转回「草稿」重新启用'
  };

  // ------------------------------------------------------------ 抽屉
  function removeDrawerDom() {
    document.querySelectorAll('.drawer, .backdrop').forEach(n => n.remove());
    S.drawer = null;
    document.body.classList.remove('dock-open');
    if (S.state && document.body.classList.contains('project-mode') && AH.renderShell) AH.renderShell();
  }
  AH.closeDrawer = removeDrawerDom;

  // 详情栏重新渲染后手柄会被 innerHTML 清掉，这里统一补回
  function attachDockResizer(drawer) {
    if (!drawer || !drawer.classList.contains('dock') || !AH.initSplitter) return;
    let rz = drawer.querySelector('.dock-resizer');
    if (!rz) {
      rz = document.createElement('div');
      rz.className = 'dock-resizer';
      drawer.append(rz);
    }
    AH.initSplitter(rz, {
      panel: drawer, side: 'left', min: 340, max: 620,
      key: 'dock', varName: '--dock-w'
    });
  }

  function drawerHtml(page, detail, tab) {
    const tags = AH.tagsOfPage(page);
    const project = AH.projectById(page.projectId);
    const group = AH.groupById(page.groupId);
    const dv = detail || { revs: [] };
    const revs = [...(dv.revs || [])].sort((a, b) => b.n - a.n);
    return `
      <div class="drawer-head">
        <div class="top">
          <h2>${esc(page.title)}</h2>
          <button class="icon-btn" data-dact="close" title="关闭">${I.close}</button>
        </div>
        <div class="sub">
          <span>${esc(project?.name || '')} / ${esc(group?.name || '')}</span>
          <span class="rev-chip">v${page.currentRev}</span>
          <span class="state ${page.state}">${esc(AH.stateLabel(page.state))}</span>
          <span>${AH.fmtBytes(page.bytes)}</span>
        </div>
        <div class="actions">
          <button class="btn sm" data-dact="preview">${I.external}<span>打开预览</span></button>
          ${AH.canCreateShare() ? `<button class="btn sm" data-dact="share">${I.share}<span>分享</span></button>` : ''}
          ${S.share ? '' : `<button class="btn sm" data-dact="download">${I.download}<span>下载</span></button>`}
          ${AH.canWrite() ? `<button class="btn sm danger" data-dact="delete">${I.trash}<span>删除</span></button>` : ''}
        </div>
      </div>
      <div class="drawer-preview">
        <iframe sandbox="allow-scripts" src="${AH.pageSrc(page)}"
          style="width:${page.viewportW || 1440}px;height:${page.viewportH || 900}px;transform:scale(${(360 / (page.viewportW || 1440)).toFixed(4)})"></iframe>
        <a class="open-link" href="${S.share ? '/s/' + S.share.token : '/view/' + page.id}" target="_blank">${I.external}全屏</a>
      </div>
      <div class="drawer-tabs">
        <button class="${tab === 'versions' ? 'on' : ''}" data-dact="tab" data-tab="versions">版本 ${revs.length}</button>
        <button class="${tab === 'info' ? 'on' : ''}" data-dact="tab" data-tab="info">信息</button>
        ${AH.canInspect() ? `<button class="${tab === 'dev' ? 'on' : ''}" data-dact="tab" data-tab="dev">开发</button>` : ''}
      </div>
      <div class="drawer-body">
        ${tab === 'versions' ? versionsHtml(page, revs) : ''}
        ${tab === 'info' ? infoHtml(page, tags) : ''}
        ${tab === 'dev' ? '<div id="devInsights"><div class="loading-center"><span class="spinner"></span>读取样式统计…</div></div>' : ''}
      </div>`;
  }

  function versionsHtml(page, revs) {
    if (!revs.length) return '<div class="empty-box"><h3>还没有版本</h3></div>';
    return `<div class="rev-list">${revs.map(r => `
      <div class="rev-item ${r.n === page.currentRev ? 'current' : ''}">
        <div class="rt">
          <span class="rv">v${r.n}</span>
          <span class="note">${esc(r.note || '')}</span>
          ${r.n === page.currentRev ? '<span class="rev-badge">当前</span>' : ''}
          ${r.restoredFrom ? `<span class="rev-badge restore">来自 v${r.restoredFrom}</span>` : ''}
        </div>
        <div class="rmeta">
          <span>${esc(AH.fmtDate(r.createdAt, true))}</span>
          <span>${AH.fmtBytes(r.bytes)}</span>
          <span style="font-family:ui-monospace,monospace">${esc((r.hash || '').slice(0, 8))}</span>
        </div>
        <div class="racts">
          <button class="btn sm" data-dact="view-rev" data-rev="${r.n}">查看</button>
          ${S.share ? '' : `<button class="btn sm" data-dact="download-rev" data-rev="${r.n}">下载</button>`}
          ${AH.canWrite() ? `<button class="btn sm" data-dact="restore-rev" data-rev="${r.n}">回滚到此版本</button>` : ''}
        </div>
      </div>`).join('')}</div>
      <div style="font-size:11px;color:#8a94a3;line-height:1.8;margin-top:10px">
        版本不可变；回滚不会删除历史，而是把旧内容存为新版本。版本号在页面内唯一，不跳号。
      </div>`;
  }

  function infoHtml(page, tags) {
    const group = AH.groupById(page.groupId);
    const groups = AH.groupsOfProject(page.projectId);
    const writable = AH.canWrite();
    const allowedStates = (AH.stateFlow && AH.stateFlow[page.state]) || [page.state];
    const tagPicker = S.state.tags.map(t => {
      const on = (page.tags || []).includes(t.id);
      return `<button class="tag-opt ${on ? 'on' : ''}" data-tag="${t.id}" data-tag-type="${t.type}" ${writable ? '' : 'disabled'}>
        <span class="d" style="background:${esc(t.color)}"></span>${esc(t.name)}</button>`;
    }).join('');
    return `
      <div class="panel-block">
        <h4>${I.file}页面信息</h4>
        <div class="field"><label>标题</label>
          <input id="infoTitle" value="${esc(page.title)}" ${writable ? '' : 'disabled'}></div>
        <div class="form-row">
          <div class="field"><label>状态</label>
            <select id="infoState" ${writable ? '' : 'disabled'}>
              ${Object.entries(STATES).map(([v, l]) => `<option value="${v}" ${page.state === v ? 'selected' : ''} ${allowedStates.includes(v) ? '' : 'disabled'}>${l}</option>`).join('')}
            </select>
            <div class="help">${esc(FLOW_HINT[page.state] || '')}</div>
          </div>
          <div class="field"><label>分组</label>
            <select id="infoGroup" ${writable ? '' : 'disabled'}>
              ${groups.map(g => `<option value="${g.id}" ${page.groupId === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}
            </select></div>
        </div>
        <div class="field"><label>标签</label>
          <div class="tag-picker" id="infoTags">${tagPicker || '<span style="font-size:11px;color:#aab3c0">暂无标签，可在标签管理中创建</span>'}</div>
          <div class="help">状态标签每页最多 1 个，选择新的会自动替换。</div>
        </div>
        <div class="field"><label>生成 Prompt</label>
          <textarea id="infoPrompt" ${writable ? '' : 'disabled'} placeholder="记录生成来源，便于以后复用">${esc(page.prompt || '')}</textarea></div>
        <div class="form-row">
          <div class="field"><label>模型</label><input id="infoModel" value="${esc(page.model || '')}" ${writable ? '' : 'disabled'}></div>
          <div class="field"><label>登记视口</label><input value="${page.viewportW} × ${page.viewportH}" disabled></div>
        </div>
        ${writable ? '<button class="btn primary" data-dact="save-info" style="width:100%">保存信息</button>' : '<div style="font-size:11.5px;color:#8a94a3">当前角色为只读，无法修改页面信息。</div>'}
      </div>
      <div class="panel-block">
        <h4>${I.info}技术信息</h4>
        <div class="kv-line"><span>当前版本</span><span>v${page.currentRev}</span></div>
        <div class="kv-line"><span>自包含</span><span>${page.selfContained ? '是（无外部依赖）' : '否'}</span></div>
        <div class="kv-line"><span>外部依赖</span><span>${page.externalDeps?.length ? esc(page.externalDeps.join('、')) : '无'}</span></div>
        <div class="kv-line"><span>文件大小</span><span>${AH.fmtBytes(page.bytes)}</span></div>
        <div class="kv-line"><span>创建</span><span>${esc(AH.fmtDate(page.createdAt, true))}</span></div>
        <div class="kv-line"><span>更新</span><span>${esc(AH.fmtDate(page.updatedAt, true))}</span></div>
      </div>`;
  }

  async function openDrawer(pageId, tab = 'versions', dock = false) {
    const same = S.drawer && S.drawer.pageId === pageId && Boolean(S.drawer.dock) === dock;
    if (!same) {
      removeDrawerDom();
      if (dock) document.body.classList.add('dock-open');
      const drawer = document.createElement('aside');
      drawer.className = 'drawer' + (dock ? ' dock' : '');
      drawer.id = 'pageDrawer';
      drawer.innerHTML = '<div class="drawer-body"><div class="loading-center"><span class="spinner"></span>载入页面…</div></div>';
      if (!dock) {
        const backdrop = document.createElement('div');
        backdrop.className = 'backdrop';
        backdrop.onclick = () => closeAndReturn();
        document.body.append(backdrop);
      }
      document.body.append(drawer);
      S.drawer = { pageId, tab, projectId: null, detail: null, dock, dom: drawer };
      drawer.addEventListener('click', e => onDrawerClick(e, drawer));
      if (dock && AH.renderShell) AH.renderShell();
    }
    S.drawer.tab = tab;
    const drawer = S.drawer.dom;
    try {
      const detail = await AH.api(AH.pageDetailApi(pageId));
      if (!S.drawer || S.drawer.pageId !== pageId) return;
      S.drawer.detail = detail;
      S.drawer.projectId = detail.page.projectId;
      drawer.innerHTML = drawerHtml(detail.page, detail, tab);
      bindDrawerActions(drawer);
      if (tab === 'dev') loadInsights(pageId);
      if (tab === 'info') bindTagPicker(drawer);
      attachDockResizer(drawer);
    } catch (err) {
      drawer.innerHTML = `<div class="drawer-head"><div class="top"><h2>加载失败</h2>
        <button class="icon-btn" data-dact="close">${I.close}</button></div></div>
        <div class="drawer-body"><div class="empty-box"><h3>${esc(err.message)}</h3></div></div>`;
      bindDrawerActions(drawer);
      attachDockResizer(drawer);
    }
  }

  AH.openPageDrawer = function (pageId, tab = 'versions') {
    return openDrawer(pageId, tab, false);
  };
  // 画布右侧固定详情栏：不遮挡画布，打开时内容区自动收窄
  AH.openDockedPage = function (pageId, tab = 'versions') {
    return openDrawer(pageId, tab, true);
  };
  // 页面编辑器：把详情面板嵌入编辑器右栏，而不是浮层
  AH.mountInlineDrawer = async function (container, pageId, tab = 'versions') {
    if (!container) return null;
    S.drawer = { pageId, tab, projectId: null, detail: null, dock: true, inline: true, dom: container };
    container.classList.add('drawer-inline');
    container.innerHTML = '<div class="loading-center"><span class="spinner"></span>载入页面…</div>';
    try {
      const detail = await AH.api(AH.pageDetailApi(pageId));
      if (!S.drawer || S.drawer.dom !== container || S.drawer.pageId !== pageId) return null;
      S.drawer.detail = detail;
      S.drawer.projectId = detail.page.projectId;
      container.innerHTML = drawerHtml(detail.page, detail, S.drawer.tab);
      bindDrawerActions(container);
      if (S.drawer.tab === 'dev') loadInsights(pageId);
      if (S.drawer.tab === 'info') bindTagPicker(container);
      if (AH.onInlineLoaded) AH.onInlineLoaded(detail);
      return detail;
    } catch (err) {
      container.innerHTML = `<div class="drawer-head"><div class="top"><h2>加载失败</h2></div></div>
        <div class="drawer-body"><div class="empty-box"><h3>${esc(err.message)}</h3></div></div>`;
      return null;
    }
  };
  AH.switchInlineTab = function (tab) {
    if (S.drawer && S.drawer.inline) rerenderDrawer(tab);
  };

  function bindDrawerActions(drawer) {
    drawer.querySelectorAll('[data-dact]').forEach(el => {
      el.onclick = ev => {
        ev.preventDefault();
        ev.stopPropagation();
        onDrawerClick(ev, drawer);
      };
    });
  }

  function closeAndReturn() {
    const projectId = S.drawer?.projectId;
    const dock = S.drawer?.dock;
    removeDrawerDom();
    if (!dock && location.hash.startsWith('#/page/') && projectId) AH.go('#/project/' + projectId);
  }

  function rerenderDrawer(tab) {
    if (!S.drawer || !S.drawer.detail) return;
    S.drawer.tab = tab || S.drawer.tab;
    const d = S.drawer.detail;
    S.drawer.dom.innerHTML = drawerHtml(d.page, d, S.drawer.tab);
    bindDrawerActions(S.drawer.dom);
    if (S.drawer.tab === 'dev') loadInsights(d.page.id);
    if (S.drawer.tab === 'info') bindTagPicker(S.drawer.dom);
    if (S.drawer.inline && AH.onInlineLoaded) AH.onInlineLoaded(d);
    if (S.drawer.dock) attachDockResizer(S.drawer.dom);
  }
  AH.refreshDrawer = async function () {
    if (!S.drawer) return;
    const tab = S.drawer.tab;
    if (S.drawer.inline) {
      await AH.mountInlineDrawer(S.drawer.dom, S.drawer.pageId, tab);
      return;
    }
    const dock = Boolean(S.drawer.dock);
    await openDrawer(S.drawer.pageId, tab, dock);
  };

  async function onDrawerClick(e, drawer) {
    const el = e.target.closest('[data-dact]');
    if (!el) return;
    e.preventDefault();
    const d = S.drawer?.detail;
    if (!d) return;
    const page = d.page;
    const act = el.dataset.dact;

    if (act === 'close') return closeAndReturn();
    if (act === 'tab') return rerenderDrawer(el.dataset.tab);
    if (act === 'preview') return window.open(AH.pageSrc(page), '_blank');
    if (act === 'download') return window.open(`/raw/${page.id}?rev=${page.currentRev}`, '_blank');
    if (act === 'share') return AH.openShareModal({ scope: 'page', targetId: page.id });
    if (act === 'open-dev') return AH.openDevOverlay(page.id);
    if (act === 'view-rev') return window.open(AH.pageSrc(page, el.dataset.rev), '_blank');
    if (act === 'download-rev') return window.open(`/raw/${page.id}?rev=${el.dataset.rev}`, '_blank');

    if (act === 'delete') {
      const ok = await AH.confirm({
        title: '移入回收站',
        message: `「${esc(page.title)}」将移入回收站，30 天内可恢复。`,
        okText: '移入回收站',
        danger: true
      });
      if (!ok) return;
      try {
        await AH.api(`/api/pages/${page.id}`, { method: 'DELETE' });
        AH.toast('已移入回收站');
        const inline = Boolean(S.drawer?.inline);
        closeAndReturn();
        if (inline) return AH.go('#/project/' + page.projectId);
        AH.renderShell();
        AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
      return;
    }

    if (act === 'restore-rev') {
      const n = Number(el.dataset.rev);
      const ok = await AH.confirm({
        title: `回滚到 v${n}`,
        message: `将把 v${n} 的内容存为新版本 v${page.currentRev + 1}，历史版本全部保留。`,
        okText: '回滚'
      });
      if (!ok) return;
      try {
        const res = await AH.api(`/api/pages/${page.id}/revisions/${n}/restore`, { method: 'POST' });
        AH.toast(`已回滚，生成 v${res.revision.n}`, 'ok');
        await AH.refreshDrawer();
        AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
      return;
    }

    if (act === 'save-info') {
      const title = drawer.querySelector('#infoTitle')?.value.trim();
      const state = drawer.querySelector('#infoState')?.value;
      const groupId = drawer.querySelector('#infoGroup')?.value;
      const prompt = drawer.querySelector('#infoPrompt')?.value;
      const model = drawer.querySelector('#infoModel')?.value;
      const tags = [...drawer.querySelectorAll('#infoTags .tag-opt.on')].map(b => b.dataset.tag);
      try {
        await AH.api(`/api/pages/${page.id}`, { method: 'PATCH', body: { title, state, groupId, prompt, model, tags } });
        AH.toast('页面信息已保存', 'ok');
        await AH.refreshDrawer();
        AH.renderShell();
        AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
    }
  }

  function bindTagPicker(drawer) {
    const root = drawer.querySelector('#infoTags');
    if (!root) return;
    root.querySelectorAll('.tag-opt').forEach(btn => {
      btn.onclick = () => {
        if (btn.disabled) return;
        const isStatus = btn.dataset.tagType === 'status';
        const willOn = !btn.classList.contains('on');
        if (willOn && isStatus) {
          root.querySelectorAll('.tag-opt.on').forEach(other => {
            if (other.dataset.tagType === 'status') other.classList.remove('on');
          });
        }
        btn.classList.toggle('on', willOn);
      };
    });
  }

  // 开发视角：insights
  function tokensHtml(tokens) {
    if (!tokens) return '';
    const colors = (tokens.colors || []).map(c =>
      `<span class="token-swatch" title="${esc(c)}"><i style="background:${esc(c)}"></i>${esc(c)}</span>`).join('');
    const fonts = (tokens.fonts || []).map(f => `<div class="kv-line"><span>字体</span><span>${esc(f)}</span></div>`).join('');
    const vars = (tokens.cssVars || []).map(v => `<span class="badge" style="font-family:ui-monospace,monospace">${esc(v)}</span>`).join(' ');
    if (!colors && !fonts && !vars) return '';
    return `<div class="panel-block">
      <h4>样式令牌</h4>
      ${colors ? `<div class="token-grid">${colors}</div>` : ''}
      ${fonts}
      ${vars ? `<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:8px">${vars}</div>` : ''}
    </div>`;
  }

  async function loadInsights(pageId) {
    const box = document.getElementById('devInsights');
    if (!box) return;
    try {
      const data = await AH.api(`/api/pages/${pageId}/insights`);
      const st = data.stats;
      box.innerHTML = `
        <div class="panel-block">
          <h4>${I.code}开发模式</h4>
          <div style="font-size:11.5px;color:#5b6776;line-height:1.8">
            开发角色可查看页面结构与样式属性，并获得 skill 检查建议。点击下方按钮进入全屏检查，悬停高亮、点击元素读取计算样式。
          </div>
          <button class="btn primary" data-dact="open-dev" style="width:100%;margin-top:10px">${I.code}<span>打开样式检查</span></button>
        </div>
        <div class="panel-block">
          <h4>结构统计</h4>
          <div class="kv-line"><span>文件大小</span><span>${AH.fmtBytes(st.bytes)}</span></div>
          <div class="kv-line"><span>视口</span><span>${st.viewportW} × ${st.viewportH}</span></div>
          <div class="kv-line"><span>&lt;style&gt; 块</span><span>${st.styleBlocks}</span></div>
          <div class="kv-line"><span>内联 style</span><span>${st.inlineStyleAttrs} 处</span></div>
          <div class="kv-line"><span>脚本</span><span>${st.scriptBlocks} 段</span></div>
          <div class="kv-line"><span>图片 / 表格</span><span>${st.images} / ${st.tables}</span></div>
          <div class="kv-line"><span>CSS 变量</span><span>${st.cssVars}</span></div>
          <div class="kv-line"><span>颜色值</span><span>${st.hexColors} 种</span></div>
        </div>
        ${tokensHtml(data.tokens)}
        <div class="panel-block">
          <h4>Skill 提示与建议</h4>
          ${data.hints.map(h => `<div class="hint ${h.level}"><span class="hd"></span><span>${esc(h.text)}</span></div>`).join('')}
        </div>`;
    } catch (err) {
      box.innerHTML = `<div class="empty-box"><h3>无法读取</h3><p>${esc(err.message)}</p></div>`;
    }
  }

  // ------------------------------------------------------------ 开发检查全屏
  AH.openDevOverlay = async function (pageId) {
    const detail = S.drawer?.detail;
    const page = detail?.page;
    const title = page?.title || '样式检查';
    const rev = page?.currentRev || '';
    const wrap = document.createElement('div');
    wrap.className = 'dev-overlay';
    wrap.id = 'devOverlay';
    wrap.innerHTML = `
      <div class="dev-bar">
        <b>${esc(title)}</b>
        <span class="pill">v${rev}</span>
        <span class="pill">开发模式 · 样式检查</span>
        <div class="sp"></div>
        <span style="font-size:11px;color:#9fb6ce">悬停高亮 · 点击元素查看计算样式</span>
        <button id="devClose">关闭</button>
      </div>
      <div class="dev-layout">
        <div class="dev-stage"><iframe id="devFrame" sandbox="allow-scripts" src="/view/${pageId}?rev=${rev}&inspect=1"></iframe></div>
        <aside class="dev-side">
          <h4>元素样式</h4>
          <div id="devSelected" style="font-size:11.5px;color:#8a94a3;line-height:1.8">
            点击预览中的任意元素，这里会显示标签、尺寸与计算样式。
          </div>
          <div id="devTokens"></div>
          <div class="section-head" style="margin:18px 0 9px"><h2>Skill 提示</h2><span class="line"></span></div>
          <div id="devHints"><div class="loading-center" style="padding:16px"><span class="spinner"></span></div></div>
        </aside>
      </div>`;
    document.body.appendChild(wrap);
    S.devOverlay = wrap;
    wrap.querySelector('#devClose').onclick = () => AH.closeDevOverlay();
    try {
      const data = await AH.api(`/api/pages/${pageId}/insights`);
      const box = wrap.querySelector('#devHints');
      if (box) {
        box.innerHTML = data.hints.map(h => `<div class="hint ${h.level}"><span class="hd"></span><span>${esc(h.text)}</span></div>`).join('');
      }
      const tk = wrap.querySelector('#devTokens');
      if (tk) tk.innerHTML = tokensHtml(data.tokens);
    } catch (err) {
      const box = wrap.querySelector('#devHints');
      if (box) box.innerHTML = `<div class="hint warn"><span class="hd"></span><span>${esc(err.message)}</span></div>`;
    }
  };

  AH.closeDevOverlay = function () {
    document.getElementById('devOverlay')?.remove();
    S.devOverlay = null;
  };

  const STYLE_KEYS = ['display', 'position', 'width', 'height', 'padding', 'margin', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'color', 'backgroundColor', 'border', 'borderRadius', 'boxShadow'];
  window.addEventListener('message', e => {
    if (!S.devOverlay) return;
    const frame = document.getElementById('devFrame');
    if (!frame || e.source !== frame.contentWindow) return;
    const data = e.data;
    if (!data || data.source !== 'asset-hub-inspect') return;
    if (data.type !== 'element') return;
    const box = document.getElementById('devSelected');
    if (!box) return;
    const info = data.info;
    const rows = STYLE_KEYS.filter(k => info.styles[k]).map(k =>
      `<tr><td>${k}</td><td>${esc(info.styles[k])}</td></tr>`).join('');
    box.innerHTML = `
      <div style="background:#fafbfd;border:1px solid #e8edf4;border-radius:8px;padding:10px 11px;margin-bottom:12px">
        <div style="font-size:12px;color:#185fa5;font-family:ui-monospace,monospace">&lt;${esc(info.tag)}${info.id ? ' id="' + esc(info.id) + '"' : ''}&gt;</div>
        ${info.cls ? `<div style="font-size:10.5px;color:#5b6776;margin-top:3px;word-break:break-all">.${esc(info.cls.split(/\s+/).join('.'))}</div>` : ''}
        <div style="font-size:10.5px;color:#8a94a3;margin-top:5px">${info.rect.w} × ${info.rect.h} · x ${info.rect.x} · y ${info.rect.y}</div>
        ${info.text ? `<div style="font-size:11px;color:#6b7787;margin-top:6px;line-height:1.6">${esc(info.text)}</div>` : ''}
      </div>
      <table class="style-table"><tbody>${rows}</tbody></table>`;
  });

  // ------------------------------------------------------------ 导入 / 入库
  function guessTitle(html) {
    const t = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (t) return t[1].trim().slice(0, 80);
    const h = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    if (h) return h[1].replace(/<[^>]+>/g, '').trim().slice(0, 80);
    return '';
  }

  AH.openImportModal = function ({ projectId, groupId, html = '', title = '' } = {}) {
    if (!AH.canWrite()) return AH.toast('当前角色不能导入页面', 'err');
    const projects = S.state.projects.filter(p => p.status !== 'archived');
    const currentProject = projects.find(p => p.id === projectId) || projects[0];
    if (!currentProject) return AH.toast('请先创建项目', 'err');
    const groups = AH.groupsOfProject(currentProject.id);
    const currentGroup = groups.find(g => g.id === groupId) || groups.find(g => g.isDefault) || groups[0];
    const tagPicker = S.state.tags.map(t => `<button class="tag-opt" data-tag="${t.id}" data-tag-type="${t.type}">
      <span class="d" style="background:${esc(t.color)}"></span>${esc(t.name)}</button>`).join('');

    const modal = AH.openModal({
      title: '导入 HTML 页面',
      body: `
        <div class="form-row">
          <div class="field"><label>项目</label>
            <select id="impProject">${projects.map(p => `<option value="${p.id}" ${p.id === currentProject.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
          </div>
          <div class="field"><label>分组</label>
            <select id="impGroup">${groups.map(g => `<option value="${g.id}" ${g.id === currentGroup?.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>
          </div>
        </div>
        <div class="field"><label>标题</label>
          <input id="impTitle" value="${esc(title)}" placeholder="留空则从 <title> / <h1> 自动提取">
        </div>
        <div class="field"><label>从 URL 抓取</label>
          <div style="display:flex;gap:8px">
            <input id="impUrl" placeholder="https://example.com/page.html" style="flex:1">
            <button class="btn sm" id="impFetch">抓取</button>
          </div>
          <div class="help">由服务端请求该地址并读取 HTML，适合从静态站点或内网页面入库。</div>
        </div>
        <div class="field"><label>HTML 内容</label>
          <textarea id="impHtml" style="min-height:190px;font-family:ui-monospace,'Cascadia Code',monospace;font-size:11px" placeholder="粘贴完整 HTML，或点击下方选择一个 .html 文件">${esc(html)}</textarea>
          <div style="display:flex;align-items:center;gap:8px;margin-top:7px">
            <button class="btn sm" id="impPick">${I.upload}<span>选择 HTML 文件</span></button>
            <span id="impFileName" style="font-size:11px;color:#8a94a3"></span>
            <input type="file" id="impFile" accept=".html,.htm,text/html" style="display:none">
            <span style="margin-left:auto;font-size:10.5px;color:#aab3c0">单文件上限 8MB</span>
          </div>
        </div>
        <div class="field"><label>状态</label>
          <select id="impState">${Object.entries(STATES).map(([v, l]) => `<option value="${v}" ${v === 'ready' ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <div class="help">入库后可在页面信息中按流转规则调整。</div>
        </div>
        <div class="field"><label>标签</label><div class="tag-picker" id="impTags">${tagPicker || '<span style="font-size:11px;color:#aab3c0">暂无标签</span>'}</div></div>
        <div class="field"><label>Prompt / 来源说明</label>
          <textarea id="impPrompt" style="min-height:56px" placeholder="记录生成该页面的 prompt，便于以后复用"></textarea></div>
        <div class="form-row">
          <div class="field"><label>模型</label><input id="impModel" placeholder="留空使用默认模型"></div>
          <div class="field"><label>版本说明</label><input id="impNote" placeholder="初始版本"></div>
        </div>
        <div id="impCollision"></div>`,
      foot: `<button class="btn" data-x="cancel">取消</button>
             <button class="btn primary" data-x="ok">入库</button>`
    });
    if (title) modal.querySelector('#impTitle').value = title;

    const groupSel = modal.querySelector('#impGroup');
    modal.querySelector('#impProject').onchange = () => {
      const pid = modal.querySelector('#impProject').value;
      groupSel.innerHTML = AH.groupsOfProject(pid).map(g => `<option value="${g.id}">${esc(g.name)}</option>`).join('');
    };
    modal.querySelector('#impPick').onclick = () => modal.querySelector('#impFile').click();
    modal.querySelector('#impFetch').onclick = async () => {
      const target = modal.querySelector('#impUrl').value.trim();
      if (!target) return AH.toast('请输入要抓取的 URL', 'err');
      const btn = modal.querySelector('#impFetch');
      btn.disabled = true;
      try {
        const res = await AH.api('/api/fetch-url', { method: 'POST', body: { url: target } });
        modal.querySelector('#impHtml').value = res.html;
        if (!modal.querySelector('#impTitle').value) {
          modal.querySelector('#impTitle').value = guessTitle(res.html) || '';
        }
        AH.toast('已抓取页面内容', 'ok');
      } catch (err) {
        AH.toast(err.message, 'err');
      } finally { btn.disabled = false; }
    };
    modal.querySelector('#impFile').onchange = async e => {
      const f = e.target.files?.[0];
      if (!f) return;
      if (f.size > 8 * 1024 * 1024) return AH.toast('文件超过 8MB，请压缩或拆页', 'err');
      const text = await f.text();
      modal.querySelector('#impHtml').value = text;
      modal.querySelector('#impFileName').textContent = f.name;
      if (!modal.querySelector('#impTitle').value) {
        modal.querySelector('#impTitle').value = (guessTitle(text) || f.name.replace(/\.html?$/i, ''));
      }
    };
    modal.querySelectorAll('#impTags .tag-opt').forEach(btn => {
      btn.onclick = () => {
        const isStatus = btn.dataset.tagType === 'status';
        const willOn = !btn.classList.contains('on');
        if (willOn && isStatus) {
          modal.querySelectorAll('#impTags .tag-opt.on').forEach(o => {
            if (o.dataset.tagType === 'status') o.classList.remove('on');
          });
        }
        btn.classList.toggle('on', willOn);
      };
    });
    modal.querySelector('[data-x="cancel"]').onclick = () => AH.closeLayer();

    async function submit(strategy) {
      const htmlText = modal.querySelector('#impHtml').value;
      if (!htmlText.trim()) return AH.toast('请粘贴或选择 HTML 内容', 'err');
      const body = {
        projectId: modal.querySelector('#impProject').value,
        groupId: modal.querySelector('#impGroup').value,
        title: modal.querySelector('#impTitle').value.trim(),
        html: htmlText,
        state: modal.querySelector('#impState').value,
        prompt: modal.querySelector('#impPrompt').value,
        model: modal.querySelector('#impModel').value,
        note: modal.querySelector('#impNote').value,
        tags: [...modal.querySelectorAll('#impTags .tag-opt.on')].map(b => b.dataset.tag)
      };
      if (strategy) body.strategy = strategy;
      const btn = modal.querySelector('[data-x="ok"]');
      btn.disabled = true;
      try {
        const res = await AH.api('/api/pages', { method: 'POST', body });
        AH.closeLayer();
        AH.toast(res.mode === 'version' ? `已追加为新版本 v${res.revision.n}` : '页面已入库', 'ok');
        AH.renderShell();
        AH.renderContent();
        if (document.body.classList.contains('project-mode') && AH.openDockedPage) AH.openDockedPage(res.page.id);
        else AH.go('#/page/' + res.page.id);
      } catch (err) {
        btn.disabled = false;
        if (err.status === 409 && err.data?.code === 'DUPLICATE_TITLE') {
          const ex = err.data.existing;
          modal.querySelector('#impCollision').innerHTML = `
            <div class="collision-box">
              同项目同分组下已存在同名页面「${esc(ex.title)}」（当前 v${ex.currentRev}）。<br>
              你要把它作为新版本追加，还是保留为两个独立页面？
              <div class="collision-actions">
                <button class="btn primary" id="colVersion">新建版本 v${ex.currentRev + 1}</button>
                <button class="btn" id="colNew">作为新页面</button>
              </div>
            </div>`;
          modal.querySelector('#colVersion').onclick = () => submit('version');
          modal.querySelector('#colNew').onclick = () => submit('newpage');
        } else {
          AH.toast(err.message, 'err');
        }
      }
    }
    modal.querySelector('[data-x="ok"]').onclick = () => submit();
  };

  // ------------------------------------------------------------ 新建项目
  AH.openNewProjectModal = function () {
    if (!AH.canManage()) return AH.toast('仅管理员可新建项目', 'err');
    const colors = ['#185fa5', '#2f6fed', '#0f7b6c', '#b45309', '#7c3aed', '#0e7490', '#be123c'];
    const presetCat = AH.S.route.name === 'all' && AH.S.route.query.category && AH.S.route.query.category !== 'none'
      ? AH.S.route.query.category : '';
    const modal = AH.openModal({
      title: '新建项目',
      size: 'md',
      body: `
        <div class="field"><label>项目名称</label><input id="npName" placeholder="如：询报价 / 指标看板"></div>
        <div class="field"><label>项目颜色</label>
          <div class="tag-picker" id="npColors">${colors.map((c, i) => `
            <button class="tag-opt ${i === 0 ? 'on' : ''}" data-color="${c}"><span class="d" style="background:${c}"></span>${c}</button>`).join('')}</div>
        </div>
        <div class="field"><label>文件夹</label>
          <select id="npCat"><option value="">未归类</option>
            ${AH.categories().map(c => `<option value="${c.id}" ${presetCat === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>可见性</label>
          <select id="npVis"><option value="team">团队可见</option><option value="private">私有</option></select>
          <div class="help">项目创建后会自动生成一个默认分组，删除分组时页面回落到默认组。</div>
        </div>`,
      foot: `<button class="btn" data-x="cancel">取消</button><button class="btn primary" data-x="ok">创建</button>`
    });
    let color = colors[0];
    modal.querySelectorAll('#npColors .tag-opt').forEach(b => {
      b.onclick = () => {
        modal.querySelectorAll('#npColors .tag-opt').forEach(x => x.classList.remove('on'));
        b.classList.add('on');
        color = b.dataset.color;
      };
    });
    modal.querySelector('[data-x="cancel"]').onclick = () => AH.closeLayer();
    modal.querySelector('[data-x="ok"]').onclick = async () => {
      const name = modal.querySelector('#npName').value.trim();
      if (!name) return AH.toast('请输入项目名称', 'err');
      try {
        const res = await AH.api('/api/projects', {
          method: 'POST',
          body: { name, color, visibility: modal.querySelector('#npVis').value, categoryId: modal.querySelector('#npCat').value || null }
        });
        AH.closeLayer();
        AH.toast('项目已创建', 'ok');
        AH.renderShell();
        AH.go('#/project/' + res.project.id);
      } catch (err) { AH.toast(err.message, 'err'); }
    };
  };

  // ------------------------------------------------------------ 项目设置
  AH.openProjectModal = function (projectId) {
    const p = AH.projectById(projectId);
    if (!p) return;
    const archived = p.status === 'archived';
    const isAdmin = AH.canManage();
    const canEdit = AH.canWrite() && !archived;
    const canGovern = isAdmin && !archived;
    const colors = ['#185fa5', '#2f6fed', '#0f7b6c', '#b45309', '#7c3aed', '#0e7490', '#be123c', '#475569'];
    const ro = canEdit ? '' : 'disabled';
    const modal = AH.openModal({
      title: '项目设置',
      size: 'md',
      body: `
        ${archived ? '<div class="invite-box" style="margin-bottom:12px">项目已归档，当前只读；取消归档后可继续编辑。</div>' : ''}
        <div class="field"><label>项目名称</label><input id="epName" value="${esc(p.name)}" ${ro}></div>
        <div class="field"><label>项目颜色</label>
          <div class="tag-picker" id="epColors">${colors.map(c => `
            <button class="tag-opt ${p.color === c ? 'on' : ''}" data-color="${c}" ${ro}><span class="d" style="background:${c}"></span></button>`).join('')}</div>
        </div>
        <div class="field"><label>文件夹</label>
          <select id="epCat" ${canEdit ? '' : 'disabled'}>
            <option value="">未归类</option>
            ${AH.categories().map(c => `<option value="${c.id}" ${p.categoryId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select>
          <div class="help">一级文件夹，一个项目只能属于一个文件夹。</div>
        </div>
        <div class="field"><label>分组</label>
          <div style="display:flex;align-items:center;gap:8px">
            <span class="help" style="flex:1;margin:0">当前 ${AH.groupsOfProject(p.id).length} 个分组；改名、删除在页面树的分组「⋯」中操作。</span>
            ${canEdit ? '<button class="btn sm" id="epNewGroup">新建分组</button>' : ''}
          </div>
        </div>
        <div class="field"><label>可见性</label>
          <select id="epVis" ${canGovern ? '' : 'disabled'}>
            <option value="team" ${p.visibility === 'team' ? 'selected' : ''}>团队可见</option>
            <option value="private" ${p.visibility === 'private' ? 'selected' : ''}>私有</option>
          </select>
          ${canGovern ? '' : `<div class="help">${archived ? '取消归档后可由管理员修改。' : '仅管理员可修改项目可见性。'}</div>`}
        </div>
        <div class="field"><label>收藏</label>
          <label style="display:flex;align-items:center;gap:7px;font-size:12px;color:#4b5766">
            <input type="checkbox" id="epStar" ${p.starred ? 'checked' : ''} ${ro} style="width:auto"> 标星，置顶在侧栏与「收藏项目」
          </label>
          <div class="help">项目只能归档，不能删除；归档后可在「已归档」中恢复。</div>
        </div>`,
      foot: `${isAdmin && !archived
        ? `<button class="btn danger" data-x="archive">${I.archive}<span>归档项目</span></button>`
        : ''}
        ${isAdmin && archived ? `<button class="btn" data-x="unarchive">取消归档</button>` : ''}
        <span style="flex:1"></span>
        <button class="btn" data-x="cancel">${canEdit ? '取消' : '关闭'}</button>
        ${canEdit ? '<button class="btn primary" data-x="ok">保存</button>' : ''}`
    });
    let color = p.color;
    modal.querySelectorAll('#epColors .tag-opt').forEach(b => {
      b.onclick = () => {
        if (!canEdit) return;
        modal.querySelectorAll('#epColors .tag-opt').forEach(x => x.classList.remove('on'));
        b.classList.add('on'); color = b.dataset.color;
      };
    });
    modal.querySelector('[data-x="cancel"]').onclick = () => AH.closeLayer();
    const newGroup = modal.querySelector('#epNewGroup');
    if (newGroup) newGroup.onclick = () => {
      AH.closeLayer();
      AH.openNewGroupModal(p.id);
    };
    const save = modal.querySelector('[data-x="ok"]');
    if (save) save.onclick = async () => {
      try {
        const payload = {
          name: modal.querySelector('#epName').value.trim() || p.name,
          color,
          categoryId: modal.querySelector('#epCat').value || null,
          starred: modal.querySelector('#epStar').checked
        };
        if (canGovern) payload.visibility = modal.querySelector('#epVis').value;
        await AH.api(`/api/projects/${p.id}`, { method: 'PATCH', body: payload });
        AH.closeLayer();
        AH.toast('项目已保存', 'ok');
        AH.renderShell(); AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
    };
    const archive = modal.querySelector('[data-x="archive"]');
    if (archive) archive.onclick = async () => {
      const ok = await AH.confirm({ title: '归档项目', message: '归档后项目折叠在侧栏，页面只读；可随时取消归档。', okText: '归档' });
      if (!ok) return;
      try {
        await AH.api(`/api/projects/${p.id}/archive`, { method: 'POST' });
        AH.closeLayer(); AH.toast('项目已归档', 'ok');
        AH.renderShell(); AH.go('#/all?archived=1');
      } catch (err) { AH.toast(err.message, 'err'); }
    };
    const unarchive = modal.querySelector('[data-x="unarchive"]');
    if (unarchive) unarchive.onclick = async () => {
      try {
        await AH.api(`/api/projects/${p.id}/unarchive`, { method: 'POST' });
        AH.closeLayer(); AH.toast('已取消归档', 'ok');
        AH.renderShell(); AH.go('#/project/' + p.id);
      } catch (err) { AH.toast(err.message, 'err'); }
    };
  };

  // ------------------------------------------------------------ 文件夹
  AH.openCategoryModal = function (categoryId) {
    if (!AH.canManage()) return AH.toast('仅管理员可管理文件夹', 'err');
    const cat = categoryId ? AH.categoryById(categoryId) : null;
    const editing = Boolean(cat);
    const modal = AH.openModal({
      title: editing ? '文件夹设置' : '新建文件夹',
      size: 'sm',
      body: `
        <div class="field"><label>文件夹名称</label>
          <input id="catName" maxlength="20" value="${editing ? esc(cat.name) : ''}" placeholder="如：业务系统 / 数据看板">
          <div class="help">一级文件夹，一个项目只能归入一个文件夹。</div>
        </div>`,
      foot: `${editing ? '<button class="btn danger" data-x="del">删除文件夹</button>' : ''}
        <span style="flex:1"></span>
        <button class="btn" data-x="cancel">取消</button>
        <button class="btn primary" data-x="ok">${editing ? '保存' : '创建'}</button>`
    });
    modal.querySelector('#catName').focus();
    modal.querySelector('[data-x="cancel"]').onclick = () => AH.closeLayer();
    modal.querySelector('[data-x="ok"]').onclick = async () => {
      const name = modal.querySelector('#catName').value.trim();
      if (!name) return AH.toast('请输入文件夹名称', 'err');
      try {
        if (editing) await AH.api(`/api/categories/${cat.id}`, { method: 'PATCH', body: { name } });
        else await AH.api('/api/categories', { method: 'POST', body: { name } });
        AH.closeLayer();
        AH.toast(editing ? '文件夹已保存' : '文件夹已创建', 'ok');
        AH.renderShell(); AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
    };
    const del = modal.querySelector('[data-x="del"]');
    if (del) del.onclick = async () => {
      const ok = await AH.confirm({ title: '删除文件夹', message: '文件夹内的项目会变为「未归类」，项目本身不会被删除。', okText: '删除文件夹', danger: true });
      if (!ok) return;
      try {
        await AH.api(`/api/categories/${cat.id}`, { method: 'DELETE' });
        AH.closeLayer(); AH.toast('文件夹已删除', 'ok');
        const q = S.route.query || {};
        if (S.route.name === 'all' && q.category === cat.id) AH.go('#/all');
        else { AH.renderShell(); AH.renderContent(); }
      } catch (err) { AH.toast(err.message, 'err'); }
    };
  };

  // ------------------------------------------------------------ 分组
  AH.openGroupMenu = function (groupId) {
    const g = AH.groupById(groupId);
    if (!g) return;
    const modal = AH.openModal({
      title: '分组设置',
      size: 'sm',
      body: `
        <div class="field"><label>分组名称</label><input id="gpName" value="${esc(g.name)}"></div>
        <div class="field"><label>排序</label><input id="gpSort" type="number" value="${g.sort || 0}">
          <div class="help">数字越小越靠前；页面删除分组时会自动回落到默认分组。</div></div>`,
      foot: `${g.isDefault ? '' : `<button class="btn danger" data-x="del">删除分组</button>`}
        <span style="flex:1"></span>
        <button class="btn" data-x="cancel">取消</button>
        <button class="btn primary" data-x="ok">保存</button>`
    });
    modal.querySelector('[data-x="cancel"]').onclick = () => AH.closeLayer();
    modal.querySelector('[data-x="ok"]').onclick = async () => {
      try {
        await AH.api(`/api/groups/${g.id}`, {
          method: 'PATCH',
          body: { name: modal.querySelector('#gpName').value.trim() || g.name, sort: Number(modal.querySelector('#gpSort').value) || 0 }
        });
        AH.closeLayer(); AH.toast('分组已保存', 'ok');
        AH.renderShell();
        AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
    };
    const del = modal.querySelector('[data-x="del"]');
    if (del) del.onclick = async () => {
      const ok = await AH.confirm({
        title: '删除分组',
        message: '分组内的页面会自动回落到默认分组，页面本身不会被删除。',
        okText: '删除分组',
        danger: true
      });
      if (!ok) return;
      try {
        await AH.api(`/api/groups/${g.id}`, { method: 'DELETE' });
        AH.closeLayer(); AH.toast('分组已删除');
        AH.renderShell();
        AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
    };
  };

  AH.openNewGroupModal = function (projectId) {
    const modal = AH.openModal({
      title: '新建分组',
      size: 'sm',
      body: `<div class="field"><label>分组名称</label><input id="ngName" placeholder="如：列表页 / 详情页 / 草稿"></div>
        <div class="field"><label>排序</label><input id="ngSort" type="number" value="1"></div>`,
      foot: `<button class="btn" data-x="cancel">取消</button><button class="btn primary" data-x="ok">创建</button>`
    });
    modal.querySelector('[data-x="cancel"]').onclick = () => AH.closeLayer();
    modal.querySelector('[data-x="ok"]').onclick = async () => {
      const name = modal.querySelector('#ngName').value.trim();
      if (!name) return AH.toast('请输入分组名称', 'err');
      try {
        await AH.api('/api/groups', {
          method: 'POST',
          body: { projectId, name, sort: Number(modal.querySelector('#ngSort').value) || 0 }
        });
        AH.closeLayer(); AH.toast('分组已创建', 'ok');
        AH.renderShell();
        AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
    };
  };

  // ------------------------------------------------------------ 页面菜单
  AH.openPageMenu = function (pageId) {
    const page = S.state.pages.find(p => p.id === pageId);
    if (!page) return;
    const modal = AH.openModal({
      title: '页面操作',
      size: 'sm',
      body: `<div style="font-size:12px;color:#8a94a3;margin-bottom:12px">${esc(page.title)}</div>
        <div style="display:flex;flex-direction:column;gap:7px">
          <button class="btn" data-x="info" style="justify-content:flex-start">${I.edit}<span>编辑页面信息</span></button>
          <button class="btn" data-x="share" style="justify-content:flex-start">${I.share}<span>创建只读分享</span></button>
          <button class="btn" data-x="preview" style="justify-content:flex-start">${I.external}<span>新窗口预览</span></button>
          <button class="btn danger" data-x="del" style="justify-content:flex-start">${I.trash}<span>移入回收站</span></button>
        </div>`
    });
    modal.querySelector('[data-x="info"]').onclick = () => { AH.closeLayer(); AH.go('#/page/' + page.id + '?tab=info'); };
    modal.querySelector('[data-x="share"]').onclick = () => { AH.closeLayer(); AH.openShareModal({ scope: 'page', targetId: page.id }); };
    modal.querySelector('[data-x="preview"]').onclick = () => window.open(`/view/${page.id}`, '_blank');
    modal.querySelector('[data-x="del"]').onclick = async () => {
      const ok = await AH.confirm({
        title: '移入回收站', message: '页面会进入回收站，30 天内可恢复。', okText: '移入回收站', danger: true
      });
      if (!ok) return;
      try {
        await AH.api(`/api/pages/${page.id}`, { method: 'DELETE' });
        AH.closeLayer(); AH.toast('已移入回收站');
        AH.renderShell(); AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
    };
  };

  // ------------------------------------------------------------ 分享
  AH.openShareModal = function ({ scope = 'page', targetId } = {}) {
    if (!AH.canCreateShare()) return AH.toast('当前角色不能创建分享', 'err');
    const projects = S.state.projects.filter(p => p.status === 'active');
    const ctxProjectId = S.route.name === 'project'
      ? S.route.id
      : (S.route.name === 'page' ? S.state.pages.find(p => p.id === S.route.id)?.projectId : null);
    const pages = S.state.pages.filter(p => !ctxProjectId || p.projectId === ctxProjectId);
    const scopeOptions = `<option value="page" ${scope === 'page' ? 'selected' : ''}>单页预览（preview）</option>
      <option value="project" ${scope === 'project' ? 'selected' : ''}>项目浏览（browse）</option>`;
    const targetOptions = () => {
      if (scope === 'page') {
        return pages.map(p => `<option value="${p.id}" ${p.id === targetId ? 'selected' : ''}>${esc(p.title)}</option>`).join('')
          || '<option value="">暂无可分享页面</option>';
      }
      return projects.map(p => `<option value="${p.id}" ${p.id === targetId ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
    };
    const modal = AH.openModal({
      title: '创建只读分享',
      size: 'md',
      body: `
        <div class="field"><label>分享范围</label><select id="shScope" ${targetId && S.route.name === 'project' ? '' : ''}>${scopeOptions}</select>
          <div class="help">preview 只渲染单页，无导航；browse 可翻看项目内其他页面。</div></div>
        <div class="field"><label>分享对象</label><select id="shTarget">${targetOptions()}</select></div>
        <div class="field"><label>有效期</label>
          <select id="shExpiry">
            <option value="7">7 天</option>
            <option value="14" selected>14 天（默认）</option>
            <option value="30">30 天</option>
            <option value="0">永久</option>
          </select>
        </div>
        <div id="shareResult"></div>`,
      foot: `<button class="btn" data-x="cancel">取消</button><button class="btn primary" data-x="ok">生成链接</button>`
    });
    modal.querySelector('#shScope').onchange = () => {
      scope = modal.querySelector('#shScope').value;
      modal.querySelector('#shTarget').innerHTML = targetOptions();
    };
    modal.querySelector('[data-x="cancel"]').onclick = () => AH.closeLayer();
    modal.querySelector('[data-x="ok"]').onclick = async () => {
      const sc = modal.querySelector('#shScope').value;
      const tid = modal.querySelector('#shTarget').value;
      const days = Number(modal.querySelector('#shExpiry').value);
      if (!tid) return AH.toast('请选择分享对象', 'err');
      try {
        const res = await AH.api('/api/shares', {
          method: 'POST',
          body: { scope: sc, targetId: tid, expiresDays: days }
        });
        const url = location.origin + res.url;
        modal.querySelector('#shareResult').innerHTML = `
          <div class="invite-box" style="margin-top:6px">
            只读链接已生成，免登录访问：<div style="margin-top:6px"><code>${esc(url)}</code></div>
            <div style="color:#8a94a3;margin-top:5px">${days ? days + ' 天后失效' : '永久有效'} · 可随时在分享管理中吊销或换 token</div>
          </div>`;
        const okBtn = modal.querySelector('[data-x="ok"]');
        okBtn.textContent = '复制链接';
        okBtn.onclick = () => AH.copyText(url);
        AH.renderShell();
        if (S.route.name === 'shares') AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
    };
  };
})();
