<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue'
import type { CanvasItem, PageItem } from '@/api/types'
import AppIcon from '@/components/base/AppIcon.vue'
import { pageIframeStyle } from '../item-style'

/**
 * 页面节点展示：标题行内重命名、iframe 预览与悬浮工具。
 * 选中 / 拖动 / 缩放仍由画布外层统一处理。
 */
const props = defineProps<{
  item: CanvasItem
  /** 页面实体；不存在时显示「页面已移除」占位 */
  page?: PageItem
  /** iframe 地址（分享页与项目内地址不同，由画布计算） */
  src: string
  canWrite?: boolean
  canCreateShare?: boolean
  readonly?: boolean
  titleEditing: boolean
  titleDraft: string
}>()

const emit = defineEmits<{
  (e: 'update:titleDraft', value: string): void
  (e: 'commit-title'): void
  (e: 'cancel-title'): void
  (e: 'start-title-edit'): void
}>()

const titleInput = ref<HTMLInputElement | null>(null)
const titleSpan = ref<HTMLSpanElement | null>(null)
/** 进入编辑那一刻的标签宽度：替换发生在同一轮渲染，必须提前记录 */
let pendingWidth = 0

/** 双击标签那一刻（DOM 未切换）立即量宽：这是唯一还能拿到标签渲染宽度的时机 */
function onLabelDblClick() {
  if (titleSpan.value) pendingWidth = titleSpan.value.offsetWidth
  emit('start-title-edit')
}

function focusTitleInput() {
  void nextTick(() => {
    const el = titleInput.value
    if (!el) return
    // 初始宽度 = 标签当前渲染宽度；之后随输入向右扩展（左边缘不动）
    el.style.width = pendingWidth ? `${Math.max(pendingWidth, measureTitleWidth())}px` : 'auto'
    titleInput.value?.focus()
    titleInput.value?.select()
  })
}

/** 量当前草稿文字的渲染宽度：左对齐的输入框按这个宽度向右生长 */
function measureTitleWidth() {
  const el = titleInput.value
  if (!el) return 0
  const style = getComputedStyle(el)
  const probe = document.createElement('span')
  probe.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font:${style.font};letter-spacing:${style.letterSpacing}`
  probe.textContent = el.value || '​'
  document.body.appendChild(probe)
  const w = probe.offsetWidth + 8
  probe.remove()
  return w
}

function onTitleInput(event: Event) {
  const value = (event.target as HTMLInputElement).value
  emit('update:titleDraft', value)
  // 宽度跟随内容，只向右生长，不缩回（保持至少标签原宽）
  const el = titleInput.value
  if (el) el.style.width = `${Math.max(pendingWidth, measureTitleWidth())}px`
}

/** 进入编辑前先把标签的渲染宽度记下来：标签随即被输入框替换，之后就读不到了 */
watch(() => props.titleEditing, on => {
  // pre-flush：此时 label 仍在 DOM 里，先把渲染宽度量下来（右键重命名等入口也覆盖）
  if (on && titleSpan.value && !pendingWidth) pendingWidth = titleSpan.value.offsetWidth
  if (on) focusTitleInput()
})

onMounted(() => {
  if (props.titleEditing) focusTitleInput()
})
</script>

<template>
  <input
    v-if="titleEditing"
    ref="titleInput"
    :value="titleDraft"
    class="canvas-page-title-input"
    maxlength="120"
    @input="onTitleInput"
    @mousedown.stop
    @click.stop
    @dblclick.stop
    @keydown.enter.prevent="emit('commit-title')"
    @keydown.esc.prevent="emit('cancel-title')"
    @blur="emit('commit-title')"
  />
  <span
    v-else
    ref="titleSpan"
    class="canvas-page-label"
    :title="`${item.title || ''}（双击修改名称）`"
    @dblclick.stop="onLabelDblClick"
  >{{ item.title }}</span>
  <template v-if="page">
    <div class="canvas-page-frame">
      <iframe
        sandbox="allow-scripts"
        loading="lazy"
        scrolling="no"
        :src="src"
        :style="pageIframeStyle(item, page)"
      ></iframe>
    </div>
  </template>
  <div v-else class="item-placeholder">页面已移除</div>
</template>
