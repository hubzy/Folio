<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import AppIcon from '@/components/base/AppIcon.vue'
import ProjectNavRail from '@/components/projects/ProjectNavRail.vue'
import { productWorkflowApi } from '@/api/resources'
import type { ProductWorkflowArtifact, ProductWorkflowIndexResponse } from '@/api/types'

const route = useRoute()
const projectId = computed(() => String(route.params.id || ''))
const data = ref<ProductWorkflowIndexResponse | null>(null)
const selected = ref<ProductWorkflowArtifact | null>(null)
const content = ref('')
const busy = ref(false)
const error = ref('')
const copied = ref('')
const renderedMarkdown = computed(() => DOMPurify.sanitize(marked.parse(content.value, { async: false }) as string))
const requirementArtifacts = computed(() =>
  data.value?.manifest?.artifacts.filter(item => item.type === 'document' || item.type === 'decision') || []
)

async function load() {
  busy.value = true
  error.value = ''
  selected.value = null
  content.value = ''
  try {
    data.value = await productWorkflowApi.index(projectId.value)
    const requestedPath = String(route.query.artifact || '')
    const requestedArtifact = requirementArtifacts.value.find(item => item.path === requestedPath)
    const firstDocument = requirementArtifacts.value.find(item => item.type === 'document') || requirementArtifacts.value[0]
    if (requestedArtifact || firstDocument) void openArtifact(requestedArtifact || firstDocument)
  } catch (err) {
    error.value = err instanceof Error ? err.message : '读取项目工作区失败'
  } finally {
    busy.value = false
  }
}

async function openArtifact(item: ProductWorkflowArtifact) {
  selected.value = item
  content.value = ''
  busy.value = true
  error.value = ''
  try {
    content.value = (await productWorkflowApi.file(projectId.value, item.path)).content
  } catch (err) {
    error.value = err instanceof Error ? err.message : '读取产物失败'
  } finally {
    busy.value = false
  }
}

async function copyValue(value: string, key: string) {
  try {
    await navigator.clipboard.writeText(value)
    copied.value = key
    window.setTimeout(() => { if (copied.value === key) copied.value = '' }, 1600)
  } catch { copied.value = '' }
}
onMounted(load)
watch(projectId, load)
</script>

