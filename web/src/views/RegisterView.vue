<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { authApi, teamApi } from '@/api/resources'
import BrandMark from '@/components/base/BrandMark.vue'
import '@/styles/auth.css'

const router = useRouter()

const account = ref('')
const accessCode = ref('')
const teamName = ref('')
const storageDir = ref('')
const busy = ref(false)
const picking = ref(false)
const error = ref('')
const success = ref('')
const pickerTip = ref('')

const dataFileName = computed(() => {
  const name = teamName.value.trim() || '团队名称'
  return `${name}.AssetHub`
})

const previewDir = computed(() => {
  const root = storageDir.value.trim().replace(/[\\/]+$/, '')
  if (!root) return dataFileName.value
  const sep = root.includes('\\') && !root.includes('/') ? '\\' : '/'
  return `${root}${sep}${dataFileName.value}`
})

async function pickFolder() {
  if (picking.value) return
  picking.value = true
  pickerTip.value = ''
  error.value = ''
  try {
    const res = await teamApi.pickFolder()
    if (res.path) storageDir.value = res.path
    else pickerTip.value = '未选择文件夹，也可以直接填写路径。'
  } catch (err) {
    pickerTip.value = err instanceof Error
      ? `${err.message}。请直接填写本机路径。`
      : '无法打开系统选择框，请直接填写本机路径。'
  } finally {
    picking.value = false
  }
}

async function submit() {
  if (busy.value || success.value) return
  error.value = ''
  if (!account.value.trim()) { error.value = '请填写注册账号'; return }
  if (!/^\d{6,12}$/.test(accessCode.value.trim())) { error.value = '访问密码建议 6 位数字（允许 6–12 位）'; return }
  if (!teamName.value.trim()) { error.value = '请填写团队名称'; return }
  if (!storageDir.value.trim()) { error.value = '请选择存储位置'; return }

  busy.value = true
  try {
    const res = await teamApi.register({
      account: account.value.trim(),
      accessCode: accessCode.value.trim(),
      teamName: teamName.value.trim(),
      storageDir: storageDir.value.trim()
    })
    success.value = `团队「${res.team.name}」创建成功，正在前往登录页…`
    try { await authApi.logout() } catch { /* 清理旧会话 */ }
    await new Promise(resolve => setTimeout(resolve, 900))
    router.replace({ path: '/login', query: { team: res.team.id, created: '1' } })
  } catch (err) {
    error.value = err instanceof Error ? err.message : '注册失败'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="auth-shell">
    <div class="split">
      <div class="art">
        <div class="sun"></div>
        <div class="leaf l1"></div>
        <div class="leaf l2"></div>
        <div class="leaf l3"></div>
        <BrandMark :size="126" />
        <div class="copy"><b>Folio</b><span>PROJECTS · REQUIREMENTS · PROTOTYPES</span><small>需求、项目与原型，一处管理。</small></div>
      </div>
      <div class="pane">
        <div class="box wide">
          <h1>注册团队</h1>
          <form @submit.prevent="submit">
            <div class="row">
              <label>注册账号</label>
              <input v-model="account" maxlength="30" placeholder="你的登录账号，如 hubzy" autocomplete="username" />
            </div>
            <div class="row">
              <label>访问密码</label>
              <input v-model="accessCode" type="password" inputmode="numeric" maxlength="12" placeholder="推荐 6 位数字" autocomplete="new-password" />
            </div>
            <div class="row">
              <label>团队名称</label>
              <input v-model="teamName" maxlength="40" placeholder="如：外运华南" />
            </div>
            <div class="row storage-row">
              <label>存储位置</label>
              <input v-model="storageDir" placeholder="点击右侧按钮选择文件夹" />
              <button class="btn pick-btn" type="button" :disabled="picking" @click="pickFolder">
                {{ picking ? '选择中…' : '选择文件夹' }}
              </button>
            </div>

            <div class="path-preview">
              将创建：<code>{{ previewDir }}</code>
            </div>
            <div v-if="pickerTip" class="field-help">{{ pickerTip }}</div>

            <div v-if="error" class="form-status error" role="alert">{{ error }}</div>
            <div v-if="success" class="form-status success" role="status">{{ success }}</div>

            <div class="actions">
              <router-link class="btn" to="/login">返回登录</router-link>
              <button class="btn primary" type="submit" :disabled="busy">
                {{ busy ? '创建中…' : '创建团队' }}
              </button>
            </div>
          </form>
          <div class="hint">访问密码只保存在本地，无找回流程；遗忘时可由团队管理员重置。</div>
        </div>
      </div>
    </div>
  </div>
</template>
