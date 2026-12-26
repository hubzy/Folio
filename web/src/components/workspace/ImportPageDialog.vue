<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { PageState, StatePayload } from '@/api/types'
import { ApiError, api } from '@/api/client'
import { STATE_LABEL } from '@/components/admin/format'
import AppIcon from '@/components/base/AppIcon.vue'
import ModalDialog from '@/components/base/ModalDialog.vue'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'
import { useWorkspaceStore } from '@/stores/workspace'

interface CreatePageResponse {
  ok: true
  mode: 'page' | 'version'
  page: { id: string }
  revision: { n: number }
  state: StatePayload
}

interface FetchUrlResponse {
  ok: true
  html: string
  finalUrl: string
}

interface DuplicateExisting {
  id: string
  title: string
  currentRev: number
}

const props = withDefaults(
  defineProps<{
    open: boolean
    projectId: string
    groupId?: string
    html?: string
    title?: string
  }>(),
  { groupId: '', html: '', title: '' }
)

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'created', id: string): void
}>()

const session = useSessionStore()
const ui = useUiStore()
const workspace = useWorkspaceStore()

const groups = computed(() => workspace.groupsOfProject(props.projectId))

const groupId = ref('')
const title = ref('')
const html = ref('')
const pageState = ref<PageState>('ready')
const note = ref('')
const tags = ref<string[]>([])
const url = ref('')
const fileName = ref('')
const fetching = ref(false)
const busy = ref(false)
const dragging = ref(false)
const collision = ref<DuplicateExisting | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)

function guessTitle(text: string): string {
  const match = text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  if (match) return match[1].trim().slice(0, 80)
  const heading = text.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)
  if (heading) return heading[1].replace(/<[^>]+>/g, '').trim().slice(0, 80)
  return ''
}

function reset() {
  const list = groups.value
  groupId.value =
    props.groupId && list.some(group => group.id === props.groupId)
      ? props.groupId
      : list.find(group => group.isDefault)?.id || list[0]?.id || ''
  title.value = props.title
  html.value = props.html
  pageState.value = 'ready'
  note.value = ''
  tags.value = []
  url.value = ''
  fileName.value = ''
  fetching.value = false
  busy.value = false
  dragging.value = false
  collision.value = null
}

watch(
  () => props.open,
  open => {
    if (open) reset()
  }
)

function toggleTag(id: string, type: string) {
  const index = tags.value.indexOf(id)
  if (index >= 0) {
    tags.value = tags.value.filter(tag => tag !== id)
    return
  }
  if (type === 'status') {
    const statusIds = workspace.tags.filter(tag => tag.type === 'status').map(tag => tag.id)
    tags.value = tags.value.filter(tag => !statusIds.includes(tag))
  }
  tags.value = [...tags.value, id]
}

async function fetchUrl() {
  const target = url.value.trim()
  if (!target) {
    ui.toast('请输入要抓取的 URL', 'err')
    return
  }
  fetching.value = true
  try {
    const res = await api.post<FetchUrlResponse>('/api/fetch-url', { url: target })
    html.value = res.html
    if (!title.value.trim()) title.value = guessTitle(res.html)
    ui.toast('已抓取页面内容', 'ok')
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '抓取失败', 'err')
  } finally {
    fetching.value = false
  }
}

function pickFile() {
  fileInput.value?.click()
}

async function readFile(file: File) {
  if (file.size > 8 * 1024 * 1024) {
    ui.toast('文件超过 8MB，请压缩或拆页', 'err')
    return
  }
  const text = await file.text()
  html.value = text
  fileName.value = file.name
  if (!title.value.trim()) {
    title.value = guessTitle(text) || file.name.replace(/\.html?$/i, '')
  }
}

async function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  await readFile(file)
  input.value = ''
}

async function onDrop(event: DragEvent) {
  dragging.value = false
  const file = [...(event.dataTransfer?.files || [])].find(item => /\.html?$/i.test(item.name))
  if (!file) {
    ui.toast('只支持 .html / .htm 文件', 'err')
    return
  }
  await readFile(file)
}