<template>
  <div class="project-workspace-shell">
    <ProjectNavRail :project-id="projectId" active="requirements" />
    <div class="hub">
    <main class="body">
      <section class="overview">
        <div class="intro">
          <div class="eyebrow">PRODUCT WORKFLOW</div>
          <h1>{{ data?.manifest?.projectName || data?.project.name || '需求工作台' }}</h1>
          <p>{{ data?.manifest?.summary || '集中查看项目需求拆解、验收标准与决策记录。原型页面请前往左侧“页面”工作区。' }}</p>
          <div v-if="data" class="project-context"><span>项目标识</span><code>{{ data.project.slug }}</code><button type="button" @click="copyValue(data.project.slug, 'slug')">{{ copied === 'slug' ? '已复制' : '复制标识' }}</button><span class="workspace-label">工作区路径</span><code class="workspace-path">{{ data.workspacePath }}</code><button type="button" @click="copyValue(data.workspacePath, 'path')">{{ copied === 'path' ? '已复制' : '复制路径' }}</button></div>
        </div>
        <div class="phase"><span>当前阶段</span><strong>{{ data?.manifest?.currentPhase || '等待需求分析' }}</strong><small v-if="data?.manifest?.updatedAt">更新于 {{ data.manifest.updatedAt }}</small>
          <button class="refresh" type="button" :disabled="busy" @click="load"><AppIcon name="refresh" /> 刷新</button>
        </div>
        <div class="count"><span>需求资料</span><strong>{{ requirementArtifacts.length }}</strong><small>份需求文档与决策记录</small></div>
      </section>

      <section v-if="!data?.manifest && !busy" class="setup">
        <div class="setup-icon"><AppIcon name="sparkle" /></div>
        <div><h2>这个项目还没有需求文档</h2><p>在 Alma 中调用 <code>/folio</code>；在 Codex 中调用 <code>$folio</code>，完成需求拆解后，需求文档会保存到这个项目的工作区。</p>
          <div class="path"><span>工作区路径</span><code>{{ data?.workspacePath }}</code></div>
          <p class="hint">产物目录中需要有 <code>manifest.json</code>。Skill 更新后会按此项目自动登记文档与原型。</p>
        </div>
      </section>

      <div v-if="error" class="error">{{ error }}</div>
      <div v-if="busy && !data" class="loading">正在读取项目工作区…</div>

      <section v-if="data?.manifest" class="workarea">
        <aside class="artifact-list">
          <div class="list-head"><div><h2>需求文档</h2><span>{{ requirementArtifacts.length }} 份</span></div></div>
          <button v-for="item in requirementArtifacts" :key="item.id || item.path" class="artifact" :class="{ active: selected?.path === item.path }" type="button" @click="openArtifact(item)">
            <span class="artifact-icon"><AppIcon :name="item.type === 'decision' ? 'check' : 'file'" /></span>
            <span class="artifact-copy"><b>{{ item.title }}</b><small>{{ item.type === 'decision' ? '决策记录' : '需求文档' }}<template v-if="item.status"> · {{ item.status }}</template></small></span>
          </button>
          <div v-if="!requirementArtifacts.length" class="empty-list">暂时没有需求文档。完成需求拆解后，文档会自动出现在这里。</div>
        </aside>

        <section class="preview">
          <div v-if="!selected" class="preview-empty"><AppIcon name="file" /><h3>等待需求文档</h3><p>选择左侧文档后在这里查看完整内容。</p></div>
          <template v-else>
            <div class="preview-head"><div><span>{{ selected.type === 'decision' ? '决策记录' : '需求文档' }}</span><h2>{{ selected.title }}</h2></div><div class="preview-tools"><code>{{ selected.path }}</code></div></div>
            <article v-if="selected.path.toLowerCase().endsWith('.md')" class="markdown" v-html="renderedMarkdown" />
            <pre v-else class="raw">{{ content }}</pre>
          </template>
        </section>
      </section>
    </main>
    </div>
  </div>
</template>

