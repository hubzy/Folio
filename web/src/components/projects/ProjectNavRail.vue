<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import AppIcon from '@/components/base/AppIcon.vue'

const props = defineProps<{ projectId: string; active: 'overview' | 'requirements' | 'canvas' }>()
const route = useRoute()
const projectPath = computed(() => `/project/${props.projectId}`)
</script>

<template>
  <aside class="project-nav" aria-label="项目导航">
    <router-link class="nav-item back" to="/all" data-tooltip="所有项目" aria-label="所有项目"><AppIcon name="grid" /></router-link>
    <span class="separator"></span>
    <router-link class="nav-item" :class="{ active: active === 'overview' }" :to="projectPath" data-tooltip="项目总览" aria-label="项目总览"><AppIcon name="home" /></router-link>
    <router-link class="nav-item" :class="{ active: active === 'requirements' }" :to="`${projectPath}/requirements`" data-tooltip="需求" aria-label="需求"><AppIcon name="file" /></router-link>
    <router-link class="nav-item" :class="{ active: active === 'canvas' }" :to="`${projectPath}/canvas`" data-tooltip="页面" aria-label="页面"><AppIcon name="layout" /></router-link>
    <span class="project-dot" :title="`当前项目 ${route.params.id || ''}`"></span>
  </aside>
</template>

<style scoped>
.project-nav{position:sticky;top:0;width:56px;height:100vh;flex:none;background:var(--surface,#fff);border-right:1px solid var(--border,#e6e8ec);display:flex;align-items:center;flex-direction:column;padding:12px 0;gap:7px;box-sizing:border-box}.nav-item{position:relative;width:36px;height:36px;border:0;border-radius:8px;background:transparent;color:var(--muted,#8a94a3);display:grid;place-items:center;text-decoration:none;font-size:15px;cursor:pointer}.nav-item:hover{background:var(--border-soft,#eef0f4);color:var(--text,#1d2733)}.nav-item.active{background:var(--brand-soft,#eef4ff);color:var(--brand,#185fa5)}.nav-item::after{content:attr(data-tooltip);position:absolute;left:calc(100% + 10px);top:50%;transform:translate(-4px,-50%);z-index:40;padding:6px 9px;border-radius:5px;background:#172232;color:#fff;font-size:11px;line-height:1.2;white-space:nowrap;opacity:0;visibility:hidden;pointer-events:none;box-shadow:0 4px 12px #15203333;transition:opacity .12s ease,transform .12s ease,visibility .12s}.nav-item:hover::after,.nav-item:focus-visible::after{opacity:1;visibility:visible;transform:translate(0,-50%)}.separator{width:24px;height:1px;background:var(--border,#e6e8ec);margin:4px 0}.project-dot{width:7px;height:7px;border-radius:50%;background:var(--green,#12a56a);margin-top:auto;margin-bottom:6px}@media(max-width:600px){.project-nav{width:46px}.nav-item{width:34px;height:34px}}
</style>
