<script setup lang="ts">
import { computed } from 'vue'
import ModalDialog from '@/components/base/ModalDialog.vue'
import AppIcon from '@/components/base/AppIcon.vue'
import { updateState, checkUpdate, openDownload } from '@/utils/update'

/**
 * 「检查更新」对话框。
 *
 * 挂在应用根（App.vue）而不是 AppShell 里，这样 bare 路由
 * （项目工作台画布等）也能弹出，不会出现「在某些页面找不到入口」。
 */
const info = computed(() => updateState.info)
const newer = computed(() => Boolean(info.value?.newer))
const current = computed(() => String(info.value?.current || '—'))
/** 命中的更新通道（Gitee / GitHub 双通道） */
const sourceLabel = computed(() => {
  const via = info.value?.via
  if (!via || !via.length) return ''
  const names: Record<string, string> = { gitee: 'Gitee', github: 'GitHub' }
  return via.map(v => names[v] || v).join(' · ')
})

function close() {
  updateState.open = false
}
</script>

<template>
  <ModalDialog :open="updateState.open" title="检查更新" width="440px" @close="close">
    <div class="upd">
      <div class="upd-row">
        <span class="upd-k">当前版本</span>
        <span class="upd-v">v{{ current }}</span>
      </div>

      <div v-if="updateState.checking" class="upd-status">
        <span class="upd-spin"></span>
        <span>正在向 Gitee 查询最新版本…</span>
      </div>

      <template v-else-if="updateState.error">
        <div class="upd-status err">
          <AppIcon name="alert" />
          <span>{{ updateState.error }}</span>
        </div>
        <p class="upd-hint">
          私有仓库需设置环境变量 <code>FOLIO_GITEE_TOKEN</code>；仓库需设为公开，
          否则客户端无法读取 Release。若网络无法访问 Gitee，也会显示此提示。
        </p>
      </template>

      <template v-else-if="newer">
        <div class="upd-status ok">
          <AppIcon name="download" />
          <span>发现新版本 <b>v{{ info?.version }}</b></span>
        </div>
        <div v-if="sourceLabel" class="upd-row">
          <span class="upd-k">更新通道</span>
          <span class="upd-v">{{ sourceLabel }}</span>
        </div>
        <p v-if="info?.notes" class="upd-notes">{{ info.notes }}</p>
      </template>

      <template v-else>
        <div class="upd-status ok">
          <AppIcon name="check" />
          <span>已是最新版本</span>
        </div>
      </template>
    </div>

    <template #footer>
      <button class="btn" type="button" @click="close">关闭</button>
      <button class="btn" type="button" :disabled="updateState.checking" @click="checkUpdate(true)">重新检查</button>
      <button v-if="newer" class="btn primary" type="button" @click="openDownload">下载更新</button>
    </template>
  </ModalDialog>
</template>

<style scoped>
.upd { display: flex; flex-direction: column; gap: 12px; }
.upd-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 12px;
  background: #f6f8f9;
  border-radius: 8px;
  font-size: 12.5px;
}
.upd-k { color: #8a94a3; }
.upd-v { font-weight: 600; color: #1d2733; }
.upd-status {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: #4b5766;
}
.upd-status svg { width: 16px; height: 16px; flex: 0 0 16px; color: var(--brand); }
.upd-status.err { color: #b42318; }
.upd-status.err svg { color: #d92d20; }
.upd-status.ok { color: #1d2733; }
.upd-hint {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.75;
  color: #8a94a3;
}
.upd-hint code {
  padding: 1px 5px;
  border-radius: 4px;
  background: #eef1f4;
  font-size: 11px;
}
.upd-notes {
  margin: 0;
  max-height: 160px;
  overflow: auto;
  padding: 10px 12px;
  border-radius: 8px;
  background: #f6f8f9;
  font-size: 12px;
  line-height: 1.7;
  color: #4b5766;
  white-space: pre-wrap;
}
.upd-spin {
  width: 13px;
  height: 13px;
  flex: 0 0 13px;
  border: 2px solid #d8dee5;
  border-top-color: var(--brand);
  border-radius: 50%;
  animation: upd-spin .7s linear infinite;
}
@keyframes upd-spin { to { transform: rotate(360deg); } }
</style>
