<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import type { CanvasItem } from '@/api/types'
import { styleOf } from '../item-style'

/**
 * 文本节点展示：双击进入编辑态后由内部 textarea 接管输入。
 * 拖动、缩放手柄、连线端口仍由画布外层统一处理，这里只负责内容渲染。
 */
const props = defineProps<{
  item: CanvasItem
  /** 是否处于编辑态（由画布维护 editingTextId） */
  editing: boolean
  /** 编辑中的草稿文本 */
  draft: string
}>()

const emit = defineEmits<{
  (e: 'edit', value: string): void
  (e: 'finish'): void
}>()

const editor = ref<HTMLTextAreaElement | null>(null)
const style = computed(() => styleOf(props.item))

function focusEditor() {
  void nextTick(() => editor.value?.focus())
}

function onInput(event: Event) {
  emit('edit', (event.target as HTMLTextAreaElement).value)
}

watch(() => props.editing, on => {
  if (on) focusEditor()
})

onMounted(() => {
  if (props.editing) focusEditor()
})
</script>

<template>
  <textarea
    v-if="editing"
    ref="editor"
    :value="draft"
    class="canvas-text-editor"
    :style="style"
    @input="onInput"
    @blur="emit('finish')"
    @mousedown.stop
    @dblclick.stop
  ></textarea>
  <div v-else class="canvas-text" :style="style">{{ item.content }}</div>
</template>

