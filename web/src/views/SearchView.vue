<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '@/components/base/AppIcon.vue'
import ProjectCard from '@/components/projects/ProjectCard.vue'
import ProjectCover from '@/components/projects/ProjectCover.vue'
import { api } from '@/api/client'
import { useWorkspaceStore } from '@/stores/workspace'
import { esc, fmtBytes, fmtDate, kindLabel, stateLabel } from '@/components/admin/format'
import type { Project, Tag } from '@/api/types'

interface SearchProject extends Project {
  categoryName?: string
  score: number
  matchedBy: 'name' | 'category'
}

interface SearchItem {
  id: string
  title: string
  projectId: string
  projectName: string
  groupName: string
  kind?: string
  state: string
  currentRev: number
  updatedAt: string
  viewportW: number
  viewportH: number
  bytes: number
  tags?: string[]
  score: number
  snippet: string
}

interface SearchResponse {
  total: number
  projects?: SearchProject[]
  items: SearchItem[]
}

const route = useRoute()
const router = useRouter()
const workspace = useWorkspaceStore()

const q = computed(() => {
  const raw = route.query.q
  return Array.isArray(raw) ? String(raw[0] || '') : String(raw || '')
})

const input = ref('')
const projects = ref<SearchProject[]>([])
const items = ref<SearchItem[]>([])
const total = ref(0)
const loading = ref(false)
const error = ref('')

watch(
  q,
  value => {
    input.value = value
    void load(value)
  },
  { immediate: true }
)

async function load(keyword: string) {
  error.value = ''
  if (!keyword) {
    projects.value = []
    items.value = []
    total.value = 0
    loading.value = false
    return
  }
  loading.value = true
  try {
    const data = await api.get<SearchResponse>('/api/search', { q: keyword })
    projects.value = data.projects || []
    items.value = data.items || []
    total.value = data.total ?? projects.value.length + items.value.length
  } catch (err) {
    projects.value = []
    items.value = []
    total.value = 0
    error.value = err instanceof Error ? err.message : '搜索失败'
  } finally {
    loading.value = false
  }
}

function submit() {
  const value = input.value.trim()
  if (value === q.value) {
    void load(q.value)
    return
  }
  router.push({ name: 'search', query: value ? { q: value } : {} })
}

function projectPath(project: SearchProject): string {
  const parts: string[] = []
  if (project.categoryName) parts.push(project.categoryName)
  else parts.push(project.status === 'archived' ? '归档' : '未归类')
  parts.push(project.name)
  return parts.join(' / ')
}

function openPage(item: SearchItem) {
  router.push(`/project/${item.projectId}/canvas?page=${item.id}`)
}

function pageHref(item: SearchItem) {
  return router.resolve({ name: 'project-canvas', params: { id: item.projectId }, query: { page: item.id } }).href
}

function tagsOf(item: SearchItem) {
  return (item.tags || [])
    .map(id => workspace.tags.find(tag => tag.id === id))
    .filter((tag): tag is Tag => Boolean(tag))
}

function highlight(text: string, keyword: string): string {
  if (!text) return ''
  if (!keyword) return esc(text)
  const lower = String(text).toLowerCase()
  const needle = keyword.toLowerCase()
  let index = lower.indexOf(needle)
  if (index < 0) return esc(text)
  let out = ''
  let cursor = 0
  while (index >= 0) {
    out += esc(text.slice(cursor, index)) + '<mark>' + esc(text.slice(index, index + keyword.length)) + '</mark>'
    cursor = index + keyword.length
    index = lower.indexOf(needle, cursor)
  }
  return out + esc(text.slice(cursor))
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>搜索</h1>
        <div class="sub">标题、项目名、文件夹名与 HTML 正文全文检索</div>
      </div>
    </div>

    <div class="searchbox" style="width: 100%; max-width: 520px; margin-bottom: 18px">
      <AppIcon name="search" />
      <input id="pageSearchInput" v-model="input" placeholder="输入关键词，例如：深西流向占比 / 询报价" @keydown.enter="submit" />
    </div>

    <div v-if="loading" class="loading-center"><span class="spinner"></span>正在检索…</div>
    <div v-else-if="error" class="empty-box">
      <h3>搜索失败</h3>
      <p>{{ error }}</p>
    </div>
    <div v-else-if="!q" class="empty-box">
      <h3>输入关键词开始搜索</h3>
      <p>支持中文正文、标题、项目名与文件夹名。例如「深西」「询报价」「时效看板」。</p>
    </div>
    <div v-else-if="!projects.length && !items.length" class="empty-box">
      <h3>没有匹配的结果</h3>
      <p>换个关键词，或检查页面是否在回收站（回收站里的页面不参与搜索）。</p>
    </div>
    <template v-else>
      <div class="search-summary">找到 <b>{{ total }}</b> 个结果 · 关键词「{{ q }}」</div>

      <template v-if="projects.length">
        <div class="search-sec-title"><AppIcon name="layers" /><span>项目</span><span class="cnt">{{ projects.length }}</span></div>
        <div class="project-grid">
          <ProjectCard
            v-for="project in projects"
            :key="project.id"
            :project="project"
            :path="projectPath(project)"
          />
        </div>
      </template>

      <template v-if="items.length">
        <div class="search-sec-title" :class="{ 'with-gap': projects.length }">
          <AppIcon name="grid" /><span>页面</span><span class="cnt">{{ items.length }}</span>
        </div>
        <div class="page-grid">
          <article v-for="item in items" :key="item.id" class="page-card search-page-card">
            <a
              class="pc-open"
              :href="pageHref(item)"
              :title="`打开「${item.title}」`"
              @click.prevent="openPage(item)"
            ></a>
            <div class="thumb">
              <ProjectCover :page="item" />
              <span v-if="item.kind" class="kind-badge">{{ kindLabel(item.kind) }}</span>
              <span class="v-badge">v{{ item.currentRev }}</span>
            </div>
            <div class="body">
              <div class="title" :title="item.title" v-html="highlight(item.title, q)"></div>
              <div class="snip" v-html="highlight(item.snippet || '', q)"></div>
              <div class="meta search-card-loc" :title="`${item.projectName} / ${item.groupName}`">
                <span class="loc-proj">{{ item.projectName }}</span>
                <template v-if="item.groupName">
                  <span class="sep">/</span>
                  <span class="loc-group">{{ item.groupName }}</span>
                </template>
              </div>
              <div class="meta">
                <span class="state" :class="item.state">{{ stateLabel(item.state) }}</span>
                <span>{{ fmtBytes(item.bytes) }}</span>
                <span style="margin-left: auto">{{ fmtDate(item.updatedAt) }}</span>
              </div>
              <div v-if="tagsOf(item).length" class="tags">
                <span v-for="tag in tagsOf(item)" :key="tag.id" class="tag">
                  <span class="d" :style="{ background: tag.color }"></span>{{ tag.name }}
                </span>
              </div>
            </div>
          </article>
        </div>
      </template>
    </template>
  </div>
</template>
