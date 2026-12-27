/**
 * 业务页面预加载脚本。
 *
 * 标签栏已改为独立的 chrome 视图（不再注入页面），页面侧无需承担任何
 * 标签栏职责。这里只保留服务端启动失败时的「重试」能力。
 */
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('folioHost', {
  /** 宿主标记：前端据此区分「桌面客户端」与「浏览器」 */
  isDesktop: true,
  /** 本地服务未就绪时，错误页点击「重试启动」 */
  retryServer() {
    ipcRenderer.send('folio:retry-server')
  },
  /**
   * 主进程菜单「检查更新」→ 当前页面弹窗。
   * 只做转发，具体检查与展示都在前端 @/utils/update 里。
   */
  onShowUpdate(callback) {
    if (typeof callback !== 'function') return
    ipcRenderer.on('folio:show-update', () => {
      try {
        callback()
      } catch (err) {
        console.error('[folio] 触发检查更新失败', err)
      }
    })
  },
  /**
   * 只读：当前页面所属标签的 id 与激活状态。
   * 供自动化验收脚本定位「当前激活标签」，不涉及任何页面行为。
   */
  tabInfo() {
    return ipcRenderer.invoke('folio:tab-info')
  }
})
