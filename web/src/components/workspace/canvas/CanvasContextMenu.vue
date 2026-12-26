<script setup lang="ts">
import AppIcon from '@/components/base/AppIcon.vue'

/**
 * 画布右键菜单：命中节点时给出节点操作，空白处给出创建入口。
 * 定位在屏幕坐标，由画布外层负责收边与关闭。
 */
defineProps<{
  show: boolean
  left: number
  top: number
  /** 右键是否命中某个节点 */
  hasItem: boolean
  itemType: 'page' | 'text' | 'image' | null
  /** 命中页面的当前分组 id（高亮勾选用） */
  pageGroupId?: string
  /** 可移动的目标分组（当前分组除外） */
  moveTargets?: Array<{ id: string; name: string }>
}>()

const emit = defineEmits<{
  (e: 'open-page'): void
  /** 页面节点：就地重命名 */
  (e: 'rename'): void
  /** 页面节点：移动到分组 */
  (e: 'move-to-group', groupId: string): void
  (e: 'remove-node'): void
  /** 空白处右键：按统一间距整理所有页面节点 */
  (e: 'tidy'): void
  (e: 'create-page'): void
  (e: 'create-text'): void
  (e: 'create-image'): void
}>()
</script>

<template>
  <div
    v-if="show"
    class="canvas-context-menu"
    :style="{ left: `${left}px`, top: `${top}px` }"
    @mousedown.stop
    @click.stop
  >
    <template v-if="hasItem">
      <button v-if="itemType === 'page'" type="button" @click="emit('open-page')"><AppIcon name="external" /><span>打开页面</span></button>
      <button v-if="itemType === 'page'" type="button" @click="emit('rename')"><AppIcon name="edit" /><span>重命名</span></button>
      <template v-if="itemType === 'page' && moveTargets && moveTargets.length">
        <div class="ctx-title">移动到分组</div>
        <button v-for="group in moveTargets" :key="group.id" type="button" @click="emit('move-to-group', group.id)">
          <AppIcon name="grid" /><span>{{ group.name }}</span>
        </button>
      </template>
      <button type="button" class="danger" @click="emit('remove-node')"><AppIcon name="trash" /><span>删除节点</span></button>
    </template>
    <template v-else>
      <button type="button" class="primary" @click="emit('tidy')"><AppIcon name="grid" /><span>整理页面</span></button>
      <div class="ctx-title">在此处创建</div>
      <button type="button" @click="emit('create-page')"><AppIcon name="plus" /><span>页面</span></button>
      <button type="button" @click="emit('create-text')"><AppIcon name="edit" /><span>文字</span></button>
      <button type="button" @click="emit('create-image')"><AppIcon name="file" /><span>图片</span></button>
    </template>
  </div>
</template>
