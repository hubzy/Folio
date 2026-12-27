/**
 * 标签栏（chrome 视图）预加载脚本。
 *
 * chrome 视图是一个独立的 WebContentsView，只负责渲染顶部标签栏，
 * 与业务页面完全隔离，因此这里只暴露两个极小的能力：
 *   - command(cmd, arg)：把用户操作转发给主进程
 *   - onState(cb)：接收主进程推送的标签栏状态
 */
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('chromeHost', {
  command(cmd, arg) {
    ipcRenderer.send('folio:chrome-command', { cmd, arg })
  },
  onState(callback) {
    if (typeof callback !== 'function') return
    ipcRenderer.on('folio:chrome-state', (_event, state) => {
      try {
        callback(state)
      } catch (err) {
        console.error('[folio] 标签栏状态渲染失败', err)
      }
    })
  },
  /** 整窗截图（仅开启调试端口的验收构建可用） */
  captureWindow() {
    return ipcRenderer.invoke('folio:capture-window')
  }
})
