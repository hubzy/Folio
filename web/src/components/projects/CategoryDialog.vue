<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ModalDialog from '@/components/base/ModalDialog.vue'
import { categoryApi } from '@/api/resources'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'
import { useWorkspaceStore } from '@/stores/workspace'

const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const ui = useUiStore()
const workspace = useWorkspaceStore()

const editing = computed(() => Boolean(ui.categoryDialogId))
const category = computed(() => workspace.categories.find(item => item.id === ui.categoryDialogId) || null)
const name = ref('')
const busy = ref(false)

watch(
  () => ui.categoryDialogOpen,
  open => {
    if (open) name.value = category.value?.name || ''
  },
  { immediate: true }
)

async function save() {
  if (!session.canManage()) {
    ui.toast('仅管理员可管理文件夹', 'err')
    return
  }
  const value = name.value.trim()
  if (!value) {
    ui.toast('请输入文件夹名称', 'err')
    return
  }
  busy.value = true
  try {
    const res = editing.value && category.value
      ? await categoryApi.patch(category.value.id, { name: value })
      : await categoryApi.create(value)
    session.applyState(res.state)
    ui.toast(editing.value ? '文件夹已保存' : '文件夹已创建', 'ok')
    ui.closeCategory()
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '保存失败', 'err')
  } finally {
    busy.value = false
  }
}

async function remove() {
  if (!category.value) return
  if (!session.canManage()) return
  if (!window.confirm('文件夹内的项目会变为「未归类」，项目本身不会被删除。')) return
  const id = category.value.id
  try {
    const res = await categoryApi.remove(id)
    session.applyState(res.state)
    ui.toast('文件夹已删除', 'ok')
    ui.closeCategory()
    if (route.name === 'all' && String(route.query.category || '') === id) router.replace('/all')
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '删除失败', 'err')
  }
}
</script>

<template>
  <ModalDialog
    :open="ui.categoryDialogOpen"
    :title="editing ? '文件夹设置' : '新建文件夹'"
    width="420px"
    @close="ui.closeCategory()"
  >
    <div class="field">
      <label>文件夹名称</label>
      <input v-model="name" maxlength="20" placeholder="如：业务系统 / 数据看板" @keyup.enter="save" />
      <div class="help">一级文件夹，一个项目只能归入一个文件夹。</div>
    </div>
    <template #footer>
      <button v-if="editing" class="btn danger" type="button" @click="remove">删除文件夹</button>
      <span style="flex: 1"></span>
      <button class="btn" type="button" @click="ui.closeCategory()">取消</button>
      <button class="btn primary" type="button" :disabled="busy" @click="save">{{ editing ? '保存' : '创建' }}</button>
    </template>
  </ModalDialog>
</template>
