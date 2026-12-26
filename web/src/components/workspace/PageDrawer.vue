<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { PageItem, PageState, StatePayload } from '@/api/types'
import { api } from '@/api/client'
import { fmtBytes, fmtDate, stateLabel } from '@/components/admin/format'
import AppIcon from '@/components/base/AppIcon.vue'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'
import { useWorkspaceStore } from '@/stores/workspace'

interface Revision {
  n: number
  bytes: number
  hash: string
  note?: string
  actor?: string
  restoredFrom?: number
  createdAt: string
}

interface PageDetail {
  page: PageItem & { tags?: string[] }
  revs: Revision[]
  tags: string[]
  project: { id: string; name: string; status: string } | null
  group: { id: string; name: string } | null
  shareCount: number
}

interface SharePageDetail {
  page: PageItem & { tags?: string[] }
  revisions: Revision[]
}

interface InsightStats {
  bytes: number
  viewportW: number
  viewportH: number
  styleBlocks: number
  inlineStyleAttrs: number
  scriptBlocks: number
  images: number
  tables: number
  cssVars: number
  hexColors: number
}

interface InsightTokens {
  colors: string[]
  fonts: string[]
  cssVars: string[]
}

interface Insights {
  stats: InsightStats
  tokens: InsightTokens
  hints: { level: string; text: string }[]
}

const props = defineProps<{
  pageId: string
  archived: boolean
  width: number
  shareToken?: string
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'deleted', id: string): void
  (e: 'share', id: string): void
  (e: 'update:width', width: number): void
  /** 版本「查看」：通知父级让画布卡片同步显示该版本（null 表示回到当前版本） */
  (e: 'view-rev', rev: number | null): void
}>()

const STATES: PageState[] = ['draft', 'ready', 'delivered', 'deprecated']
const KIND_LABEL: Record<string, string> = {
  board: '看板',
  form: '表单',
  list: '列表',
  detail: '详情',
  doc: '文档',
  other: '其他'
}
const FLOW: Record<PageState, PageState[]> = {
  draft: ['draft', 'ready'],
  ready: ['ready', 'draft', 'delivered', 'deprecated'],
  delivered: ['delivered', 'deprecated'],
  deprecated: ['deprecated', 'draft']
}
const FLOW_HINT: Record<PageState, string> = {
  draft: '草稿可转为「就绪」',
  ready: '就绪可转回「草稿」，或标记为「已交付」「废弃」',
  delivered: '已交付仅可标记为「废弃」',
  deprecated: '废弃可通过转回「草稿」重新启用'
}
const session = useSessionStore()
const ui = useUiStore()
const workspace = useWorkspaceStore()

const isShare = computed(() => Boolean(props.shareToken))
const canWrite = computed(() => Boolean(session.caps?.canWrite) && ui.mode === 'design' && !props.archived && !isShare.value)
const canCreateShare = computed(
  () => Boolean(session.caps?.canCreateShare) && ui.mode === 'design' && !props.archived && !isShare.value
)
const canInspect = computed(() => Boolean(session.caps?.canInspect) && ui.mode === 'dev' && !isShare.value)

const detail = ref<PageDetail | null>(null)
const loading = ref(true)
const error = ref('')
const tab = ref<'versions' | 'dev'>('versions')

const page = computed(() => detail.value?.page || null)
const revs = computed(() => [...(detail.value?.revs || [])].sort((a, b) => b.n - a.n))
const groups = computed(() => (page.value ? workspace.groupsOfProject(page.value.projectId) : []))

const deleting = ref(false)

const allowedStates = computed<PageState[]>(() => (page.value ? FLOW[page.value.state] || [page.value.state] : []))

const insights = ref<Insights | null>(null)
const insightsLoading = ref(false)
const insightsError = ref('')

function initForm() {
  const current = detail.value?.page
  if (!current) return
}

function previewSrc(rev?: number) {
  if (!page.value) return ''
  if (props.shareToken) {
    return `/s/${encodeURIComponent(props.shareToken)}/${page.value.id}?embed=1${rev ? `&rev=${rev}` : ''}`
  }
  return `/view/${page.value.id}?rev=${rev ?? page.value.currentRev}`
}

const fullHref = computed(() => previewSrc())

