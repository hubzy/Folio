<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { authApi } from '@/api/resources'
import { useSessionStore } from '@/stores/session'
import '@/styles/auth.css'

const route = useRoute()
const router = useRouter()
const session = useSessionStore()

const isHelp = computed(() => route.name === 'join-help')
const code = computed(() => String(route.params.code || ''))
const name = ref('')
const email = ref('')
const accessCode = ref('')
const busy = ref(false)
const error = ref('')

async function submit() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await authApi.join({
      code: code.value,
      name: name.value.trim(),
      email: email.value.trim(),
      accessCode: accessCode.value.trim(),
      team: String(route.query.team || '')
    })
    await session.bootstrap(true)
    router.replace('/')
  } catch (err) {
    error.value = err instanceof Error ? err.message : '加入失败'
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
        <svg class="cat" width="150" height="190" viewBox="0 0 150 190" fill="none" xmlns="http://www.w3.org/2000/svg">
          <ellipse cx="75" cy="182" rx="44" ry="8" fill="rgba(50,80,70,.10)" />
          <path d="M42 74C42 48 56 30 75 30C94 30 108 48 108 74V100C108 130 95 150 75 150C55 150 42 130 42 100V74Z" fill="#2b2b2f" />
          <path d="M46 54L38 18L64 36" fill="#2b2b2f" /><path d="M104 54L112 18L86 36" fill="#2b2b2f" />
          <path d="M50 50L45 28L61 39" fill="#f0b9b0" /><path d="M100 50L105 28L89 39" fill="#f0b9b0" />
          <circle cx="60" cy="76" r="8" fill="#f4c94b" /><circle cx="90" cy="76" r="8" fill="#f4c94b" />
          <circle cx="60" cy="76" r="3.2" fill="#2b2b2f" /><circle cx="90" cy="76" r="3.2" fill="#2b2b2f" />
          <path d="M75 88L69 94H81L75 88Z" fill="#e78f86" />
          <path d="M75 94V99M75 99C72 103 67 103 64 101M75 99C78 103 83 103 86 101" stroke="#e78f86" stroke-width="2" stroke-linecap="round" />
          <path d="M44 84H28M44 92H29M106 84H122M106 92H121" stroke="#8a8a92" stroke-width="1.6" stroke-linecap="round" />
          <path d="M58 128C58 140 64 148 75 148C86 148 92 140 92 128" fill="#3b3b41" />
        </svg>
        <div class="copy">TEAM HTML ASSET HUB</div>
      </div>
      <div class="pane">
        <div v-if="isHelp" class="box">
          <h1>通过邀请链接加入</h1>
          <p class="big">
            团队不开放自助注册。请向管理员索取邀请链接（形如 <code>/join/12345678</code>），
            打开后填写显示名、邮箱与自己的访问码即可加入。
          </p>
          <div class="actions">
            <router-link class="btn primary" to="/login">返回登录</router-link>
          </div>
        </div>
        <div v-else class="box">
          <h1>加入团队</h1>
          <form @submit.prevent="submit">
            <div class="row">
              <label>邀请码</label>
              <input :value="code" readonly />
            </div>
            <div class="row">
              <label>显示名</label>
              <input v-model="name" placeholder="你的名字" required />
            </div>
            <div class="row">
              <label>邮箱</label>
              <input v-model="email" placeholder="name@company.com" required />
            </div>
            <div class="row">
              <label>设置访问码</label>
              <input v-model="accessCode" type="password" placeholder="6 位数字，用于以后登录" maxlength="12" required />
            </div>
            <div class="actions">
              <router-link class="btn" to="/login">返回</router-link>
              <button class="btn primary" type="submit" :disabled="busy">{{ busy ? '加入中…' : '加入团队' }}</button>
            </div>
          </form>
          <div class="msg">{{ error }}</div>
          <div class="hint">访问码只保存在本地，不含找回流程；遗忘时可由管理员重置。</div>
        </div>
      </div>
    </div>
  </div>
</template>
