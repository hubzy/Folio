import { defineStore } from 'pinia'
import { authApi, stateApi } from '@/api/resources'
import { ApiError } from '@/api/client'
import type { Caps, Member, StatePayload } from '@/api/types'
import { useWorkspaceStore } from './workspace'

const ROLE_LABEL: Record<string, string> = {
  owner: '所有者',
  admin: '管理员',
  design: '设计',
  dev: '开发',
  preview: '预览'
}

export const useSessionStore = defineStore('session', {
  state: () => ({
    me: null as Member | null,
    caps: null as Caps | null,
    loaded: false,
    loading: false,
    error: ''
  }),
  getters: {
    isLoggedIn: state => Boolean(state.me),
    roleLabel: state => ROLE_LABEL[state.me?.role || 'preview']
  },
  actions: {
    applyState(payload: StatePayload) {
      this.me = payload.me
      this.caps = payload.caps
      this.loaded = true
      useWorkspaceStore().setData(payload)
    },
    async bootstrap(force = false) {
      if (this.loaded && !force) return this.me
      this.loading = true
      this.error = ''
      try {
        const payload = await stateApi.get()
        this.applyState(payload)
        return this.me
      } catch (err) {
        this.me = null
        this.caps = null
        this.loaded = true
        if (!(err instanceof ApiError) || err.status !== 401) {
          this.error = err instanceof Error ? err.message : '加载失败'
        }
        return null
      } finally {
        this.loading = false
      }
    },
    async login(teamId: string, member: string, code: string) {
      await authApi.login(member, code, teamId)
      const payload = await stateApi.get()
      this.applyState(payload)
      return this.me
    },
    async logout() {
      try {
        await authApi.logout()
      } finally {
        this.me = null
        this.caps = null
        this.loaded = true
        useWorkspaceStore().reset()
      }
    },
    canWrite() {
      return Boolean(this.caps?.canWrite)
    },
    canManage() {
      return Boolean(this.caps?.canManage)
    }
  }
})
