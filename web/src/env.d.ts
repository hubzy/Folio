/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
  export default component
}

/** 桌面客户端 preload 注入的宿主桥（只有 Electron 客户端里才有） */
interface FolioHostBridge {
  /** 是否运行在 Folio 桌面客户端内 */
  isDesktop?: boolean
  /** 本地服务未就绪时重新拉起服务 */
  retryServer?(): void
  /** 只读：当前页面所属标签的 id 与激活状态 */
  tabInfo?(): Promise<{ id: number; active: boolean; title: string; url: string } | null>
  /** 主进程菜单「检查更新」→ 页面弹窗 */
  onShowUpdate?(callback: () => void): void
}

interface Window {
  folioHost?: FolioHostBridge
}
