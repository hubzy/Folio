<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import AppIcon from '@/components/base/AppIcon.vue'
import ProjectCover from '@/components/projects/ProjectCover.vue'
import { api } from '@/api/client'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'
import { fmtBytes, fmtDate, kindLabel, stateLabel } from '@/components/admin/format'
import type { StatePayload } from '@/api/types'

interface TrashItem {
  id: string
  title: string
  kind?: string
  state: string
  currentRev: number
  bytes: number
  viewportW: number
  viewportH: number
  projectId: string
  projectName: string
  groupName: string
  trashedAt: string
  daysLeft: number
}

interface TrashResponse {
  items: TrashItem[]
  total: number
  retentionDays: number
}

const session = useSessionStore()
const ui = useUiStore()

const items = ref<TrashItem[]>([])
const total = ref(0)
const retentionDays = ref(30)
const loading = ref(true)
const error = ref('')

const canWrite = computed(() => Boolean(session.caps?.canWrite) && ui.mode === 'design')
const canManage = computed(() => Boolean(session.caps?.canManage) && ui.mode === 'design')
const canPurge = computed(() => Boolean(session.caps?.canPurge) && canManage.value)
const canEmptyTrash = computed(() => Boolean(session.caps?.canEmptyTrash) && canManage.value)

async function load() {
  loading.value = true
  error.value = ''
  try {
    const data = await api.get<TrashResponse>('/api/trash')
    items.value = data.items || []
    total.value = data.total || 0
    retentionDays.value = data.retentionDays || 30
  } catch (err) {
    items.value = []
    error.value = err instanceof Error ? err.message : '读取失败'
  } finally {
    loading.value = false
  }
}

async function restore(item: TrashItem) {
  const isProject = item.kind === 'project'
  try {
    const res = await api.post<{ ok: true; state: StatePayload }>(
      isProject ? `/api/projects/${item.id}/restore` : `/api/pages/${item.id}/restore`
    )
    session.applyState(res.state)
    ui.toast(isProject ? '项目已从回收站恢复' : '页面已从回收站恢复', 'ok')
    await load()
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '恢复失败', 'err')
  }
}

async function purge(item: TrashItem) {
  const isProject = item.kind === 'project'
  const ok = await ui.confirm({
    title: isProject ? '彻底删除项目' : '彻底删除页面',
    message: isProject
      ? `将永久删除项目「${item.title}」及其全部页面、分组与画布内容，不可恢复。`
      : `将连同所有版本文件永久删除「${item.title}」，不可恢复。`,
    okText: '彻底删除',
    danger: true
  })
  if (!ok) return
  try {
    const res = await api.del<{ ok: true; state: StatePayload }>(
      isProject ? `/api/projects/${item.id}/purge` : `/api/pages/${item.id}/purge`
    )
    session.applyState(res.state)
    ui.toast('已彻底删除', 'ok')
    await load()
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '删除失败', 'err')
  }
}

async function emptyTrash() {
  const ok = await ui.confirm({
    title: '清空回收站',
    message: '将永久删除回收站中的全部页面与项目及其文件，不可恢复。仅所有者可执行。',
    okText: '清空',
    danger: true
  })
  if (!ok) return
  try {
    const res = await api.post<{ ok: true; purged: number; state: StatePayload }>('/api/trash/empty')
    session.applyState(res.state)
    ui.toast(`已清空 ${res.purged} 个页面`, 'ok')
    await load()
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '清空失败', 'err')
  }
}

onMounted(load)
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>回收站</h1>
        <div class="sub">删除的页面保留 {{ retentionDays }} 天，可随时恢复；到期后可彻底清理</div>
      </div>
      <div class="actions">
        <button v-if="canEmptyTrash" class="btn danger" type="button" @click="emptyTrash">
          <AppIcon name="trash" /><span>清空回收站</span>
        </button>
      </div>
    </div>

    <div v-if="loading" class="loading-center"><span class="spinner"></span>正在读取回收站…</div>
    <div v-else-if="error" class="empty-box">
      <h3>读取失败</h3>
      <p>{{ error }}</p>
    </div>
    <div v-else-if="!items.length" class="empty-box">
      <h3>回收站是空的</h3>
      <p>删除页面后会先进入这里，{{ retentionDays }} 天内都能恢复。</p>
    </div>
    <template v-else>
      <div class="page-grid">
        <article v-for="item in items" :key="item.id" class="page-card trash-card">
          <div class="thumb">
            <ProjectCover :page="item" />
            <span v-if="item.kind" class="kind-badge">{{ kindLabel(item.kind) }}</span>
            <span class="v-badge">v{{ item.currentRev }}</span>
          </div>
          <div class="body">
            <div class="title" :title="item.title">{{ item.title }}</div>
            <div class="meta">
              <span class="state" :class="item.state">{{ stateLabel(item.state) }}</span>
              <span>{{ fmtBytes(item.bytes) }}</span>
            </div>
            <div class="meta trash-loc" :title="`${item.projectName} / ${item.groupName}`">
              <span class="loc-proj">{{ item.projectName }}</span>
              <template v-if="item.groupName">
                <span class="sep">/</span>
                <span class="loc-group">{{ item.groupName }}</span>
              </template>
            </div>
            <div class="meta">删除于 {{ fmtDate(item.trashedAt, true) }}</div>
            <div class="trash-foot">
              <span class="badge" :class="item.daysLeft <= 5 ? 'red' : 'amber'">{{ item.daysLeft }} 天后清理</span>
              <div class="trash-actions">
                <button v-if="canWrite" class="btn sm" type="button" @click="restore(item)">恢复</button>
                <button v-if="canPurge" class="btn sm danger" type="button" @click="purge(item)">彻底删除</button>
              </div>
            </div>
          </div>
        </article>
      </div>
      <div style="font-size: 11.5px; color: #8a94a3; margin-top: 12px">
        共 {{ total }} 个页面 · 保留 {{ retentionDays }} 天 · 彻底删除会连同版本文件一起移除，不可恢复
      </div>
    </template>
  </div>
</template>
