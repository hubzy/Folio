/**
 * 预加载脚本：向每个标签页暴露宿主控制桥。
 *
 * - setFolioTitle：页面文档标题变化时同步到标签栏
 * - folioNavigate：页面内主动让宿主开新标签（备用通道）
 */
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('folioHost', {
  setFolioTitle(title) {
    ipcRenderer.send('folio:title', typeof title === 'string' ? title.slice(0, 120) : '')
  },
  folioNavigate(url) {
    if (typeof url === 'string' && url) ipcRenderer.send('folio:open-url', url)
  },
  newTab() {
    ipcRenderer.send('folio:command', 'newTab')
  },
  activateTab(id) {
    ipcRenderer.send('folio:command', { cmd: 'activateTab', id })
  },
  closeTab(id) {
    ipcRenderer.send('folio:command', { cmd: 'closeTab', id })
  },
  goBack() {
    ipcRenderer.send('folio:command', 'goBack')
  },
  goForward() {
    ipcRenderer.send('folio:command', 'goForward')
  }
})