<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { authApi, teamApi } from '@/api/resources'
import BrandMark from '@/components/base/BrandMark.vue'
import type { LoginMemberOption, TeamInfo } from '@/api/types'
import { useSessionStore } from '@/stores/session'
import '@/styles/auth.css'

const route = useRoute()
const router = useRouter()
const session = useSessionStore()

const TEAM_KEY = 'assethub.team'
const ACCOUNT_KEY = 'assethub.account'
const ROLE_LABEL: Record<string, string> = {
  owner: '所有者',
  admin: '管理员',
  design: '设计',
  dev: '开发',
  preview: '预览'
}
const AVATAR_COLORS = ['#f0b429', '#2f6fed', '#0f9d6b', '#b45309', '#7c3aed', '#0e7490']

const teams = ref<TeamInfo[]>([])
const activeTeamId = ref('')
const members = ref<LoginMemberOption[]>([])
const account = ref('')
const code = ref('')
const showCode = ref(false)
const open = ref(false)
const intranetMode = ref(false)
const intranet = ref('')
const intranetError = ref('')
const busy = ref(false)
const loading = ref(true)
const error = ref('')
const notice = ref('')
const selectRef = ref<HTMLElement | null>(null)

const activeTeam = computed(() => teams.value.find(item => item.id === activeTeamId.value) || null)
const canSubmit = computed(() => Boolean(activeTeamId.value && account.value.trim() && code.value.trim()))

function redirectTarget() {
  const target = String(route.query.redirect || '')
  return target.startsWith('/') ? target : '/'
}

function avatarColor(id: string) {
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  return AVATAR_COLORS[hash % AVATAR_COLORS.length]
}

function toggleOpen() {
  open.value = !open.value
  if (!open.value) intranetMode.value = false
  intranetError.value = ''
}

function closeOnOutside(event: MouseEvent) {
  if (!open.value) return
  if (selectRef.value && !selectRef.value.contains(event.target as Node)) {
    open.value = false
    intranetMode.value = false
  }
}

onMounted(async () => {
  document.addEventListener('click', closeOnOutside)
  if (String(route.query.created || '') === '1') {
    notice.value = '团队创建成功，请输入访问码登录'
    try { await authApi.logout() } catch { /* 清理旧会话 */ }
  }
  await session.bootstrap()
  if (session.isLoggedIn) {
    router.replace(redirectTarget())
    return
  }
  await loadTeams()
})

onBeforeUnmount(() => document.removeEventListener('click', closeOnOutside))

