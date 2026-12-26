<script setup lang="ts">
import AppIcon from '@/components/base/AppIcon.vue'

/**
 * 画布右下角缩放控件（缩小 / 百分比 / 放大 / 适应窗口）。
 * 只负责展示与触发，实际的视图状态与缩放计算仍由画布外层持有。
 */
defineProps<{
  /** 当前缩放百分比文案，如 "90%" */
  zoomPercent: string
}>()

const emit = defineEmits<{
  (e: 'zoom-out'): void
  (e: 'zoom-in'): void
  (e: 'fit'): void
}>()
</script>

<template>
  <div class="canvas-controls">
    <button type="button" title="缩小（Ctrl/⌘ -）" @click="emit('zoom-out')"><AppIcon name="zoomOut" /></button>
    <span id="canvasPct" class="pct">{{ zoomPercent }}</span>
    <button type="button" title="放大（Ctrl/⌘ +）" @click="emit('zoom-in')"><AppIcon name="zoomIn" /></button>
    <button type="button" title="适应窗口（Shift+1）" @click="emit('fit')"><AppIcon name="maximize" /></button>
  </div>
</template>
