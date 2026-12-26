<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import ModalDialog from '@/components/base/ModalDialog.vue'
import AppIcon from '@/components/base/AppIcon.vue'
import { projectApi } from '@/api/resources'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'
import { useWorkspaceStore } from '@/stores/workspace'

const session = useSessionStore()
const ui = useUiStore()
const workspace = useWorkspaceStore()

const COLORS = ['#185fa5', '#2f6fed', '#0f7b6c', '#b45309', '#7c3aed', '#0e7490', '#be123c', '#475569']

const project = computed(() => workspace.projectById(ui.settingsProjectId))
const open = computed(() => Boolean(project.value))
const archived = computed(() => project.value?.status === 'archived')
const canEdit = computed(() => session.canWrite() && !archived.value)
const canGovern = computed(() => session.canManage() && !archived.value)

const name = ref('')
const color = ref('#185fa5')
const categoryId = ref('')
const starred = ref(false)
const visibility = ref<'team' | 'private'>('team')
const busy = ref(false)

watch(
  () => ui.settingsProjectId,
  id => {
    const p = workspace.projectById(id)
    if (!p) return
    name.value = p.name
    color.value = p.color || '#185fa5'
    categoryId.value = p.categoryId || ''
    starred.value = Boolean(p.starred)
    visibility.value = p.visibility
  },
  { immediate: true }
)

async function save() {
  if (!project.value || busy.value) return
  busy.value = true
  try {
    const payload: Record<string, unknown> = {
      name: name.value.trim() || project.value.name,
      color: color.value,
      categoryId: categoryId.value || null,
      starred: starred.value
    }
    if (canGovern.value) payload.visibility = visibility.value
    const res = await projectApi.patch(project.value.id, payload)
    session.applyState(res.state)
    ui.toast('项目已保存', 'ok')
    ui.closeProjectSettings()
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '保存失败', 'err')
  } finally {
    busy.value = false
  }
}

async function archive() {
  if (!project.value) return
  if (!window.confirm('归档后项目折叠在侧栏，页面只读；可随时取消归档。')) return
  try {
    const res = await projectApi.archive(project.value.id)
    session.applyState(res.state)
    ui.toast('项目已归档', 'ok')
    ui.closeProjectSettings()
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '归档失败', 'err')
  }
}

/** 移入回收站：30 天内可在回收站恢复，之后可彻底删除 */
async function trash() {
  if (!project.value) return
  const ok = await ui.confirm({
    title: '移入回收站',
    message: `项目「${project.value.name}」及其全部页面会进入回收站，30 天内可恢复。`,
    okText: '移入回收站',
    danger: true
  })
  if (!ok) return
  try {
    const res = await projectApi.trash(project.value.id)
    session.applyState(res.state)
    ui.toast('项目已移入回收站', 'ok')
    ui.closeProjectSettings()
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '操作失败', 'err')
  }
}

async function unarchive() {
  if (!project.value) return
  try {
    const res = await projectApi.unarchive(project.value.id)
    session.applyState(res.state)
    ui.toast('已取消归档', 'ok')
    ui.closeProjectSettings()
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '操作失败', 'err')
  }
}

function newGroup() {
  if (!project.value) return
  const id = project.value.id
  ui.closeProjectSettings()
  ui.openNewGroup(id)
}
</script>

<template>
  <ModalDialog :open="open" title="项目设置" width="500px" @close="ui.closeProjectSettings()">
    <template v-if="project">
      <div v-if="archived" class="invite-box" style="margin-bottom: 12px">
        项目已归档，当前只读；取消归档后可继续编辑。
      </div>
      <div class="field">
        <label>项目名称</label>
        <input v-model="name" :disabled="!canEdit" />
      </div>
      <div class="field">
        <label>项目颜色</label>
        <div class="tag-picker">
          <button
            v-for="item in COLORS"
            :key="item"
            class="tag-opt"
            :class="{ on: color === item }"
            type="button"
            :disabled="!canEdit"
            @click="color = item"
          >
            <span class="d" :style="{ background: item }"></span>
          </button>
        </div>
      </div>
      <div class="field">
        <label>文件夹</label>
        <select v-model="categoryId" :disabled="!canEdit">
          <option value="">未归类</option>
          <option v-for="cat in workspace.categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
        </select>
        <div class="help">一级文件夹，一个项目只能属于一个文件夹。</div>
      </div>
      <div class="field">
        <label>分组</label>
        <div style="display: flex; align-items: center; gap: 8px">
          <span class="help" style="flex: 1; margin: 0">
            当前 {{ workspace.groupsOfProject(project.id).length }} 个分组；改名、删除在页面树的分组「⋯」中操作。
          </span>
          <button v-if="session.canManage()" class="btn sm" type="button" @click="newGroup">新建分组</button>
        </div>
      </div>
      <div class="field">
        <label>可见性</label>
        <select v-model="visibility" :disabled="!canGovern">
          <option value="team">团队可见</option>
          <option value="private">私有</option>
        </select>
        <div v-if="!canGovern" class="help">
          {{ archived ? '取消归档后可由管理员修改。' : '仅管理员可修改项目可见性。' }}
        </div>
      </div>
      <div class="field">
        <label>收藏</label>
        <label style="display: flex; align-items: center; gap: 7px; font-size: 12px; color: #4b5766">
          <input v-model="starred" type="checkbox" :disabled="!canEdit" style="width: auto" />
          标星，置顶在侧栏与「收藏项目」
        </label>
        <div class="help">归档只是折叠项目；想彻底移除请用下方「移入回收站」，30 天内可恢复。</div>
      </div>
    </template>
    <template v-if="project" #footer>
      <button v-if="session.canManage() && !archived" class="btn danger" type="button" @click="archive">
        <AppIcon name="archive" /><span>归档项目</span>
      </button>
      <button v-if="session.canManage() && !archived" class="btn danger" type="button" @click="trash">
        <AppIcon name="trash" /><span>移入回收站</span>
      </button>
      <button v-if="session.canManage() && archived" class="btn" type="button" @click="unarchive">取消归档</button>
      <span style="flex: 1"></span>
      <button class="btn" type="button" @click="ui.closeProjectSettings()">{{ canEdit ? '取消' : '关闭' }}</button>
      <button v-if="canEdit" class="btn primary" type="button" :disabled="busy" @click="save">保存</button>
    </template>
  </ModalDialog>
</template>
