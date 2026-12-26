<script setup lang="ts">
import AppIcon from '@/components/base/AppIcon.vue'

/**
 * 画布左下角新增元素工具条（仅可编辑的自由布局显示）。
 * 只负责展示与触发：创建 / 删除逻辑仍由画布外层处理，隐藏的文件选择框也留在外层，
 * 以便右键"添加图片"、图片重新上传复用同一个 input。
 */
const props = defineProps<{
  /** 当前选中节点数量（多选时按钮文案带上数量） */
  selectedCount: number
  /** 是否显示「删除选中元素」：仅画布来源的选中才有删除权限 */
  showDelete: boolean
}>()

const emit = defineEmits<{
  (e: 'add-text'): void
  (e: 'pick-image'): void
  (e: 'remove-selected'): void
}>()
</script>

<template>
  <div class="canvas-toolbar">
    <button type="button" title="添加文字" @click="emit('add-text')"><AppIcon name="edit" /><span>文字</span></button>
    <button type="button" title="添加图片" @click="emit('pick-image')"><AppIcon name="file" /><span>图片</span></button>
    <button v-if="props.showDelete" type="button" title="删除选中元素" class="danger" @click="emit('remove-selected')">
      <AppIcon name="trash" /><span>删除{{ props.selectedCount > 1 ? ` ${props.selectedCount}` : '' }}</span>
    </button>
  </div>
</template>
