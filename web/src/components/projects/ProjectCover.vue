<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { PageItem } from '@/api/types'
import { pageSrc } from '@/api/resources'

const props = defineProps<{
  page: Pick<PageItem, 'id' | 'currentRev' | 'viewportW' | 'viewportH'>
}>()

// 与旧版 fitFrame 相同的裁切算法：铺满缩略框（取长边比例）
const vw = props.page.viewportW || 1440
const vh = props.page.viewportH || 900
const wrap = ref<HTMLElement | null>(null)
const scale = ref(0.16)
let observer: ResizeObserver | null = null

function fit() {
  const box = wrap.value
  if (!box || !box.clientWidth || !box.clientHeight) return
  scale.value = Math.max(box.clientWidth / vw, box.clientHeight / vh)
}

onMounted(() => {
  fit()
  if (typeof ResizeObserver !== 'undefined' && wrap.value) {
    observer = new ResizeObserver(fit)
    observer.observe(wrap.value)
  }
})

onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <div ref="wrap" class="frame-wrap">
    <iframe
      :src="pageSrc(page.id, page.currentRev)"
      sandbox="allow-scripts"
      loading="lazy"
      tabindex="-1"
      :style="{
        width: `${vw}px`,
        height: `${vh}px`,
        transform: `scale(${scale})`,
        transformOrigin: 'top left'
      }"
    />
  </div>
</template>
