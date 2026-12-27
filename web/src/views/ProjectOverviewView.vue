<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '@/components/base/AppIcon.vue'
import ProjectNavRail from '@/components/projects/ProjectNavRail.vue'
import { productWorkflowApi } from '@/api/resources'
import type { ProductWorkflowIndexResponse } from '@/api/types'
import { useWorkspaceStore } from '@/stores/workspace'

const route = useRoute()
const router = useRouter()
const workspace = useWorkspaceStore()
const projectId = computed(() => String(route.params.id || ''))
const project = computed(() => workspace.projectById(projectId.value))
const pages = computed(() => workspace.pagesOfProject(projectId.value))
const groups = computed(() => workspace.groupsOfProject(projectId.value))
const workflow = ref<ProductWorkflowIndexResponse | null>(null)
const workflowLoading = ref(false)
const workflowError = ref(false)
const latestPages = computed(() => pages.value.slice(0, 5))
const artifactCount = computed(() => workflow.value?.manifest?.artifacts.length || 0)
const prototypeCount = computed(() => workflow.value?.manifest?.artifacts.filter(item => item.type === 'prototype').length || 0)
const docCount = computed(() => workflow.value?.manifest?.artifacts.filter(item => item.type !== 'prototype').length || 0)

async function loadWorkflow() {
  if (!projectId.value) return
  workflowLoading.value = true
  workflowError.value = false
  try {
    workflow.value = await productWorkflowApi.index(projectId.value)
  } catch {
    workflowError.value = true
    workflow.value = null
  } finally {
    workflowLoading.value = false
  }
}

