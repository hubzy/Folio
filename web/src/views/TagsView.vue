<script setup lang="ts">
import { computed, ref } from 'vue'
import AppIcon from '@/components/base/AppIcon.vue'
import TagDialog from '@/components/admin/TagDialog.vue'
import { api } from '@/api/client'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'
import { useWorkspaceStore } from '@/stores/workspace'
import type { StatePayload, Tag } from '@/api/types'

type TagRow = Tag & { count?: number }

const session = useSessionStore()
const ui = useUiStore()
const workspace = useWorkspaceStore()

const dialogOpen = ref(false)
const editingId = ref('')
const dialogType = ref('normal')

const canWrite = computed(() => Boolean(session.caps?.canWrite) && ui.mode === 'design')

const normalTags = computed<TagRow[]>(() => workspace.tags.filter(tag => tag.type !== 'status') as TagRow[])
const statusTags = computed<TagRow[]>(() => workspace.tags.filter(tag => tag.type === 'status') as TagRow[])

function openNew(type: string) {
  editingId.value = ''
  dialogType.value = type
  dialogOpen.value = true
}

function openEdit(tag: Tag) {
  editingId.value = tag.id
  dialogType.value = tag.type === 'status' ? 'status' : 'normal'
  dialogOpen.value = true
}

async function deleteTag(tag: Tag) {
  const ok = await ui.confirm({
    title: '删除标签',
    message: `删除「${tag.name}」并解除所有页面的关联，页面本身不受影响。`,
    okText: '删除',
    danger: true
  })
  if (!ok) return
  try {
    const res = await api.del<{ ok: true; state: StatePayload }>(`/api/tags/${tag.id}`)
    session.applyState(res.state)
    ui.toast('标签已删除', 'ok')
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '删除失败', 'err')
  }
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>标签管理</h1>
        <div class="sub">标签跨项目共用；状态标签每个页面最多挂 1 个</div>
      </div>
      <div v-if="canWrite" class="actions">
        <button class="btn" type="button" @click="openNew('normal')">
          <AppIcon name="plus" /><span>普通标签</span>
        </button>
        <button class="btn" type="button" @click="openNew('status')">
          <AppIcon name="plus" /><span>状态标签</span>
        </button>
      </div>
    </div>

    <div class="section-head"><h2>普通标签</h2><span class="cnt">{{ normalTags.length }}</span><span class="line"></span></div>
    <table v-if="normalTags.length" class="table">
      <thead><tr><th>标签</th><th>色值</th><th>使用</th><th></th></tr></thead>
      <tbody>
        <tr v-for="tag in normalTags" :key="tag.id">
          <td>
            <span class="tag"><span class="d" :style="{ background: tag.color }"></span>{{ tag.name }}</span>
          </td>
          <td class="muted" style="font-family: ui-monospace, monospace; font-size: 11px">{{ tag.color }}</td>
          <td>{{ tag.count }} 个页面</td>
          <td>
            <div class="row-actions">
              <template v-if="canWrite">
                <button class="btn sm" type="button" @click="openEdit(tag)">编辑</button>
                <button class="btn sm danger" type="button" @click="deleteTag(tag)">删除</button>
              </template>
              <span v-else class="muted">只读</span>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
    <div v-else class="empty-box" style="padding: 34px">
      <h3>暂无普通标签</h3>
      <p>普通标签可用于类型、主题、来源等自由维度。</p>
    </div>

    <div class="section-head"><h2>状态标签</h2><span class="cnt">{{ statusTags.length }}</span><span class="line"></span></div>
    <table v-if="statusTags.length" class="table">
      <thead><tr><th>标签</th><th>色值</th><th>使用</th><th></th></tr></thead>
      <tbody>
        <tr v-for="tag in statusTags" :key="tag.id">
          <td>
            <span class="tag"><span class="d" :style="{ background: tag.color }"></span>{{ tag.name }}</span>
          </td>
          <td class="muted" style="font-family: ui-monospace, monospace; font-size: 11px">{{ tag.color }}</td>
          <td>{{ tag.count }} 个页面</td>
          <td>
            <div class="row-actions">
              <template v-if="canWrite">
                <button class="btn sm" type="button" @click="openEdit(tag)">编辑</button>
                <button class="btn sm danger" type="button" @click="deleteTag(tag)">删除</button>
              </template>
              <span v-else class="muted">只读</span>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
    <div v-else class="empty-box" style="padding: 34px">
      <h3>暂无状态标签</h3>
      <p>状态标签用于「已交付 / 废弃」等生命周期标记。</p>
    </div>

    <TagDialog :open="dialogOpen" :tag-id="editingId" :type="dialogType" @close="dialogOpen = false" />
  </div>
</template>
