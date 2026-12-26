<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppIcon from '@/components/base/AppIcon.vue'
import { api } from '@/api/client'
import { projectApi } from '@/api/resources'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'
import { useWorkspaceStore } from '@/stores/workspace'
import { copyText } from '@/components/admin/clipboard'
import { fmtRelative, roleLabel } from '@/components/admin/format'
import type { StatePayload } from '@/api/types'

const session = useSessionStore()
const ui = useUiStore()
const workspace = useWorkspaceStore()

// 与旧版一致：管理页按服务端 caps 判定，切到预览模式仍可进入设置
const canManage = computed(() => Boolean(session.caps?.canManage))

const name = ref('')
const defaultInviteRole = ref('design')

watch(
  () => workspace.data?.workspace,
  info => {
    name.value = info?.name || ''
    defaultInviteRole.value = info?.defaultInviteRole || 'design'
  },
  { immediate: true }
)

const dataDir = computed(() => String(workspace.data?.info?.dataDir || 'data/'))
const activeProjects = computed(() => workspace.projects.filter(project => project.status !== 'archived'))
const archivedProjects = computed(() => workspace.projects.filter(project => project.status === 'archived'))

async function saveWorkspace() {
  const value = name.value.trim()
  if (!value) {
    ui.toast('团队名称不能为空', 'err')
    return
  }
  try {
    const res = await api.patch<{ ok: true; state: StatePayload }>('/api/workspace', {
      name: value,
      defaultInviteRole: defaultInviteRole.value
    })
    session.applyState(res.state)
    ui.toast('团队设置已保存', 'ok')
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '保存失败', 'err')
  }
}

async function archiveProject(id: string) {
  const ok = await ui.confirm({
    title: '归档项目',
    message: '归档后项目在侧栏折叠，页面只读，可随时取消归档。数据不会删除。',
    okText: '归档'
  })
  if (!ok) return
  try {
    const res = await projectApi.archive(id)
    session.applyState(res.state)
    ui.toast('项目已归档', 'ok')
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '归档失败', 'err')
  }
}

async function unarchiveProject(id: string) {
  try {
    const res = await projectApi.unarchive(id)
    session.applyState(res.state)
    ui.toast('已取消归档', 'ok')
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '操作失败', 'err')
  }
}

