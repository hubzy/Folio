<script setup lang="ts">
import { computed, ref } from 'vue'
import AppIcon from '@/components/base/AppIcon.vue'
import ShareCreateDialog from '@/components/share/ShareCreateDialog.vue'
import ShareExpiryDialog from '@/components/admin/ShareExpiryDialog.vue'
import { api } from '@/api/client'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'
import { useWorkspaceStore } from '@/stores/workspace'
import { copyText } from '@/components/admin/clipboard'
import { expiryLabel, fmtDate } from '@/components/admin/format'
import type { StatePayload } from '@/api/types'

interface ShareRecord {
  id: string
  token: string
  scope: string
  targetId: string
  targetTitle: string
  expiresAt: string | null
  enabled: boolean | number
  hits: number
  state: string
  createdAt: string
  url: string
}

const session = useSessionStore()
const ui = useUiStore()
const workspace = useWorkspaceStore()

const createOpen = ref(false)
const expiryShare = ref<ShareRecord | null>(null)

// 与旧版一致：管理页按服务端 caps 判定，切到预览模式仍可管理
const canManage = computed(() => Boolean(session.caps?.canManage))
const shares = computed<ShareRecord[]>(() => {
  const data = workspace.data as unknown as { shares?: ShareRecord[] } | null
  return data?.shares || []
})

function copyShare(share: ShareRecord) {
  void copyText(location.origin + share.url)
}

function openExpiry(share: ShareRecord) {
  expiryShare.value = share
}

async function rotateShare(share: ShareRecord) {
  const ok = await ui.confirm({
    title: '更换分享 token',
    message: '将生成新链接，旧链接立即失效。适用于怀疑链接已外流的场景。',
    okText: '换新 token'
  })
  if (!ok) return
  try {
    const res = await api.post<{ ok: true; url: string; state: StatePayload }>(`/api/shares/${share.id}/rotate`)
    session.applyState(res.state)
    void copyText(location.origin + res.url)
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '操作失败', 'err')
  }
}

async function revokeShare(share: ShareRecord) {
  const ok = await ui.confirm({
    title: '吊销分享链接',
    message: '吊销后访问者会看到「链接已失效」，历史访问次数保留。',
    okText: '吊销',
    danger: true
  })
  if (!ok) return
  try {
    const res = await api.del<{ ok: true; state: StatePayload }>(`/api/shares/${share.id}`)
    session.applyState(res.state)
    ui.toast('链接已吊销', 'ok')
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '吊销失败', 'err')
  }
}

async function enableShare(share: ShareRecord) {
  try {
    const res = await api.post<{ ok: true; state: StatePayload }>(`/api/shares/${share.id}/enable`)
    session.applyState(res.state)
    ui.toast('分享链接已重新启用', 'ok')
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '启用失败', 'err')
  }
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>分享管理</h1>
        <div v-if="canManage" class="sub">只读链接 · 免登录 · 有效期与吊销可控</div>
      </div>
      <div v-if="canManage" class="actions">
        <button class="btn primary" type="button" @click="createOpen = true">
          <AppIcon name="plus" /><span>创建分享</span>
        </button>
      </div>
    </div>

    <div v-if="!canManage" class="empty-box">
      <h3>仅管理员可管理分享链接</h3>
    </div>

    <template v-else>
      <table v-if="shares.length" class="table">
        <thead>
          <tr><th>分享对象</th><th>作用域</th><th>有效期</th><th>访问</th><th>状态</th><th>创建</th><th></th></tr>
        </thead>
        <tbody>
          <tr v-for="share in shares" :key="share.id">
            <td>
              <div class="ttl">{{ share.targetTitle }}</div>
              <div class="muted" style="font-family: ui-monospace, monospace">/s/{{ share.token.slice(0, 10) }}…</div>
            </td>
            <td>
              <span v-if="share.scope === 'page'" class="badge blue">单页预览</span>
              <span v-else class="badge">项目浏览</span>
            </td>
            <td class="muted">{{ share.expiresAt ? fmtDate(share.expiresAt, true) : '永久' }}</td>
            <td>{{ share.hits }} 次</td>
            <td>
              <span class="badge" :class="share.state === 'active' ? 'green' : share.state === 'expired' ? 'amber' : 'red'">
                {{ expiryLabel(share.state) }}
              </span>
            </td>
            <td class="muted">{{ fmtDate(share.createdAt) }}</td>
            <td>
              <div class="row-actions">
                <button class="btn sm" type="button" @click="copyShare(share)">复制</button>
                <button class="btn sm" type="button" @click="openExpiry(share)">有效期</button>
                <button class="btn sm" type="button" @click="rotateShare(share)">重新生成</button>
                <button v-if="share.enabled" class="btn sm danger" type="button" @click="revokeShare(share)">吊销</button>
                <button v-else class="btn sm" type="button" @click="enableShare(share)">启用</button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-else class="empty-box">
        <h3>还没有分享链接</h3>
        <p>在页面详情或项目页创建只读链接，发给业务方免登录查看。</p>
      </div>
      <div style="font-size: 11.5px; color: #8a94a3; line-height: 1.9; margin-top: 12px">
        访问时校验「启用状态 + 有效期」，失效链接返回统一的「链接已失效」页面。换 token 后旧链接立即失效；hits 访问次数用于判断哪些链接该吊销。
      </div>
    </template>

    <ShareCreateDialog :open="createOpen" kind="project" @close="createOpen = false" />
    <ShareExpiryDialog :open="Boolean(expiryShare)" :share="expiryShare" @close="expiryShare = null" />
  </div>
</template>
