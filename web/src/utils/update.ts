/**
 * 版本更新检查（前端统一入口）。
 *
 * 服务端 `GET /api/update/check` 返回 { ok, current, update }，
 * update 里带 newer / version / assetUrl / error：
 *   - error 非空说明检查失败（仓库未公开、限流、网络不可达），界面要如实提示，
 *     不能静默吞掉——否则用户完全看不到「为什么没有更新提示」。
 */
import { reactive } from 'vue'
import { api } from '@/api/client'

export interface UpdateInfo {
  tag?: string
  version?: string
  url?: string
  assetUrl?: string
  notes?: string
  newer?: boolean
  current?: string
  error?: string
  /** 命中的更新通道：gitee / github */
  via?: string[]
}

export const updateState = reactive({
  /** 对话框是否打开 */
  open: false,
  /** 是否正在检查 */
  checking: false,
  /** 最近一次检查结果 */
  info: null as UpdateInfo | null,
  /** 检查失败原因（服务端返回或网络异常） */
  error: ''
})

/** 打开对话框并强制重新检查（忽略服务端 6 小时缓存） */
export async function openUpdateDialog(): Promise<void> {
  updateState.open = true
  await checkUpdate(true)
}

/** 执行一次检查；force=true 时跳过服务端缓存 */
export async function checkUpdate(force = false): Promise<void> {
  updateState.checking = true
  updateState.error = ''
  try {
    const res = await api.get<{ ok: boolean; current: string; update: UpdateInfo | null }>(
      '/api/update/check',
      force ? { force: 1 } : undefined
    )
    updateState.info = res.update
    updateState.error = String(res.update?.error || '')
  } catch (err) {
    updateState.info = null
    updateState.error = `检查失败：${String((err as Error)?.message || err)}`
  } finally {
    updateState.checking = false
  }
}

/** 打开当前平台的安装包直链；没有直链时退回 Release 页面 */
export function openDownload(): void {
  const info = updateState.info
  if (!info) return
  const url = info.assetUrl || info.url
  if (!url) return
  window.open(url, '_blank')
}

/** 应用当前版本（服务端只读接口，轻量、不触发 Gitee 访问） */
export async function fetchAppVersion(): Promise<string> {
  try {
    const res = await api.get<{ ok: boolean; version: string }>('/api/version')
    return String(res.version || '')
  } catch {
    return ''
  }
}

/**
 * 桌面客户端菜单「检查更新」→ 主进程 → 当前页面。
 * 只有 Electron 客户端里有这个桥，浏览器端直接跳过。
 */
export function bindDesktopUpdateTrigger(): void {
  const host = window.folioHost
  if (!host?.onShowUpdate) return
  host.onShowUpdate(() => { void openUpdateDialog() })
}