<style scoped>
.project-workspace-shell{min-height:100vh;display:flex;background:#f5f7fa}
.hub{flex:1;min-width:0;min-height:100vh;background:#f5f7fa;color:#172033;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}.refresh,.canvas-link{border:0;background:transparent;color:#526174;display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px}.refresh{align-self:flex-start;border:1px solid #e1e6ed;border-radius:7px;padding:8px 12px}.canvas-link{border:1px solid #e1e6ed;border-radius:7px;padding:8px 12px;color:#4269a0}.body{max-width:1440px;margin:0 auto;padding:30px 34px}.overview{display:grid;grid-template-columns:minmax(0,1fr) 220px 150px;gap:14px;margin-bottom:22px}.intro,.phase,.count,.setup,.artifact-list,.preview{background:#fff;border:1px solid #e7ebf0;border-radius:10px}.intro{padding:24px 26px}.eyebrow{font-size:10px;letter-spacing:1.5px;color:#72829a;font-weight:700}.intro h1{font-size:24px;margin:8px 0}.intro p{color:#748094;font-size:13px;margin:0;line-height:1.6}.phase,.count{padding:20px;display:flex;flex-direction:column;justify-content:center;gap:7px}.phase span,.count span{font-size:12px;color:#8490a0}.phase strong{font-size:17px}.phase small,.count small{font-size:11px;color:#9aa3b0}.count strong{font-size:28px}.setup{display:flex;gap:18px;padding:26px;margin:20px 0}.setup-icon{width:42px;height:42px;background:#eef4ff;color:#346bd3;border-radius:10px;display:grid;place-items:center;flex:none}.setup h2{font-size:16px;margin:1px 0 8px}.setup p{font-size:13px;color:#69778a;margin:0 0 13px;line-height:1.6}.setup code,.path code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background:#f1f4f8;padding:3px 6px;border-radius:4px;color:#40536b}.path{display:flex;align-items:center;gap:12px;margin:16px 0;font-size:12px}.path span{color:#8692a2}.path code{word-break:break-all}.setup .hint{font-size:11px;color:#929dab;margin:0}.workarea{display:grid;grid-template-columns:340px minmax(0,1fr);gap:16px;min-height:calc(100vh - 280px)}.artifact-list{padding:16px 10px;align-self:start;min-height:280px}.list-head{padding:0 10px 12px;border-bottom:1px solid #eff1f4}.list-head div{display:flex;align-items:baseline;gap:8px}.list-head h2{font-size:14px;margin:0}.list-head span{font-size:11px;color:#98a1ad}.artifact{width:100%;display:flex;align-items:center;gap:11px;text-align:left;background:transparent;border:0;border-radius:7px;padding:11px 10px;cursor:pointer;color:inherit}.artifact:hover,.artifact.active{background:#f1f5fb}.artifact-icon{width:30px;height:30px;border-radius:7px;background:#f0f3f7;color:#65748a;display:grid;place-items:center;flex:none}.artifact-copy{min-width:0;display:flex;flex:1;flex-direction:column;gap:4px}.artifact-copy b{font-weight:600;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.artifact-copy small{font-size:10px;color:#8994a3}.empty-list{padding:25px 12px;text-align:center;color:#9aa3b0;font-size:12px}.preview{overflow:hidden;min-height:450px}.preview-head{height:67px;padding:0 20px;border-bottom:1px solid #edf0f3;display:flex;align-items:center;justify-content:space-between;gap:15px}.preview-head span{color:#8a95a4;font-size:10px}.preview-head h2{font-size:14px;margin:3px 0 0}.preview-head code{font-size:10px;color:#8b96a5;max-width:50%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.preview-tools{display:flex;align-items:center;gap:12px;min-width:0}.preview-tools button{flex:none;border:1px solid #dce5f0;background:#fff;border-radius:6px;padding:6px 9px;color:#4269a0;font-size:10px;cursor:pointer}.preview-empty{height:400px;display:flex;align-items:center;justify-content:center;flex-direction:column;color:#96a0ae}.preview-empty h3{font-size:14px;color:#687588;margin:14px 0 5px}.preview-empty p{font-size:12px;margin:0}.prototype{display:block;width:100%;height:calc(100vh - 355px);min-height:480px;border:0;background:#fff}.markdown{padding:24px 30px;max-width:900px;margin:auto;line-height:1.75;font-size:14px;color:#374151}.markdown :deep(h1),.markdown :deep(h2),.markdown :deep(h3){color:#172033}.markdown :deep(table){border-collapse:collapse;width:100%}.markdown :deep(th),.markdown :deep(td){border:1px solid #e5e9ef;padding:8px 10px;text-align:left}.markdown :deep(pre){overflow:auto;background:#f5f7fa;padding:12px;border-radius:6px}.raw{padding:22px;white-space:pre-wrap;word-break:break-word}.loading,.error{padding:16px;color:#687588}.error{color:#bd3b3b}@media(max-width:850px){.body{padding:18px}.overview{grid-template-columns:1fr 1fr}.intro{grid-column:1/-1}.workarea{grid-template-columns:1fr}.artifact-list{min-height:unset}.prototype{height:70vh}.path{align-items:flex-start;flex-direction:column}.canvas-link{display:none}}
</style>

<style scoped>
.project-context{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-top:12px;font-size:10px;color:#8a95a4}
.project-context code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background:#f1f4f8;padding:3px 6px;border-radius:4px;color:#40536b}
.project-context button{border:1px solid #dce3ec;background:#fff;border-radius:5px;padding:4px 7px;color:#617189;font-size:10px;cursor:pointer}
.project-context .workspace-label{margin-left:8px}
.project-context .workspace-path{max-width:min(360px,38vw);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
</style>