/** 版本列表「查看」：在抽屉内嵌预览区直接显示该版本，不新开页面 */
const viewRev = ref<number | null>(null)
const drawerSrc = computed(() => {
  if (!page.value) return ''
  const rev = viewRev.value ?? page.value.currentRev
  if (props.shareToken) {
    return `/s/${encodeURIComponent(props.shareToken)}/${page.value.id}?embed=1${viewRev.value ? `&rev=${viewRev.value}` : ''}`
  }
  return `/view/${page.value.id}?rev=${rev}`
})
watch(() => props.pageId, () => { viewRev.value = null })

function sharePageDetail(data: SharePageDetail): PageDetail {
  const current = data.page
  const project = workspace.projectById(current.projectId)
  const group = workspace.groups.find(item => item.id === current.groupId)
  return {
    page: current,
    // 旧版分享抽屉不暴露版本列表（显示「还没有版本」），保持只读最小暴露面
    revs: [],
    tags: current.tags || [],
    project: project ? { id: project.id, name: project.name, status: project.status } : null,
    group: group ? { id: group.id, name: group.name } : null,
    shareCount: 0
  }
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    if (props.shareToken) {
      const data = await api.get<SharePageDetail>(
        `/api/share/${encodeURIComponent(props.shareToken)}/pages/${props.pageId}`
      )
      if (data.page.id !== props.pageId) return
      detail.value = sharePageDetail(data)
    } else {
      const data = await api.get<PageDetail>(`/api/pages/${props.pageId}`)
      if (data.page.id !== props.pageId) return
      detail.value = data
    }
    initForm()
    if (tab.value === 'dev' && canInspect.value) await loadInsights()
  } catch (err) {
    detail.value = null
    error.value = err instanceof Error ? err.message : '加载失败'
  } finally {
    loading.value = false
  }
}

async function loadInsights() {
  insightsLoading.value = true
  insightsError.value = ''
  try {
    insights.value = await api.get<Insights>(`/api/pages/${props.pageId}/insights`)
  } catch (err) {
    insights.value = null
    insightsError.value = err instanceof Error ? err.message : '无法读取'
  } finally {
    insightsLoading.value = false
  }
}

watch(
  () => props.pageId,
  () => {
    tab.value = 'versions'
    detail.value = null
    insights.value = null
    void load()
  },
  { immediate: true }
)

watch(canInspect, value => {
  if (!value && tab.value === 'dev') tab.value = 'versions'
})

// 其它入口（页面操作弹窗等）修改页面后，workspace 中的 updatedAt 会变化，这里同步刷新抽屉
const workspacePage = computed(() => workspace.pages.find(item => item.id === props.pageId))
watch(
  () => workspacePage.value?.updatedAt,
  (next, prev) => {
    if (!next || !prev || next === prev || deleting.value) return
    void load()
  }
)

function selectTab(next: 'versions' | 'dev') {
  tab.value = next
  if (next === 'dev' && !insights.value) void loadInsights()
}

/** 版本查看：抽屉内嵌预览切换 + 通知画布卡片同步显示 */
function onViewRev(n: number) {
  const target = n === page.value?.currentRev ? null : n
  viewRev.value = target
  emit('view-rev', target)
}

function preview(rev?: number) {
  if (!page.value) return
  const src = previewSrc(rev)
  const win = window.open(src, '_blank')
  if (!win) location.href = src
}

