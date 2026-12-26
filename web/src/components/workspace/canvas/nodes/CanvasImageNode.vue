<script setup lang="ts">
import { computed } from 'vue'
import type { CanvasItem } from '@/api/types'
import AppIcon from '@/components/base/AppIcon.vue'
import { imageUrl, styleOf } from '../item-style'

/**
 * 图片节点展示：加载失败时给出就地重新上传入口；
 * 可编辑时右上角提供「适应原尺寸」快捷操作。
 */
const props = defineProps<{
  item: CanvasItem
  canWrite?: boolean
  readonly?: boolean
  /** 图片是否加载失败（由画布统一记录，避免重新挂载后反复请求坏图） */
  failed: boolean
}>()

const emit = defineEmits<{
  (e: 'error'): void
  (e: 'reupload'): void
  (e: 'fit'): void
}>()

const style = computed(() => styleOf(props.item))
const showImage = computed(() => Boolean(props.item.content) && !props.failed)
</script>

<template>
  <img
    v-if="showImage"
    class="canvas-image"
    :src="imageUrl(item.content)"
    :alt="item.title || '图片'"
    :style="style"
    draggable="false"
    @error="emit('error')"
  />
  <button
    v-else
    class="canvas-image-placeholder"
    type="button"
    :style="style"
    @mousedown.stop
    @click.stop="emit('reupload')"
  >
    <AppIcon name="file" />
    <span>{{ item.content ? '图片无法加载，点击重新上传' : '点击上传图片' }}</span>
  </button>
  <div v-if="canWrite && !readonly && showImage" class="hover-actions">
    <button class="icon-btn" type="button" title="适应图片原尺寸" @click.stop="emit('fit')">
      <AppIcon name="maximize" />
    </button>
  </div>
</template>
