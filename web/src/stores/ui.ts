import { defineStore } from 'pinia'
import type { Mode } from '@/api/types'

export interface ToastItem {
  id: number
  text: string
  type: 'ok' | 'err' | 'info'
}

export interface ConfirmOptions {
  title: string
  message: string
  okText?: string
  cancelText?: string
  danger?: boolean
}

let seq = 0
let confirmResolver: ((value: boolean) => void) | null = null

const MODE_KEY = 'ah.mode'
const SIDEBAR_KEY = 'ah.sidebar'

export const useUiStore = defineStore('ui', {
  state: () => ({
    toasts: [] as ToastItem[],
    userMenuOpen: false,
    // 与旧版一致：三种模式只是界面透镜，服务端权限不变
    mode: 'design' as Mode,
    sidebarWidth: Number(localStorage.getItem(SIDEBAR_KEY) || 236) || 236,
    // 全局弹层：项目设置与文件夹设置（旧版从侧栏、卡片、工作台共用同一个弹窗）
    settingsProjectId: '',
    categoryDialogOpen: false,
    categoryDialogId: '',
    groupDialogProjectId: '',
    // 全局样式化确认框（替代 window.confirm，形态与旧版 AH.confirm 一致）
    confirmOptions: null as ConfirmOptions | null
  }),
  actions: {
    toast(text: string, type: ToastItem['type'] = 'info', duration = 2600) {
      const id = ++seq
      this.toasts.push({ id, text, type })
      window.setTimeout(() => this.dismiss(id), duration)
      return id
    },
    dismiss(id: number) {
      this.toasts = this.toasts.filter(item => item.id !== id)
    },
    toggleUserMenu(open?: boolean) {
      this.userMenuOpen = open === undefined ? !this.userMenuOpen : open
    },
    initMode(modes: Mode[], canWrite: boolean, defaultMode?: Mode) {
      const saved = localStorage.getItem(MODE_KEY) as Mode | null
      const list = modes.length ? modes : (['design'] as Mode[])
      let next: Mode
      if (saved && list.includes(saved)) next = saved
      else next = defaultMode && list.includes(defaultMode) ? defaultMode : list[0]
      if (next === 'design' && !canWrite) next = defaultMode && list.includes(defaultMode) ? defaultMode : 'preview'
      this.mode = next
      document.body.dataset.mode = next
    },
    setMode(mode: Mode, modes: Mode[]) {
      if (!modes.includes(mode)) return
      this.mode = mode
      localStorage.setItem(MODE_KEY, mode)
      document.body.dataset.mode = mode
    },
    setSidebarWidth(width: number) {
      this.sidebarWidth = width
      localStorage.setItem(SIDEBAR_KEY, String(width))
    },
    openProjectSettings(id: string) {
      this.settingsProjectId = id
    },
    closeProjectSettings() {
      this.settingsProjectId = ''
    },
    openCategory(id = '') {
      this.categoryDialogId = id
      this.categoryDialogOpen = true
    },
    closeCategory() {
      this.categoryDialogOpen = false
      this.categoryDialogId = ''
    },
    openNewGroup(projectId: string) {
      this.groupDialogProjectId = projectId
    },
    closeNewGroup() {
      this.groupDialogProjectId = ''
    },
    confirm(options: ConfirmOptions): Promise<boolean> {
      if (confirmResolver) confirmResolver(false)
      this.confirmOptions = options
      return new Promise(resolve => {
        confirmResolver = resolve
      })
    },
    resolveConfirm(value: boolean) {
      this.confirmOptions = null
      const resolve = confirmResolver
      confirmResolver = null
      resolve?.(value)
    }
  }
})