async function download(rev?: number) {
  if (!page.value) return
  if (props.shareToken) {
    const n = rev ?? page.value.currentRev
    try {
      const res = await fetch(previewSrc(rev))
      if (!res.ok) throw new Error('下载失败')
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${page.value.title.replace(/[\\/:*?"<>|]/g, '_')}-v${n}.html`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      ui.toast(err instanceof Error ? err.message : '下载失败', 'err')
    }
    return
  }
  window.open(`/raw/${page.value.id}?rev=${rev ?? page.value.currentRev}`, '_blank')
}



async function removePage() {
  if (!page.value || !canWrite.value || deleting.value) return
  const target = page.value
  const ok = await ui.confirm({
    title: '移入回收站',
    message: `「${target.title}」将移入回收站，30 天内可恢复。`,
    okText: '移入回收站',
    danger: true
  })
  if (!ok) return
  deleting.value = true
  try {
    const res = await api.del<{ ok: true; state: StatePayload }>(`/api/pages/${target.id}`)
    session.applyState(res.state)
    ui.toast('已移入回收站')
    emit('deleted', target.id)
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '删除失败', 'err')
  } finally {
    deleting.value = false
  }
}

async function restoreRevision(n: number) {
  if (!page.value || !canWrite.value) return
  const target = page.value
  const ok = await ui.confirm({
    title: `回滚到 v${n}`,
    message: `将把 v${n} 的内容存为新版本 v${target.currentRev + 1}，历史版本全部保留。`,
    okText: '回滚'
  })
  if (!ok) return
  try {
    const res = await api.post<{ ok: true; revision: Revision; state: StatePayload }>(
      `/api/pages/${target.id}/revisions/${n}/restore`
    )
    session.applyState(res.state)
    ui.toast(`已回滚，生成 v${res.revision.n}`, 'ok')
    await load()
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '回滚失败', 'err')
  }
}

let lastWidth = props.width
function startResize(event: PointerEvent) {
  if (event.button !== 0) return
  event.preventDefault()
  const startX = event.clientX
  const startWidth = props.width
  document.body.classList.add('resizing')
  const move = (ev: PointerEvent) => {
    const next = Math.round(Math.min(620, Math.max(340, startWidth + (startX - ev.clientX))))
    lastWidth = next
    emit('update:width', next)
  }
  const up = () => {
    document.body.classList.remove('resizing')
    localStorage.setItem('ah.size.dock', String(lastWidth))
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (document.body.classList.contains('modal-open')) return
  emit('close')
}

onMounted(() => {
  document.body.classList.add('dock-open')
  window.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => {
  document.body.classList.remove('dock-open')
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <aside class="drawer dock" :style="{ width: `${width}px` }">
    <div v-if="loading && !detail" class="drawer-body">
      <div class="loading-center"><span class="spinner"></span>载入页面…</div>
    </div>

    <template v-else-if="error">
      <div class="drawer-head">
        <div class="top">
          <h2>加载失败</h2>
          <button class="icon-btn" type="button" title="关闭" @click="emit('close')"><AppIcon name="close" /></button>
        </div>
      </div>
      <div class="drawer-body">
        <div class="empty-box">
          <h3>{{ error }}</h3>
        </div>
      </div>
    </template>

    <template v-else-if="page">
      <div class="drawer-head">
        <div class="top">
          <h2>{{ page.title }}</h2>
          <button class="icon-btn" type="button" title="关闭" @click="emit('close')"><AppIcon name="close" /></button>
        </div>
        <div class="sub">
          <span>{{ detail?.project?.name || '' }} / {{ detail?.group?.name || '' }}</span>
          <span class="rev-chip">v{{ page.currentRev }}</span>
          <span class="state" :class="page.state">{{ stateLabel(page.state) }}</span>
          <span>{{ fmtBytes(page.bytes) }}</span>
        </div>
        <div class="actions">
          <button class="btn sm" type="button" @click="preview()"><AppIcon name="external" /><span>打开预览</span></button>
          <button v-if="!isShare" class="btn sm" type="button" @click="download()"><AppIcon name="download" /><span>下载</span></button>
          <button v-if="canWrite" class="btn sm danger" type="button" :disabled="deleting" @click="removePage">
            <AppIcon name="trash" /><span>删除</span>
          </button>
        </div>
      </div>

      <div class="drawer-preview">
        <iframe
          sandbox="allow-scripts"
          :src="drawerSrc"
          :style="{
            width: `${page.viewportW || 1440}px`,
            height: `${page.viewportH || 900}px`,
            transform: `scale(${(360 / (page.viewportW || 1440)).toFixed(4)})`
          }"
        ></iframe>
        <span v-if="viewRev && viewRev !== page.currentRev" class="rev-viewing">正在查看 v{{ viewRev }}</span>
        <a class="open-link" :href="drawerSrc" target="_blank"><AppIcon name="external" />全屏</a>
      </div>

      <div class="drawer-tabs">
        <button type="button" :class="{ on: tab === 'versions' }" @click="selectTab('versions')">
          版本 {{ revs.length }}
        </button>
        <button v-if="canInspect" type="button" :class="{ on: tab === 'dev' }" @click="selectTab('dev')">开发</button>
      </div>

      <div class="drawer-body">
        <template v-if="tab === 'versions'">
          <div v-if="!revs.length" class="empty-box"><h3>还没有版本</h3></div>
          <template v-else>
            <div class="rev-list">
              <div v-for="rev in revs" :key="rev.n" class="rev-item" :class="{ current: rev.n === page.currentRev }">
                <div class="rt">
                  <span class="rv">v{{ rev.n }}</span>
                  <span class="note">{{ rev.note || '' }}</span>
                  <span v-if="rev.n === page.currentRev" class="rev-badge">当前</span>
                  <span v-if="rev.restoredFrom" class="rev-badge restore">来自 v{{ rev.restoredFrom }}</span>
                </div>
                <div class="rmeta">
                  <span>{{ fmtDate(rev.createdAt, true) }}</span>
                  <span>{{ fmtBytes(rev.bytes) }}</span>
                  <span style="font-family: ui-monospace, monospace">{{ (rev.hash || '').slice(0, 8) }}</span>
                </div>
                <div class="racts">
                  <button class="btn sm" type="button" @click="onViewRev(rev.n)">查看</button>
                  <button class="btn sm" type="button" @click="download(rev.n)">下载</button>
                  <button v-if="canWrite" class="btn sm" type="button" @click="restoreRevision(rev.n)">
                    回滚到此版本
                  </button>
                </div>
              </div>
            </div>
            <div style="font-size: 11px; color: #8a94a3; line-height: 1.8; margin-top: 10px">
              版本不可变；回滚不会删除历史，而是把旧内容存为新版本。版本号在页面内唯一，不跳号。
            </div>
          </template>
        </template>

        
        <template v-else-if="tab === 'dev'">
          <div v-if="insightsLoading" class="loading-center"><span class="spinner"></span>读取样式统计…</div>
          <div v-else-if="insightsError" class="empty-box"><h3>无法读取</h3><p>{{ insightsError }}</p></div>
          <template v-else-if="insights">
            <div class="panel-block">
              <h4><AppIcon name="code" />开发模式</h4>
              <div style="font-size: 11.5px; color: #5b6776; line-height: 1.8">
                开发角色可查看页面结构与样式检查结果。
              </div>
            </div>
            <div class="panel-block">
              <h4>结构统计</h4>
              <div class="kv-line"><span>文件大小</span><span>{{ fmtBytes(insights.stats.bytes) }}</span></div>
              <div class="kv-line"><span>视口</span><span>{{ insights.stats.viewportW }} × {{ insights.stats.viewportH }}</span></div>
              <div class="kv-line"><span>&lt;style&gt; 块</span><span>{{ insights.stats.styleBlocks }}</span></div>
              <div class="kv-line"><span>内联 style</span><span>{{ insights.stats.inlineStyleAttrs }} 处</span></div>
              <div class="kv-line"><span>脚本</span><span>{{ insights.stats.scriptBlocks }} 段</span></div>
              <div class="kv-line"><span>图片 / 表格</span><span>{{ insights.stats.images }} / {{ insights.stats.tables }}</span></div>
              <div class="kv-line"><span>CSS 变量</span><span>{{ insights.stats.cssVars }}</span></div>
              <div class="kv-line"><span>颜色值</span><span>{{ insights.stats.hexColors }} 种</span></div>
            </div>
            <div
              v-if="insights.tokens && (insights.tokens.colors.length || insights.tokens.fonts.length || insights.tokens.cssVars.length)"
              class="panel-block"
            >
              <h4>样式令牌</h4>
              <div v-if="insights.tokens.colors.length" class="token-grid">
                <span v-for="color in insights.tokens.colors" :key="color" class="token-swatch" :title="color">
                  <i :style="{ background: color }"></i>{{ color }}
                </span>
              </div>
              <div v-for="font in insights.tokens.fonts" :key="font" class="kv-line">
                <span>字体</span><span>{{ font }}</span>
              </div>
              <div v-if="insights.tokens.cssVars.length" style="display: flex; flex-wrap: wrap; gap: 5px; margin-top: 8px">
                <span
                  v-for="name in insights.tokens.cssVars"
                  :key="name"
                  class="badge"
                  style="font-family: ui-monospace, monospace"
                >
                  {{ name }}
                </span>
              </div>
            </div>
            <div class="panel-block">
              <h4>Skill 提示与建议</h4>
              <div v-for="(hint, index) in insights.hints" :key="index" class="hint" :class="hint.level">
                <span class="hd"></span><span>{{ hint.text }}</span>
              </div>
            </div>
          </template>
        </template>
      </div>
    </template>

    <div class="dock-resizer" @pointerdown.prevent="startResize"></div>
  </aside>
</template>
