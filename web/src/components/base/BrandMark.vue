<script setup lang="ts">
withDefaults(defineProps<{ size?: number }>(), { size: 32 })
</script>

<template>
  <svg class="brand-mark" :style="{ width: `${size}px`, height: `${size}px` }" viewBox="0 0 64 64" role="img" aria-label="Folio">
    <rect width="64" height="64" rx="17" fill="#173d4c" />
    <path d="M16 17c8.6 0 13.6 2.3 16 7.1v24.7c-4.2-4.3-9.4-6.1-16-6.1V17Z" fill="#e6f3df" />
    <path d="M48 17c-8.6 0-13.6 2.3-16 7.1v24.7c4.2-4.3 9.4-6.1 16-6.1V17Z" fill="#a8d5bf" />
    <path d="M21 24h6M21 29h7M37 24h6M36 29h7" stroke="#54766b" stroke-width="2" stroke-linecap="round" />
    <circle cx="32" cy="13" r="4" fill="#f2bd62" />
  </svg>
</template>

<style scoped>
.brand-mark{display:block;flex:none}
</style>