function copyDataDir() {
  void copyText(dataDir.value)
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>团队设置</h1>
        <div v-if="canManage" class="sub">单实例单团队 · 内网部署</div>
      </div>
    </div>

    <div v-if="!canManage" class="empty-box">
      <h3>仅管理员可访问</h3>
      <p>你当前是「{{ roleLabel(session.me?.role || '') }}」，可继续浏览项目与页面。</p>
    </div>

    <template v-else>
      <section class="panel-block">
        <h4><AppIcon name="home" />基本信息</h4>
        <div class="form-row">
          <div class="field">
            <label>团队 / 工作区名称</label>
            <input v-model="name" maxlength="40" placeholder="团队名称" />
          </div>
          <div class="field">
            <label>默认邀请角色</label>
            <select v-model="defaultInviteRole">
              <option value="design">设计 · 可新建/编辑页面与版本</option>
              <option value="dev">开发 · 只读 + 样式属性</option>
              <option value="preview">预览 · 只读</option>
              <option value="admin">管理员 · 可管理成员/分享/归档</option>
            </select>
            <div class="help">邀请新成员时默认选中该角色，邀请时仍可调整。</div>
          </div>
        </div>
        <div class="kv-line">
          <span>当前登录</span>
          <span>{{ session.me?.name }} · {{ roleLabel(session.me?.role || '') }}</span>
        </div>
        <button class="btn primary" type="button" @click="saveWorkspace">保存设置</button>
      </section>

      <section class="panel-block">
        <h4><AppIcon name="info" />资产目录</h4>
        <div class="kv-line">
          <span>当前目录</span>
          <span style="font-family: ui-monospace, monospace; font-size: 11px">{{ dataDir }}</span>
        </div>
        <div style="font-size: 11.5px; color: #8a94a3; line-height: 1.8; margin: 8px 0 10px">
          索引、版本 HTML 与会话密钥都写入该目录。目录由启动参数决定，运行中不可修改：
          <code>node server.mjs --data &lt;目录&gt;</code> 或环境变量 <code>ASSET_HUB_DATA</code>，默认是应用目录下的 <code>data</code>。
        </div>
        <button class="btn" type="button" @click="copyDataDir">复制目录路径</button>
      </section>

      <section class="panel-block">
        <h4><AppIcon name="users" />角色与权限</h4>
        <table class="table role-matrix" style="border: 0">
          <thead>
            <tr><th>能力</th><th>所有者 / 管理员</th><th>设计</th><th>开发</th><th>预览</th></tr>
          </thead>
          <tbody>
            <tr><td>查看项目与页面</td><td><span class="yes">✓</span> 全部</td><td><span class="yes">✓</span> 团队 + 自己私有</td><td><span class="yes">✓</span></td><td><span class="yes">✓</span></td></tr>
            <tr><td>新建 / 编辑页面、追加版本</td><td><span class="yes">✓</span></td><td><span class="yes">✓</span></td><td><span class="no">—</span></td><td><span class="no">—</span></td></tr>
            <tr><td>回滚版本 / 移动分组</td><td><span class="yes">✓</span></td><td><span class="yes">✓</span></td><td><span class="no">—</span></td><td><span class="no">—</span></td></tr>
            <tr><td>创建单页 / 项目分享</td><td><span class="yes">✓</span></td><td><span class="yes">✓</span></td><td><span class="no">—</span></td><td><span class="no">—</span></td></tr>
            <tr><td>分享管理（吊销 / 换 token）</td><td><span class="yes">✓</span></td><td><span class="no">—</span></td><td><span class="no">—</span></td><td><span class="no">—</span></td></tr>
            <tr><td>成员管理 / 项目归档</td><td><span class="yes">✓</span></td><td><span class="no">—</span></td><td><span class="no">—</span></td><td><span class="no">—</span></td></tr>
            <tr><td>查看页面结构与样式检查</td><td><span class="yes">✓</span> 开发模式</td><td><span class="no">—</span></td><td><span class="yes">✓</span></td><td><span class="no">—</span></td></tr>
            <tr><td>预览 / 设计 / 开发模式切换</td><td><span class="yes">✓</span></td><td><span class="no">—</span> 固定设计</td><td><span class="no">—</span> 固定开发</td><td><span class="no">—</span> 固定预览</td></tr>
          </tbody>
        </table>
        <div style="font-size: 11.5px; color: #8a94a3; margin-top: 9px">
          管理员切换模式只改变界面入口，不改变服务端鉴权；普通成员的角色即其唯一模式。旧文档中的 <code>member</code> 对应「设计」，<code>viewer</code> 对应「预览」。
        </div>
      </section>

      <section class="panel-block">
        <h4><AppIcon name="archive" />项目归档</h4>
        <table v-if="activeProjects.length" class="table">
          <thead><tr><th>项目</th><th>页面</th><th>可见性</th><th>更新</th><th></th></tr></thead>
          <tbody>
            <tr v-for="project in activeProjects" :key="project.id">
              <td class="ttl">{{ project.name }}</td>
              <td>{{ project.pageCount }}</td>
              <td>
                <span v-if="project.visibility === 'private'" class="badge">私有</span>
                <span v-else class="badge">团队</span>
              </td>
              <td class="muted">{{ fmtRelative(project.updatedAt) }}</td>
              <td>
                <div class="row-actions">
                  <button class="btn sm" type="button" @click="archiveProject(project.id)">归档</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else style="font-size: 12px; color: #8a94a3">暂无进行中的项目</div>
        <div v-if="archivedProjects.length" style="margin-top: 14px">
          <div style="font-size: 11.5px; color: #8a94a3; margin-bottom: 7px">已归档 {{ archivedProjects.length }} 个</div>
          <div v-for="project in archivedProjects" :key="project.id" class="kv-line">
            <span>{{ project.name }} · {{ project.pageCount }} 个页面</span>
            <span><button class="btn sm" type="button" @click="unarchiveProject(project.id)">取消归档</button></span>
          </div>
        </div>
        <div style="font-size: 11.5px; color: #8a94a3; line-height: 1.8; margin-top: 10px">
          项目只能归档，不能直接删除；归档后侧栏折叠、页面只读，数据完整保留。
        </div>
      </section>

      <section class="panel-block">
        <h4><AppIcon name="info" />部署与备份</h4>
        <div style="font-size: 11.5px; color: #5b6776; line-height: 1.9">
          单 Node 进程 + JSON 索引 + 版本文件落盘，无数据库依赖。启动：<code>node server.mjs --port 5288</code>；指定数据目录：<code>node server.mjs --port 5288 --data /volume1/asset-hub/data</code>。<br />
          备份：<code>rsync -a data/ /backup/asset-hub/$(date +%F)/</code>，保留 30 天即可。
        </div>
      </section>
    </template>
  </div>
</template>