async function loadTeams() {
  loading.value = true
  error.value = ''
  try {
    const res = await teamApi.list()
    teams.value = res.teams || []
    const queryTeam = String(route.query.team || '')
    const remembered = localStorage.getItem(TEAM_KEY)
    const preferred = teams.value.find(item => item.id === queryTeam && item.exists)
      || teams.value.find(item => item.id === remembered && item.exists)
      || teams.value.find(item => item.exists)
      || teams.value[0]
    if (preferred) {
      activeTeamId.value = preferred.id
      await loadMembers(preferred.id)
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : '无法加载团队列表'
  } finally {
    loading.value = false
  }
}

async function selectTeam(team: TeamInfo) {
  if (!team.exists) {
    error.value = `团队数据目录不存在，请检查存储位置：${team.dir}`
    return
  }
  activeTeamId.value = team.id
  localStorage.setItem(TEAM_KEY, team.id)
  open.value = false
  await loadMembers(team.id)
}

async function loadMembers(teamId: string) {
  members.value = []
  error.value = ''
  try {
    const res = await authApi.members(teamId)
    members.value = res.members || []
    if (res.teams?.length) teams.value = res.teams
    const remembered = localStorage.getItem(ACCOUNT_KEY) || ''
    const match = members.value.find(item => item.name === remembered || item.id === remembered)
    account.value = match?.name || members.value[0]?.name || ''
    if (!match) localStorage.setItem(ACCOUNT_KEY, account.value)
  } catch (err) {
    error.value = err instanceof Error ? err.message : '无法加载成员列表'
  }
}

async function submit() {
  if (!canSubmit.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const member = members.value.find(item => item.name === account.value.trim() || item.id === account.value.trim())
    await session.login(activeTeamId.value, member?.id || account.value.trim(), code.value.trim())
    localStorage.setItem(TEAM_KEY, activeTeamId.value)
    localStorage.setItem(ACCOUNT_KEY, account.value.trim())
    router.replace(redirectTarget())
  } catch (err) {
    error.value = err instanceof Error ? err.message : '登录失败'
  } finally {
    busy.value = false
  }
}

function connectIntranet() {
  intranetError.value = ''
  let raw = intranet.value.trim()
  if (!raw) {
    intranetError.value = '请输入内网团队的访问地址'
    return
  }
  if (!/^https?:\/\//i.test(raw)) raw = 'http://' + raw
  try {
    window.location.assign(new URL(raw).toString())
  } catch {
    intranetError.value = '地址格式不正确'
  }
}

async function clearRecord() {
  localStorage.removeItem(TEAM_KEY)
  localStorage.removeItem(ACCOUNT_KEY)
  account.value = ''
  code.value = ''
  open.value = false
  try { await authApi.logout() } catch { /* 已登出 */ }
  await loadTeams()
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
        <div class="login-wrap">
          <header class="login-head">
            <h1>登录</h1>
            <p>选择团队，输入访问码继续</p>
          </header>
          <div v-if="notice" class="login-notice">{{ notice }}</div>
          <form class="login-form" @submit.prevent="submit">
          <div class="login-row">
            <span class="login-key">登录团队</span>
            <div ref="selectRef" class="team-select">
              <button
                type="button"
                class="team-select-btn"
                :class="{ open }"
                :disabled="loading || busy"
                @click.stop="toggleOpen"
              >
                <span class="team-select-label">{{ activeTeam?.name || (loading ? '读取中…' : '选择团队') }}</span>
                <svg class="chevron" :class="{ open }" width="14" height="14" viewBox="0 0 16 16" fill="none">
                  <path d="M4 6L8 10L12 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </button>

              <div v-if="open" class="team-menu" @click.stop>
                <template v-if="intranetMode">
                  <div class="menu-label">内网团队地址</div>
                  <div class="intranet-input">
                    <input
                      v-model="intranet"
                      placeholder="http://10.0.0.8:5288"
                      @keyup.enter="connectIntranet"
                    />
                  </div>
                  <div v-if="intranetError" class="menu-error">{{ intranetError }}</div>
                  <div class="intranet-actions">
                    <button type="button" class="menu-btn" @click="intranetMode = false">返回</button>
                    <button type="button" class="menu-btn primary" @click="connectIntranet">连接</button>
                  </div>
                </template>

                <template v-else>
                  <div class="menu-label">已连接团队</div>
                  <button
                    v-for="item in teams"
                    :key="item.id"
                    type="button"
                    class="team-option"
                    :class="{ active: item.id === activeTeamId, missing: !item.exists }"
                    @click="selectTeam(item)"
                  >
                    <span class="team-avatar" :style="{ background: avatarColor(item.id) }">{{ item.name.slice(0, 1) }}</span>
                    <span class="team-option-name">{{ item.name }}</span>
                  </button>
                  <div v-if="!teams.length" class="menu-empty">暂无本机团队，请先注册</div>

                  <div class="menu-divider"></div>
                  <button type="button" class="menu-action" @click="intranetMode = true">
                    <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                      <path d="M2.5 6.5C3.6 4.9 5.2 4 8 4C10.8 4 12.4 4.9 13.5 6.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
                      <path d="M4.8 9C5.5 8.1 6.5 7.5 8 7.5C9.5 7.5 10.5 8.1 11.2 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
                      <circle cx="8" cy="11.8" r="1.3" fill="currentColor" />
                    </svg>
                    连接内网团队
                  </button>
                  <button type="button" class="menu-action muted" @click="clearRecord">
                    <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                      <path d="M3 4.5H13M6 4.5V3.2C6 2.5 6.5 2 7.2 2H8.8C9.5 2 10 2.5 10 3.2V4.5M4.5 4.5L5 12.8C5 13.5 5.5 14 6.2 14H9.8C10.5 14 11 13.5 11 12.8L11.5 4.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
                    </svg>
                    清除登录记录
                  </button>
                </template>
              </div>
            </div>
          </div>

          <div class="login-row">
            <span class="login-key">登录账号</span>
            <input v-model="account" list="login-members" placeholder="请输入账号" autocomplete="username" />
            <datalist id="login-members">
              <option v-for="item in members" :key="item.id" :value="item.name">
                {{ item.role ? ROLE_LABEL[item.role] || item.role : '' }}
              </option>
            </datalist>
          </div>

          <div class="login-row">
            <span class="login-key">访问码</span>
            <div class="code-wrap">
              <input
                v-model="code"
                :type="showCode ? 'text' : 'password'"
                maxlength="12"
                placeholder="请输入访问码"
                autocomplete="current-password"
                @keyup.enter="submit"
              />
              <button type="button" class="eye-btn" :title="showCode ? '隐藏访问码' : '显示访问码'" @click="showCode = !showCode">
                <svg v-if="showCode" width="18" height="18" viewBox="0 0 20 20" fill="none">
                  <path d="M2.5 10C4.2 6.8 6.8 5 10 5C13.2 5 15.8 6.8 17.5 10C15.8 13.2 13.2 15 10 15C6.8 15 4.2 13.2 2.5 10Z" stroke="currentColor" stroke-width="1.5" />
                  <circle cx="10" cy="10" r="2.4" stroke="currentColor" stroke-width="1.5" />
                </svg>
                <svg v-else width="18" height="18" viewBox="0 0 20 20" fill="none">
                  <path d="M2.5 10C4.2 6.8 6.8 5 10 5C13.2 5 15.8 6.8 17.5 10C15.8 13.2 13.2 15 10 15C6.8 15 4.2 13.2 2.5 10Z" stroke="currentColor" stroke-width="1.5" />
                  <circle cx="10" cy="10" r="2.4" stroke="currentColor" stroke-width="1.5" />
                  <path d="M3 3L17 17" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
                </svg>
              </button>
            </div>
          </div>

          <div class="login-actions">
            <router-link class="login-btn ghost" to="/register">注册</router-link>
            <button class="login-btn primary" type="submit" :disabled="busy || !canSubmit">
              {{ busy ? '登录中…' : '登录' }}
            </button>
          </div>

          <div v-if="error" class="login-msg">{{ error }}</div>
          </form>
        </div>
      </div>
    </div>
  </div>
</template>