function openCanvas(pageId?: string) {
  void router.push({ name: 'project-canvas', params: { id: projectId.value }, query: pageId ? { page: pageId } : {} })
}
function openWorkflow(artifactPath?: string) {
  void router.push({ name: 'project-workflow', params: { id: projectId.value }, query: artifactPath ? { artifact: artifactPath } : {} })
}
function pageStateLabel(state: string) {
  return ({ draft: '草稿', ready: '待交付', delivered: '已交付', deprecated: '已废弃' } as Record<string, string>)[state] || state
}
function updatedLabel(value?: string) {
  if (!value) return '暂无更新记录'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

onMounted(loadWorkflow)
watch(projectId, loadWorkflow)
watch(() => route.query.page, page => {
  if (page) openCanvas(String(page))
}, { immediate: true })
</script>

<template>
  <div v-if="project" class="project-workspace-shell">
    <ProjectNavRail :project-id="project.id" active="overview" />
    <main class="project-overview">
    <section class="project-hero">
      <div class="project-mark" :style="{ background: project.color || '#185fa5' }">{{ project.name.slice(0, 1) }}</div>
      <div class="hero-copy">
        <div class="hero-meta"><span>{{ project.status === 'archived' ? '已归档' : '进行中' }}</span><span v-if="project.starred" class="star">★ 收藏</span><span>{{ project.slug }}</span></div>
        <h1>{{ project.name }}</h1>
        <p>项目空间 · {{ groups.length }} 个分组 · {{ pages.length }} 个画布页面</p>
      </div>
      <button class="hero-open" type="button" @click="openCanvas()"><AppIcon name="chevron" /> 继续项目工作</button>
    </section>

    <section class="stats">
      <button type="button" @click="openWorkflow()"><span>需求与资料</span><strong>{{ docCount }}</strong><small>查看需求文档与决策记录 <AppIcon name="chevron" /></small></button>
      <button type="button" @click="openWorkflow()"><span>原型产物</span><strong>{{ prototypeCount }}</strong><small>集中预览项目原型 <AppIcon name="chevron" /></small></button>
      <button type="button" @click="openCanvas()"><span>画布页面</span><strong>{{ pages.length }}</strong><small>{{ project.pageCount }} 个项目页面 <AppIcon name="chevron" /></small></button>
      <div class="stat-static"><span>工作流阶段</span><strong>{{ workflow?.manifest?.currentPhase || (workflowLoading ? '读取中…' : '尚未开始') }}</strong><small>{{ workflow?.manifest?.updatedAt ? `更新于 ${updatedLabel(workflow.manifest.updatedAt)}` : '需求与原型流程' }}</small></div>
    </section>

    <section class="overview-grid">
      <article class="panel quick-panel">
        <div class="panel-heading"><div><h2>项目工作区</h2><p>按工作目标进入对应区域，产物和页面都会保留在当前项目下。</p></div></div>
        <button class="workspace-link" type="button" @click="openWorkflow()">
          <span class="link-icon blue"><AppIcon name="file" /></span><span class="link-copy"><b>需求</b><small>查看需求拆解、决策记录和原型预览</small></span><AppIcon class="link-arrow" name="chevron" />
        </button>
        <button class="workspace-link" type="button" @click="openCanvas()">
          <span class="link-icon purple"><AppIcon name="layout" /></span><span class="link-copy"><b>页面</b><small>管理页面、分组和交付状态，进入页面编辑</small></span><AppIcon class="link-arrow" name="chevron" />
        </button>
        <div v-if="workflowError" class="workflow-hint">暂时无法读取需求工作区。可以先进入项目画布，或稍后重试。</div>
        <div v-else-if="!workflowLoading && !workflow?.manifest" class="workflow-hint">还没有需求工作流产物。先在 Alma 或 Codex 中调用 <code>/folio</code>，产物登记后会显示在这里。</div>
      </article>

      <article class="panel recent-panel">
        <div class="panel-heading"><div><h2>最近页面</h2><p>从最近更新的页面继续工作</p></div><button class="text-link" type="button" @click="openCanvas()">查看全部 <AppIcon name="chevron" /></button></div>
        <div v-if="latestPages.length" class="recent-list">
          <button v-for="page in latestPages" :key="page.id" class="recent-row" type="button" @click="openCanvas(page.id)">
            <span class="page-icon"><AppIcon name="layout" /></span><span class="recent-copy"><b>{{ page.title }}</b><small>{{ updatedLabel(page.updatedAt) }}</small></span><span class="page-state">{{ pageStateLabel(page.state) }}</span><AppIcon class="row-arrow" name="chevron" />
          </button>
        </div>
        <div v-else class="empty-recent"><AppIcon name="layout" /><b>画布还没有页面</b><span>进入项目画布，创建或导入第一个页面。</span><button class="btn sm" type="button" @click="openCanvas()">打开画布</button></div>
      </article>
    </section>

    <section v-if="workflow?.manifest?.artifacts.length" class="panel artifacts-panel">
      <div class="panel-heading"><div><h2>最近产物</h2><p>{{ workflow.manifest.summary || '需求工作流保存的文档和原型' }}</p></div><button class="text-link" type="button" @click="openWorkflow()">查看全部 {{ artifactCount }} 项 <AppIcon name="chevron" /></button></div>
      <div class="artifact-chips">
        <button v-for="item in workflow.manifest.artifacts.slice(0, 4)" :key="item.id || item.path" type="button" @click="openWorkflow(item.path)"><AppIcon :name="item.type === 'prototype' ? 'layout' : 'file'" /><span><b>{{ item.title }}</b><small>{{ item.type === 'prototype' ? '原型' : item.type === 'decision' ? '决策记录' : '需求文档' }}</small></span><AppIcon name="chevron" /></button>
      </div>
    </section>
    </main>
  </div>
  <main v-else class="missing-project"><div><h1>项目不存在或无权访问</h1><p>从项目列表重新选择一个项目。</p><router-link class="btn primary" to="/all">返回所有项目</router-link></div></main>
</template>

<style scoped>
.project-workspace-shell{min-height:100vh;display:flex;background:#f5f7fa}
.project-overview{max-width:1260px;margin:0 auto;padding:30px 34px 52px;color:#172033}.btn{height:36px;border:1px solid #dce3eb;border-radius:7px;background:white;color:#526174;display:flex;align-items:center;gap:7px;padding:0 12px;font-size:12px;cursor:pointer;text-decoration:none}.btn.primary{background:#215fc3;border-color:#215fc3;color:#fff}.btn.sm{height:31px;margin-top:14px}.project-hero{background:#fff;border:1px solid #e7ebf0;border-radius:12px;padding:25px 27px;display:flex;align-items:center;gap:17px}.project-mark{width:48px;height:48px;border-radius:12px;color:#fff;display:grid;place-items:center;font-size:20px;font-weight:650}.hero-copy{min-width:0;flex:1}.hero-meta{display:flex;align-items:center;gap:10px;color:#8792a1;font-size:10px}.hero-meta>span:first-child{background:#edf7f0;color:#3a8a5c;border-radius:12px;padding:3px 8px}.hero-meta .star{color:#b4811e}.hero-copy h1{font-size:23px;margin:7px 0 4px}.hero-copy p{font-size:12px;color:#8290a0;margin:0}.hero-open{border:0;background:#f3f6fb;color:#45658f;border-radius:7px;height:36px;padding:0 12px;display:flex;align-items:center;gap:7px;cursor:pointer;font-size:12px}.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:16px 0}.stats>button,.stat-static{min-width:0;text-align:left;background:#fff;border:1px solid #e7ebf0;border-radius:10px;padding:16px 18px;color:inherit;display:flex;flex-direction:column;align-items:flex-start;gap:5px}.stats>button{cursor:pointer}.stats>button:hover,.workspace-link:hover,.recent-row:hover,.artifact-chips button:hover{background:#f8faff}.stats span{font-size:11px;color:#8692a2}.stats strong{font-size:23px;line-height:1.25}.stats small{font-size:10px;color:#96a0ae;display:flex;align-items:center;gap:3px;white-space:nowrap}.stats .stat-static strong{font-size:15px;margin:4px 0}.overview-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}.panel{background:#fff;border:1px solid #e7ebf0;border-radius:10px;padding:19px 20px}.panel-heading{display:flex;justify-content:space-between;align-items:center;gap:14px;margin-bottom:13px}.panel-heading h2{font-size:14px;margin:0 0 5px}.panel-heading p{font-size:11px;color:#8994a3;margin:0;line-height:1.5}.workspace-link{width:100%;display:flex;align-items:center;gap:11px;padding:12px 9px;text-align:left;background:white;border:0;border-radius:8px;color:inherit;cursor:pointer}.link-icon,.page-icon{width:34px;height:34px;border-radius:8px;display:grid;place-items:center;flex:none}.link-icon.blue{background:#edf4ff;color:#3972ca}.link-icon.purple{background:#f2efff;color:#7164c2}.link-copy,.recent-copy{min-width:0;flex:1;display:flex;flex-direction:column;gap:4px}.link-copy b,.recent-copy b{font-size:12px;font-weight:600}.link-copy small,.recent-copy small{font-size:10px;color:#8b96a5}.link-arrow,.row-arrow{font-size:11px;color:#a0a9b5}.workflow-hint{margin:10px 8px 0;padding:10px 12px;border-radius:7px;background:#f7f9fc;color:#8a95a4;font-size:10px;line-height:1.6}.workflow-hint code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background:#edf1f6;padding:2px 4px;border-radius:3px}.text-link{display:flex;align-items:center;gap:4px;border:0;background:none;color:#5073ab;font-size:11px;cursor:pointer;white-space:nowrap}.recent-list{display:flex;flex-direction:column}.recent-row{width:100%;display:flex;align-items:center;gap:10px;text-align:left;border:0;border-top:1px solid #f0f2f5;background:white;padding:10px 7px;color:inherit;cursor:pointer}.page-icon{width:29px;height:29px;background:#f0f3f7;color:#718095}.page-state{font-size:9px;color:#7d8da3;background:#f2f5f8;padding:4px 6px;border-radius:4px}.empty-recent{height:185px;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:7px;color:#9aa3b0;font-size:11px}.empty-recent>b{font-size:12px;color:#58677b}.artifacts-panel{margin-top:14px}.artifact-chips{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.artifact-chips button{min-width:0;display:flex;align-items:center;gap:9px;text-align:left;border:1px solid #edf0f4;background:#fff;border-radius:7px;padding:10px;color:#758399;cursor:pointer}.artifact-chips button>span{min-width:0;flex:1;display:flex;flex-direction:column;gap:4px}.artifact-chips b{font-size:11px;color:#344154;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.artifact-chips small{font-size:9px;color:#929cab}.missing-project{min-height:70vh;display:grid;place-items:center;text-align:center;color:#59677a}.missing-project h1{font-size:19px}.missing-project p{font-size:12px;color:#8b96a5;margin-bottom:20px}@media(max-width:850px){.project-overview{padding:20px 16px}.stats{grid-template-columns:repeat(2,minmax(0,1fr))}.overview-grid{grid-template-columns:1fr}.project-hero{align-items:flex-start;flex-wrap:wrap}.hero-open{margin-left:64px}.artifact-chips{grid-template-columns:1fr}}@media(max-width:480px){.stats{grid-template-columns:1fr 1fr}.stats>button,.stat-static{padding:13px}.hero-copy h1{font-size:20px}}
</style>
