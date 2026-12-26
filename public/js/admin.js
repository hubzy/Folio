/* 团队 HTML 资源管理器 · 管理视图：团队设置 / 成员 / 标签 / 分享 */
(function () {
  'use strict';
  const AH = window.AH;
  const S = AH.S;
  const esc = AH.esc;
  const I = AH.ICONS;

  const LABELS = { preview: '预览', design: '设计', dev: '开发', admin: '管理员', owner: '所有者' };

  // ------------------------------------------------------------ 团队设置
  AH.renderSettings = function () {
    if (!AH.caps().canManage) {
      return `<div class="page-head"><div><h1>团队设置</h1></div></div>
        <div class="empty-box"><h3>仅管理员可访问</h3><p>你当前是「${esc(AH.roleLabel(S.state.me.role))}」，可继续浏览项目与页面。</p></div>`;
    }
    const st = S.state;
    const info = st.info || {};
    const active = st.projects.filter(p => p.status !== 'archived');
    const archived = st.projects.filter(p => p.status === 'archived');
    const yes = '<span class="yes">✓</span>';
    const no = '<span class="no">—</span>';

    return `
      <div class="page-head"><div><h1>团队设置</h1><div class="sub">单实例单团队 · 内网部署</div></div></div>

      <section class="panel-block">
        <h4>${I.home}基本信息</h4>
        <div class="form-row">
          <div class="field"><label>团队 / 工作区名称</label>
            <input id="wsName" value="${esc(st.workspace.name)}" maxlength="40" placeholder="团队名称">
          </div>
          <div class="field"><label>默认邀请角色</label>
            <select id="wsDefaultRole">
              ${[['design', '设计 · 可新建/编辑页面与版本'], ['dev', '开发 · 只读 + 样式属性'], ['preview', '预览 · 只读'], ['admin', '管理员 · 可管理成员/分享/归档']]
                .map(([v, l]) => `<option value="${v}" ${(st.workspace.defaultInviteRole || 'design') === v ? 'selected' : ''}>${l}</option>`).join('')}
            </select>
            <div class="help">邀请新成员时默认选中该角色，邀请时仍可调整。</div>
          </div>
        </div>
        <div class="kv-line"><span>当前登录</span><span>${esc(st.me.name)} · ${esc(AH.roleLabel(st.me.role))}</span></div>
        <button class="btn primary" data-act="save-workspace">保存设置</button>
      </section>

      <section class="panel-block">
        <h4>${I.info}资产目录</h4>
        <div class="kv-line"><span>当前目录</span><span style="font-family:ui-monospace,monospace;font-size:11px">${esc(info.dataDir || 'data/')}</span></div>
        <div style="font-size:11.5px;color:#8a94a3;line-height:1.8;margin:8px 0 10px">
          索引、版本 HTML 与会话密钥都写入该目录。目录由启动参数决定，运行中不可修改：
          <code>node server.mjs --data &lt;目录&gt;</code> 或环境变量 <code>ASSET_HUB_DATA</code>，默认是应用目录下的 <code>data</code>。
        </div>
        <button class="btn" data-act="copy-datadir" data-dir="${esc(info.dataDir || '')}">复制目录路径</button>
      </section>

      <section class="panel-block">
        <h4>${I.users}角色与权限</h4>
        <table class="table role-matrix" style="border:0">
          <thead><tr><th>能力</th><th>所有者 / 管理员</th><th>设计</th><th>开发</th><th>预览</th></tr></thead>
          <tbody>
            <tr><td>查看项目与页面</td><td>${yes} 全部</td><td>${yes} 团队 + 自己私有</td><td>${yes}</td><td>${yes}</td></tr>
            <tr><td>新建 / 编辑页面、追加版本</td><td>${yes}</td><td>${yes}</td><td>${no}</td><td>${no}</td></tr>
            <tr><td>回滚版本 / 移动分组</td><td>${yes}</td><td>${yes}</td><td>${no}</td><td>${no}</td></tr>
            <tr><td>创建单页 / 项目分享</td><td>${yes}</td><td>${yes}</td><td>${no}</td><td>${no}</td></tr>
            <tr><td>分享管理（吊销 / 换 token）</td><td>${yes}</td><td>${no}</td><td>${no}</td><td>${no}</td></tr>
            <tr><td>成员管理 / 项目归档</td><td>${yes}</td><td>${no}</td><td>${no}</td><td>${no}</td></tr>
            <tr><td>查看样式属性与 skill 提示</td><td>${yes} 开发模式</td><td>${no}</td><td>${yes}</td><td>${no}</td></tr>
            <tr><td>预览 / 设计 / 开发模式切换</td><td>${yes}</td><td>${no} 固定设计</td><td>${no} 固定开发</td><td>${no} 固定预览</td></tr>
          </tbody>
        </table>
        <div style="font-size:11.5px;color:#8a94a3;margin-top:9px">
          管理员切换模式只改变界面入口，不改变服务端鉴权；普通成员的角色即其唯一模式。旧文档中的 <code>member</code> 对应「设计」，<code>viewer</code> 对应「预览」。
        </div>
      </section>

      <section class="panel-block">
        <h4>${I.archive}项目归档</h4>
        ${active.length ? `<table class="table">
          <thead><tr><th>项目</th><th>页面</th><th>可见性</th><th>更新</th><th></th></tr></thead>
          <tbody>${active.map(p => `
            <tr><td class="ttl">${esc(p.name)}</td><td>${p.pageCount}</td>
              <td>${p.visibility === 'private' ? '<span class="badge">私有</span>' : '<span class="badge">团队</span>'}</td>
              <td class="muted">${esc(AH.fmtRelative(p.updatedAt))}</td>
              <td><div class="row-actions"><button class="btn sm" data-act="archive-project" data-id="${p.id}">归档</button></div></td></tr>`).join('')}
          </tbody></table>` : '<div style="font-size:12px;color:#8a94a3">暂无进行中的项目</div>'}
        ${archived.length ? `<div style="margin-top:14px">
          <div style="font-size:11.5px;color:#8a94a3;margin-bottom:7px">已归档 ${archived.length} 个</div>
          ${archived.map(p => `<div class="kv-line"><span>${esc(p.name)} · ${p.pageCount} 个页面</span>
            <span><button class="btn sm" data-act="unarchive-setting" data-id="${p.id}">取消归档</button></span></div>`).join('')}
        </div>` : ''}
        <div style="font-size:11.5px;color:#8a94a3;line-height:1.8;margin-top:10px">项目只能归档，不能直接删除；归档后侧栏折叠、页面只读，数据完整保留。</div>
      </section>

      <section class="panel-block">
        <h4>${I.info}部署与备份</h4>
        <div style="font-size:11.5px;color:#5b6776;line-height:1.9">
          单 Node 进程 + JSON 索引 + 版本文件落盘，无数据库依赖。启动：<code>node server.mjs --port 5288</code>；指定数据目录：<code>node server.mjs --port 5288 --data /volume1/asset-hub/data</code>。<br>
          备份：<code>rsync -a data/ /backup/asset-hub/$(date +%F)/</code>，保留 30 天即可。
        </div>
      </section>`;
  };

  // ------------------------------------------------------------ 成员管理
  AH.renderMembers = function () {
    if (!AH.caps().canManage) {
      return `<div class="page-head"><div><h1>成员管理</h1></div></div>
        <div class="empty-box"><h3>仅管理员可管理成员</h3><p>当前角色：${esc(AH.roleLabel(S.state.me.role))}</p></div>`;
    }
    const members = S.state.members || [];
    return `
      <div class="page-head">
        <div><h1>成员管理</h1><div class="sub">${members.length} 位成员 · 邀请码 7 天有效 · 禁用后立即下线</div></div>
        <div class="actions"><button class="btn primary" data-act="invite-member">${I.plus}<span>添加成员</span></button></div>
      </div>
      <table class="table">
        <thead><tr><th style="width:30%">成员账号</th><th>角色身份</th><th>权限</th><th>状态</th><th>最近活跃</th><th></th></tr></thead>
        <tbody>${members.map(m => {
          const self = m.id === S.state.me.id;
          const invited = m.status === 'invited';
          const expired = Boolean(m.inviteExpired);
          const daysLeft = m.inviteExpiresAt ? Math.max(0, Math.ceil((new Date(m.inviteExpiresAt).getTime() - Date.now()) / 86400_000)) : 0;
          return `
          <tr>
            <td><div class="person"><span class="avatar">${esc(m.name.slice(0, 1).toUpperCase())}</span>
              <div><b>${esc(m.name)}${self ? ' <span class="badge">你自己</span>' : ''}</b><div class="muted">${esc(m.email)}</div></div></div></td>
            <td>
              ${m.role === 'owner'
                ? `<span class="role-chip owner">所有者</span>`
                : self
                  ? `<span class="badge">${LABELS[m.role] || m.role}</span>`
                  : `<select class="role-select" data-member-role="${m.id}" style="border:1px solid #dfe5ee;border-radius:6px;padding:5px 7px;font-size:11.5px;background:#fff">
                    ${['admin', 'design', 'dev', 'preview'].map(r => `<option value="${r}" ${m.role === r ? 'selected' : ''}>${LABELS[r]}</option>`).join('')}
                  </select>`}
            </td>
            <td style="font-size:11px;color:#6b7787">${esc(AH.roleDesc(m.role))}</td>
            <td><span class="badge ${m.status === 'active' ? 'green' : invited ? (expired ? 'red' : 'amber') : 'red'}">${
              m.status === 'active' ? '已激活' : invited ? (expired ? '邀请已过期' : `待激活 · 剩 ${daysLeft} 天`) : '已禁用'}</span></td>
            <td class="muted">${m.lastSeenAt ? esc(AH.fmtRelative(m.lastSeenAt)) : '—'}</td>
            <td><div class="row-actions">
              ${invited ? `
                <button class="btn sm" data-act="copy-invite" data-link="/join/${esc(m.inviteCode)}">复制邀请链接</button>
                <button class="btn sm" data-act="renew-invite" data-id="${m.id}">重新生成</button>
                <button class="btn sm danger" data-act="remove-member" data-id="${m.id}" data-name="${esc(m.name)}">移除</button>`
              : `
                ${self || m.role === 'owner' ? '' : `<button class="btn sm" data-act="reset-access" data-id="${m.id}">重置访问码</button>`}
                ${self || m.role === 'owner' ? '' : `
                  <button class="btn sm" data-act="toggle-member" data-id="${m.id}" data-status="${m.status === 'disabled' ? 'active' : 'disabled'}">
                    ${m.status === 'disabled' ? '启用' : '禁用'}</button>
                  <button class="btn sm danger" data-act="remove-member" data-id="${m.id}" data-name="${esc(m.name)}">移除</button>`}`}
            </div></td>
          </tr>`;
        }).join('')}
        </tbody>
      </table>
      <div style="font-size:11.5px;color:#8a94a3;line-height:1.9;margin-top:12px">
        角色说明：管理员负责成员、分享与项目归档，可自由切换预览/设计/开发模式；设计可新建与编辑页面；开发在预览基础上查看样式属性与 skill 提示；预览只读。<br>
        禁用成员会递增其 credentialVersion，已登录会话立即失效；重置访问码同理。
      </div>`;
  };

  // ------------------------------------------------------------ 标签管理
  AH.renderTags = function () {
    const tags = S.state.tags;
    const normal = tags.filter(t => t.type !== 'status');
    const status = tags.filter(t => t.type === 'status');
    const row = t => `<tr>
      <td><span class="tag"><span class="d" style="background:${esc(t.color)}"></span>${esc(t.name)}</span></td>
      <td class="muted" style="font-family:ui-monospace,monospace;font-size:11px">${esc(t.color)}</td>
      <td>${t.count} 个页面</td>
      <td><div class="row-actions">
        ${AH.canWrite() ? `<button class="btn sm" data-act="edit-tag" data-id="${t.id}">编辑</button>
        <button class="btn sm danger" data-act="delete-tag" data-id="${t.id}" data-name="${esc(t.name)}">删除</button>` : '<span class="muted">只读</span>'}
      </div></td>
    </tr>`;
    return `
      <div class="page-head">
        <div><h1>标签管理</h1><div class="sub">标签跨项目共用；状态标签每个页面最多挂 1 个</div></div>
        <div class="actions">
          ${AH.canWrite() ? `<button class="btn" data-act="new-tag" data-type="normal">${I.plus}<span>普通标签</span></button>
          <button class="btn" data-act="new-tag" data-type="status">${I.plus}<span>状态标签</span></button>` : ''}
        </div>
      </div>
      <div class="section-head"><h2>普通标签</h2><span class="cnt">${normal.length}</span><span class="line"></span></div>
      ${normal.length ? `<table class="table"><thead><tr><th>标签</th><th>色值</th><th>使用</th><th></th></tr></thead>
        <tbody>${normal.map(row).join('')}</tbody></table>`
        : '<div class="empty-box" style="padding:34px"><h3>暂无普通标签</h3><p>普通标签可用于类型、主题、来源等自由维度。</p></div>'}
      <div class="section-head"><h2>状态标签</h2><span class="cnt">${status.length}</span><span class="line"></span></div>
      ${status.length ? `<table class="table"><thead><tr><th>标签</th><th>色值</th><th>使用</th><th></th></tr></thead>
        <tbody>${status.map(row).join('')}</tbody></table>`
        : '<div class="empty-box" style="padding:34px"><h3>暂无状态标签</h3><p>状态标签用于「已交付 / 废弃」等生命周期标记。</p></div>'}`;
  };

  // ------------------------------------------------------------ 分享管理
  AH.renderShares = function () {
    if (!AH.caps().canManage) {
      return `<div class="page-head"><div><h1>分享管理</h1></div></div>
        <div class="empty-box"><h3>仅管理员可管理分享链接</h3></div>`;
    }
    const shares = S.state.shares || [];
    return `
      <div class="page-head">
        <div><h1>分享管理</h1><div class="sub">只读链接 · 免登录 · 有效期与吊销可控</div></div>
        <div class="actions"><button class="btn primary" data-act="new-share">${I.plus}<span>创建分享</span></button></div>
      </div>
      ${shares.length ? `<table class="table">
        <thead><tr><th>分享对象</th><th>作用域</th><th>有效期</th><th>访问</th><th>状态</th><th>创建</th><th></th></tr></thead>
        <tbody>${shares.map(s => `
          <tr>
            <td><div class="ttl">${esc(s.targetTitle)}</div>
              <div class="muted" style="font-family:ui-monospace,monospace">/s/${esc(s.token.slice(0, 10))}…</div></td>
            <td>${s.scope === 'page' ? '<span class="badge blue">单页预览</span>' : '<span class="badge">项目浏览</span>'}</td>
            <td class="muted">${s.expiresAt ? esc(AH.fmtDate(s.expiresAt, true)) : '永久'}</td>
            <td>${s.hits} 次</td>
            <td><span class="badge ${s.state === 'active' ? 'green' : s.state === 'expired' ? 'amber' : 'red'}">${esc(AH.expiryLabel(s.state))}</span></td>
            <td class="muted">${esc(AH.fmtDate(s.createdAt))}</td>
            <td><div class="row-actions">
              <button class="btn sm" data-act="copy-share" data-url="${esc(s.url)}">复制</button>
              <button class="btn sm" data-act="edit-share-expiry" data-id="${s.id}">有效期</button>
              <button class="btn sm" data-act="rotate-share" data-id="${s.id}">重新生成</button>
              ${s.enabled
                ? `<button class="btn sm danger" data-act="revoke-share" data-id="${s.id}">吊销</button>`
                : `<button class="btn sm" data-act="enable-share" data-id="${s.id}">启用</button>`}
            </div></td>
          </tr>`).join('')}
        </tbody></table>`
        : '<div class="empty-box"><h3>还没有分享链接</h3><p>在页面详情或项目页创建只读链接，发给业务方免登录查看。</p></div>'}
      <div style="font-size:11.5px;color:#8a94a3;line-height:1.9;margin-top:12px">
        访问时校验「启用状态 + 有效期」，失效链接返回统一的「链接已失效」页面。换 token 后旧链接立即失效；hits 访问次数用于判断哪些链接该吊销。
      </div>`;
  };

  // ------------------------------------------------------------ 管理动作
  function findMember(id) { return (S.state.members || []).find(m => m.id === id); }

  const adminHandlers = {
    'save-workspace': async () => {
      const name = document.getElementById('wsName')?.value.trim();
      const defaultInviteRole = document.getElementById('wsDefaultRole')?.value;
      if (!name) return AH.toast('团队名称不能为空', 'err');
      try {
        const res = await AH.api('/api/workspace', { method: 'PATCH', body: { name, defaultInviteRole } });
        S.state = res.state;
        AH.renderShell();
        AH.renderContent();
        AH.toast('团队设置已保存', 'ok');
      } catch (err) { AH.toast(err.message, 'err'); }
    },
    'copy-datadir': el => AH.copyText(el.dataset.dir || ''),
    'copy-invite': el => AH.copyText(location.origin + el.dataset.link),
    'renew-invite': async el => {
      try {
        const res = await AH.api(`/api/members/${el.dataset.id}/invite`, { method: 'POST' });
        S.state = res.state;
        const link = location.origin + res.joinPath;
        AH.openModal({
          title: '邀请已重新生成',
          size: 'md',
          body: `<div class="invite-box">邀请码：<code>${esc(res.inviteCode)}</code><br>链接：<code>${esc(link)}</code><br>
            <span style="color:#8a94a3">已重新计时，7 天内有效。</span></div>`,
          foot: `<button class="btn" data-x="close">关闭</button><button class="btn primary" data-x="copy">复制链接</button>`
        });
        const m2 = document.getElementById('layer').querySelector('.modal');
        m2.querySelector('[data-x="close"]').onclick = () => AH.closeLayer();
        m2.querySelector('[data-x="copy"]').onclick = () => AH.copyText(link);
        AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
    },
    'archive-project': async el => {
      const ok = await AH.confirm({
        title: '归档项目',
        message: '归档后项目在侧栏折叠，页面只读，可随时取消归档。数据不会删除。',
        okText: '归档'
      });
      if (!ok) return;
      try {
        await AH.api(`/api/projects/${el.dataset.id}/archive`, { method: 'POST' });
        AH.toast('项目已归档', 'ok');
        AH.renderShell(); AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
    },
    'unarchive-setting': async el => {
      try {
        await AH.api(`/api/projects/${el.dataset.id}/unarchive`, { method: 'POST' });
        AH.toast('已取消归档', 'ok');
        AH.renderShell(); AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
    },
    'invite-member': () => openInviteModal(),
    'reset-access': async el => {
      const m = findMember(el.dataset.id);
      const ok = await AH.confirm({
        title: '重置访问码',
        message: `将为「${esc(m?.name || '')}」生成新的访问码，旧访问码与其所有会话立即失效。`,
        okText: '重置'
      });
      if (!ok) return;
      try {
        const res = await AH.api(`/api/members/${el.dataset.id}`, { method: 'PATCH', body: { resetAccess: true } });
        AH.openModal({
          title: '新的访问码',
          size: 'sm',
          body: `<div class="invite-box">请把新访问码告知成员，旧访问码已失效。<div style="margin-top:8px;font-size:22px;letter-spacing:4px;color:#185fa5;font-weight:600">${esc(res.accessCode)}</div></div>`,
          foot: `<button class="btn primary" data-act="copy-code" data-code="${esc(res.accessCode)}">复制</button>`
        });
      } catch (err) { AH.toast(err.message, 'err'); }
    },
    'toggle-member': async el => {
      const status = el.dataset.status;
      if (status === 'disabled') {
        const ok = await AH.confirm({
          title: '禁用成员',
          message: '禁用会递增 credentialVersion，该成员已登录的会话会立即失效。',
          okText: '禁用',
          danger: true
        });
        if (!ok) return;
      }
      try {
        await AH.api(`/api/members/${el.dataset.id}`, { method: 'PATCH', body: { status } });
        AH.toast(status === 'disabled' ? '成员已禁用，会话已失效' : '成员已启用', 'ok');
        AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
    },
    'remove-member': async el => {
      const ok = await AH.confirm({
        title: '移除成员',
        message: `确定移除「${esc(el.dataset.name)}」？其历史创建的页面与版本仍会保留。`,
        okText: '移除',
        danger: true
      });
      if (!ok) return;
      try {
        await AH.api(`/api/members/${el.dataset.id}`, { method: 'DELETE' });
        AH.toast('成员已移除');
        AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
    },
    'new-tag': el => openTagModal({ type: el.dataset.type }),
    'edit-tag': el => openTagModal({ id: el.dataset.id }),
    'delete-tag': async el => {
      const ok = await AH.confirm({
        title: '删除标签',
        message: `删除「${esc(el.dataset.name)}」并解除所有页面的关联，页面本身不受影响。`,
        okText: '删除',
        danger: true
      });
      if (!ok) return;
      try {
        await AH.api(`/api/tags/${el.dataset.id}`, { method: 'DELETE' });
        AH.toast('标签已删除');
        AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
    },
    'new-share': () => AH.openShareModal({ scope: 'project' }),
    'copy-share': el => AH.copyText(location.origin + el.dataset.url),
    'edit-share-expiry': el => openShareExpiryModal(el.dataset.id),
    'enable-share': async el => {
      try {
        const res = await AH.api(`/api/shares/${el.dataset.id}/enable`, { method: 'POST' });
        S.state = res.state;
        AH.toast('分享链接已重新启用', 'ok');
        AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
    },
    'rotate-share': async el => {
      const ok = await AH.confirm({
        title: '更换分享 token',
        message: '将生成新链接，旧链接立即失效。适用于怀疑链接已外流的场景。',
        okText: '换新 token'
      });
      if (!ok) return;
      try {
        const res = await AH.api(`/api/shares/${el.dataset.id}/rotate`, { method: 'POST' });
        AH.copyText(location.origin + res.url);
        AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
    },
    'revoke-share': async el => {
      const ok = await AH.confirm({
        title: '吊销分享链接',
        message: '吊销后访问者会看到「链接已失效」，历史访问次数保留。',
        okText: '吊销',
        danger: true
      });
      if (!ok) return;
      try {
        await AH.api(`/api/shares/${el.dataset.id}`, { method: 'DELETE' });
        AH.toast('链接已吊销');
        AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
    },
    'copy-code': el => AH.copyText(el.dataset.code)
  };

  document.getElementById('content').addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const fn = adminHandlers[el.dataset.act];
    if (fn) { e.preventDefault(); fn(el, e); }
  });

  // 成员角色下拉：变更即提交
  AH.afterAdminRender = function (root) {
    root.querySelectorAll('[data-member-role]').forEach(sel => {
      sel.onchange = async () => {
        const id = sel.dataset.memberRole;
        const role = sel.value;
        const m = findMember(id);
        const ok = await AH.confirm({
          title: '修改成员角色',
          message: `将「${esc(m?.name || '')}」的角色改为「${LABELS[role]}」。角色调整立即生效，不需要重新登录。`,
          okText: '保存'
        });
        if (!ok) { AH.renderContent(); return; }
        try {
          await AH.api(`/api/members/${id}`, { method: 'PATCH', body: { role } });
          AH.toast('角色已更新', 'ok');
          AH.renderContent();
        } catch (err) { AH.toast(err.message, 'err'); AH.renderContent(); }
      };
    });
  };

  // ------------------------------------------------------------ 弹窗
  function openInviteModal() {
    const defaultRole = S.state.workspace?.defaultInviteRole || 'design';
    const modal = AH.openModal({
      title: '添加成员',
      size: 'md',
      body: `
        <div class="form-row">
          <div class="field"><label>显示名</label><input id="mName" placeholder="如：林倩"></div>
          <div class="field"><label>邮箱</label><input id="mEmail" placeholder="name@company.com"></div>
        </div>
        <div class="field"><label>角色</label>
          <select id="mRole">
            <option value="design" ${defaultRole === 'design' ? 'selected' : ''}>设计 · 可新建/编辑页面与版本</option>
            <option value="dev" ${defaultRole === 'dev' ? 'selected' : ''}>开发 · 只读 + 样式属性与 skill 提示</option>
            <option value="preview" ${defaultRole === 'preview' ? 'selected' : ''}>预览 · 只读</option>
            <option value="admin" ${defaultRole === 'admin' ? 'selected' : ''}>管理员 · 管理成员/分享/归档，可切换模式</option>
          </select>
          <div class="help">生成邀请链接后，对方打开链接填写显示名、邮箱与自己的访问码即可加入，7 天内有效。</div>
        </div>`,
      foot: `<button class="btn" data-x="cancel">取消</button>
             <button class="btn primary" data-x="ok">生成邀请链接</button>`
    });
    modal.querySelector('[data-x="cancel"]').onclick = () => AH.closeLayer();
    modal.querySelector('[data-x="ok"]').onclick = async () => {
      const name = modal.querySelector('#mName').value.trim();
      const email = modal.querySelector('#mEmail').value.trim();
      const role = modal.querySelector('#mRole').value;
      if (!email.includes('@')) return AH.toast('请填写有效邮箱', 'err');
      const btn = modal.querySelector('[data-x="ok"]');
      btn.disabled = true;
      try {
        const res = await AH.api('/api/members', { method: 'POST', body: { name, email, role } });
        const link = location.origin + res.joinPath;
        AH.openModal({
          title: '邀请链接已生成',
          size: 'md',
          body: `<div class="invite-box">
              成员：${esc(res.member.name)} · ${esc(LABELS[res.member.role])}<br>
              邀请码：<code>${esc(res.inviteCode)}</code><br>
              链接：<code>${esc(link)}</code><br>
              <span style="color:#8a94a3">7 天内有效，激活后邀请码作废。</span>
            </div>`,
          foot: `<button class="btn" data-x="close">关闭</button>
                 <button class="btn primary" data-x="copy">复制链接</button>`
        });
        const m2 = document.getElementById('layer').querySelector('.modal');
        m2.querySelector('[data-x="close"]').onclick = () => AH.closeLayer();
        m2.querySelector('[data-x="copy"]').onclick = () => AH.copyText(link);
        AH.renderContent();
      } catch (err) {
        AH.toast(err.message, 'err');
        btn.disabled = false;
      }
    };
  }

  function openTagModal({ id, type }) {
    const tag = id ? S.state.tags.find(t => t.id === id) : null;
    const initialType = type || tag?.type || 'normal';
    const colors = ['#185fa5', '#2f6fed', '#0f7b6c', '#12a56a', '#b45309', '#dc2626', '#7c3aed', '#111827', '#94a3b8'];
    const modal = AH.openModal({
      title: tag ? '编辑标签' : (initialType === 'status' ? '新建状态标签' : '新建普通标签'),
      size: 'sm',
      body: `
        <div class="field"><label>标签名称</label><input id="tName" value="${esc(tag?.name || '')}" placeholder="如：看板 / 已交付"></div>
        <div class="field"><label>颜色</label>
          <input id="tColor" type="color" value="${esc(tag?.color || '#185fa5')}" style="height:36px;padding:3px">
          <div class="tag-picker" style="margin-top:8px">
            ${colors.map(c => `<button class="tag-opt" data-color="${c}" style="padding:3px 8px"><span class="d" style="background:${c}"></span>${c}</button>`).join('')}
          </div>
        </div>
        <div class="field"><label>类型</label>
          <select id="tType" ${tag ? '' : 'disabled'}>
            <option value="normal" ${initialType === 'normal' ? 'selected' : ''}>普通标签</option>
            <option value="status" ${initialType === 'status' ? 'selected' : ''}>状态标签（每页最多 1 个）</option>
          </select>
        </div>`,
      foot: `<button class="btn" data-x="cancel">取消</button><button class="btn primary" data-x="ok">${tag ? '保存' : '创建'}</button>`
    });
    modal.querySelectorAll('[data-color]').forEach(b => {
      b.onclick = () => { modal.querySelector('#tColor').value = b.dataset.color; };
    });
    modal.querySelector('[data-x="cancel"]').onclick = () => AH.closeLayer();
    modal.querySelector('[data-x="ok"]').onclick = async () => {
      const name = modal.querySelector('#tName').value.trim();
      const color = modal.querySelector('#tColor').value;
      const tType = modal.querySelector('#tType').value;
      if (!name) return AH.toast('请输入标签名', 'err');
      try {
        if (tag) await AH.api(`/api/tags/${tag.id}`, { method: 'PATCH', body: { name, color, type: tType } });
        else await AH.api('/api/tags', { method: 'POST', body: { name, color, type: tType } });
        AH.closeLayer();
        AH.toast(tag ? '标签已保存' : '标签已创建', 'ok');
        AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
    };
  }
  function openShareExpiryModal(shareId) {
    const share = (S.state.shares || []).find(s => s.id === shareId);
    const currentDays = (() => {
      if (!share?.expiresAt) return 0;
      const left = Math.round((new Date(share.expiresAt).getTime() - Date.now()) / 86400_000);
      return left > 30 ? 30 : left > 14 ? 30 : left > 7 ? 14 : 7;
    })();
    const modal = AH.openModal({
      title: '设置有效期',
      size: 'sm',
      body: `<div class="field"><label>链接有效期</label>
        <select id="seDays">
          <option value="7" ${currentDays === 7 ? 'selected' : ''}>7 天</option>
          <option value="14" ${currentDays === 14 ? 'selected' : ''}>14 天</option>
          <option value="30" ${currentDays === 30 ? 'selected' : ''}>30 天</option>
          <option value="0" ${!share?.expiresAt ? 'selected' : ''}>永久有效</option>
        </select>
        <div class="help">从保存时重新计时；过期后链接显示「已失效」，仍可重新生成或再设有效期。</div>
      </div>`,
      foot: `<button class="btn" data-x="cancel">取消</button><button class="btn primary" data-x="ok">保存</button>`
    });
    modal.querySelector('[data-x="cancel"]').onclick = () => AH.closeLayer();
    modal.querySelector('[data-x="ok"]').onclick = async () => {
      const days = Number(modal.querySelector('#seDays').value);
      try {
        const res = await AH.api(`/api/shares/${shareId}`, { method: 'PATCH', body: { expiresDays: days } });
        S.state = res.state;
        AH.closeLayer();
        AH.toast(days ? `有效期已设为 ${days} 天` : '已设为永久有效', 'ok');
        AH.renderContent();
      } catch (err) { AH.toast(err.message, 'err'); }
    };
  }

  AH.openTagModal = openTagModal;
})();