async function submit(strategy?: 'version' | 'newpage') {
  if (busy.value) return
  if (!html.value.trim()) {
    ui.toast('请粘贴或选择 HTML 内容', 'err')
    return
  }
  const body: Record<string, unknown> = {
    projectId: props.projectId,
    groupId: groupId.value,
    title: title.value.trim(),
    html: html.value,
    state: pageState.value,
    note: note.value,
    tags: tags.value
  }
  if (strategy) body.strategy = strategy
  busy.value = true
  try {
    const res = await api.post<CreatePageResponse>('/api/pages', body)
    session.applyState(res.state)
    ui.toast(res.mode === 'version' ? `已追加为新版本 v${res.revision.n}` : '页面已入库', 'ok')
    emit('created', res.page.id)
  } catch (err) {
    if (err instanceof ApiError && err.status === 409) {
      const data = err.data as { code?: string; existing?: DuplicateExisting } | null
      if (data?.code === 'DUPLICATE_TITLE' && data.existing) {
        collision.value = data.existing
        return
      }
    }
    ui.toast(err instanceof Error ? err.message : '入库失败', 'err')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <ModalDialog :open="open" title="导入 HTML 页面" width="560px" @close="emit('close')">
    <div
      @dragenter.prevent="dragging = true"
      @dragover.prevent
      @dragleave="dragging = false"
      @drop.prevent="onDrop"
    >
      <div class="form-row">
        <div class="field">
          <label>项目</label>
          <input :value="workspace.projectById(projectId)?.name || ''" disabled />
        </div>
        <div class="field">
          <label>分组</label>
          <select v-model="groupId">
            <option v-for="group in groups" :key="group.id" :value="group.id">{{ group.name }}</option>
          </select>
        </div>
      </div>
      <div class="field">
        <label>标题</label>
        <input v-model="title" placeholder="留空则从 <title> / <h1> 自动提取" />
      </div>
      <div class="field">
        <label>从 URL 抓取</label>
        <div style="display: flex; gap: 8px">
          <input v-model="url" placeholder="https://example.com/page.html" style="flex: 1" />
          <button class="btn sm" type="button" :disabled="fetching" @click="fetchUrl">
            {{ fetching ? '抓取中…' : '抓取' }}
          </button>
        </div>
        <div class="help">由服务端请求该地址并读取 HTML，适合从静态站点或内网页面入库。</div>
      </div>
      <div class="field">
        <label>HTML 内容</label>
        <div :class="{ 'drop-active': dragging }" style="border-radius: 7px">
          <textarea
            v-model="html"
            style="min-height: 190px; font-family: ui-monospace, 'Cascadia Code', monospace; font-size: 11px"
            placeholder="粘贴完整 HTML，或点击下方选择一个 .html 文件，也可以直接把文件拖到这里"
          ></textarea>
        </div>
        <div style="display: flex; align-items: center; gap: 8px; margin-top: 7px">
          <button class="btn sm" type="button" @click="pickFile"><AppIcon name="upload" /><span>选择 HTML 文件</span></button>
          <span style="font-size: 11px; color: #8a94a3">{{ fileName }}</span>
          <input ref="fileInput" type="file" accept=".html,.htm,text/html" style="display: none" @change="onFileChange" />
          <span style="margin-left: auto; font-size: 10.5px; color: #aab3c0">单文件上限 8MB · 支持拖拽</span>
        </div>
      </div>
      <div class="field">
        <label>状态</label>
        <select v-model="pageState">
          <option v-for="(label, value) in STATE_LABEL" :key="value" :value="value">{{ label }}</option>
        </select>
        <div class="help">入库后可在页面信息中按流转规则调整。</div>
      </div>
      <div class="field">
        <label>标签</label>
        <div class="tag-picker">
          <button
            v-for="tag in workspace.tags"
            :key="tag.id"
            class="tag-opt"
            :class="{ on: tags.includes(tag.id) }"
            type="button"
            @click="toggleTag(tag.id, tag.type)"
          >
            <span class="d" :style="{ background: tag.color }"></span>{{ tag.name }}
          </button>
          <span v-if="!workspace.tags.length" style="font-size: 11px; color: #aab3c0">暂无标签</span>
        </div>
      </div>
      <div class="form-row">
        <div class="field"><label>版本说明</label><input v-model="note" placeholder="初始版本" /></div>
      </div>
      <div v-if="collision">
        <div class="collision-box">
          同项目同分组下已存在同名页面「{{ collision.title }}」（当前 v{{ collision.currentRev }}）。<br />
          你要把它作为新版本追加，还是保留为两个独立页面？
          <div class="collision-actions">
            <button class="btn primary" type="button" :disabled="busy" @click="submit('version')">
              新建版本 v{{ collision.currentRev + 1 }}
            </button>
            <button class="btn" type="button" :disabled="busy" @click="submit('newpage')">作为新页面</button>
          </div>
        </div>
      </div>
    </div>
    <template #footer>
      <button class="btn" type="button" @click="emit('close')">取消</button>
      <button class="btn primary" type="button" :disabled="busy" @click="submit()">入库</button>
    </template>
  </ModalDialog>
</template>
