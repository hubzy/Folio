<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import ModalDialog from '@/components/base/ModalDialog.vue'
import { api } from '@/api/client'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'
import { useWorkspaceStore } from '@/stores/workspace'
import { copyText } from '@/components/admin/clipboard'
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

interface CreateShareResponse {
  ok: true
  share: {
    id: string
    token: string
    scope: string
    targetId: string
    expiresAt: string | null
    enabled: boolean | number
    hits: number
    createdAt: string
  }
  url: string
  state: StatePayload
}

const props = withDefaults(
  defineProps<{
    open: boolean
    kind?: 'page' | 'project'
    targetId?: string
    projectId?: string
  }>(),
  { kind: 'page', targetId: '', projectId: '' }
)

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'created', share: ShareRecord): void
}>()

const session = useSessionStore()
const ui = useUiStore()
const workspace = useWorkspaceStore()

const scope = ref<'page' | 'project'>(props.kind)
const target = ref('')
const days = ref(14)
const busy = ref(false)
const created = ref<ShareRecord | null>(null)
const createdUrl = ref('')
const createdDays = ref(0)

const pages = computed(() =>
  workspace.pages.filter(page => !page.trashedAt && (!props.projectId || page.projectId === props.projectId))
)
const projects = computed(() => workspace.projects.filter(project => project.status === 'active'))

const targets = computed(() => {
  if (scope.value === 'page') return pages.value.map(page => ({ id: page.id, title: page.title }))
  return projects.value.map(project => ({ id: project.id, title: project.name }))
})

watch(
  () => props.open,
  open => {
    if (!open) return
    scope.value = props.kind
    const list = scope.value === 'page' ? pages.value : projects.value
    target.value = props.targetId && list.some(item => item.id === props.targetId) ? props.targetId : list[0]?.id || ''
    days.value = 14
    created.value = null
    createdUrl.value = ''
    createdDays.value = 0
    busy.value = false
  },
  { immediate: true }
)

watch(scope, () => {
  if (!targets.value.some(item => item.id === target.value)) target.value = targets.value[0]?.id || ''
})

function copyCreated() {
  void copyText(createdUrl.value)
}

async function submit() {
  if (!target.value) {
    ui.toast('请选择分享对象', 'err')
    return
  }
  busy.value = true
  try {
    const res = await api.post<CreateShareResponse>('/api/shares', {
      scope: scope.value,
      targetId: target.value,
      expiresDays: days.value
    })
    session.applyState(res.state)
    const absolute = location.origin + res.url
    createdUrl.value = absolute
    createdDays.value = days.value
    created.value = {
      ...res.share,
      targetTitle: targets.value.find(item => item.id === target.value)?.title || '',
      state: 'active',
      url: res.url
    }
    ui.toast('分享链接已生成', 'ok')
    emit('created', created.value)
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '创建分享失败', 'err')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <ModalDialog :open="open" title="创建只读分享" width="500px" @close="emit('close')">
    <div class="field">
      <label>分享范围</label>
      <select v-model="scope">
        <option value="page">单页预览（preview）</option>
        <option value="project">项目浏览（browse）</option>
      </select>
      <div class="help">preview 只渲染单页，无导航；browse 可翻看项目内其他页面。</div>
    </div>
    <div class="field">
      <label>分享对象</label>
      <select v-model="target">
        <option v-for="item in targets" :key="item.id" :value="item.id">{{ item.title }}</option>
        <option v-if="!targets.length" value="">暂无可分享对象</option>
      </select>
    </div>
    <div class="field">
      <label>有效期</label>
      <select v-model.number="days">
        <option :value="7">7 天</option>
        <option :value="14">14 天（默认）</option>
        <option :value="30">30 天</option>
        <option :value="0">永久</option>
      </select>
    </div>
    <div v-if="created">
      <div class="invite-box" style="margin-top: 6px">
        只读链接已生成，免登录访问：<div style="margin-top: 6px"><code>{{ createdUrl }}</code></div>
        <div style="color: #8a94a3; margin-top: 5px">
          {{ createdDays ? createdDays + ' 天后失效' : '永久有效' }} · 可随时在分享管理中吊销或换 token
        </div>
      </div>
    </div>
    <template #footer>
      <button class="btn" type="button" @click="emit('close')">取消</button>
      <button v-if="created" class="btn primary" type="button" @click="copyCreated">复制链接</button>
      <button v-else class="btn primary" type="button" :disabled="busy" @click="submit">
        {{ busy ? '生成中…' : '生成链接' }}
      </button>
    </template>
  </ModalDialog>
</template>
