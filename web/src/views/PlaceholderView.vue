<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'

const route = useRoute()
const title = computed(() => String(route.meta.title || '功能迁移中'))
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>{{ title }}</h1>
        <div class="sub">该模块将在后续阶段迁移到 Vue 组件</div>
      </div>
    </div>
    <div class="empty-box">
      <h3>{{ title }} 迁移中</h3>
      <p>当前已完成登录、项目列表、侧栏与项目设置；工作台、编辑器、搜索、回收站与团队管理将在后续批次接入。</p>
      <router-link class="btn" to="/all">返回所有项目</router-link>
    </div>
  </div>
</template>
