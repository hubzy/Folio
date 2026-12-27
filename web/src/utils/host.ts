/**
 * 桌面客户端（FolioLauncher）宿主环境判断与打开链接的统一入口。
 *
 * 桌面客户端顶部有标签栏：window.open 会被宿主接管为新标签打开，
 * 浏览器里保持原有的新标签页行为。
 */

/**
 * 是否运行在 Folio 桌面客户端内。
 * 宿主 preload 直接给标记最可靠；UA 里的 FolioHost/ 标识作为兜底。
 */
export function isDesktopHost(): boolean {
  if (window.folioHost?.isDesktop) return true
  return /FolioHost\//.test(navigator.userAgent)
}

/**
 * 打开一个链接：客户端内由宿主开成新标签；浏览器里保持新标签页行为，
 * 被拦截时退化为当前页跳转。
 *
 * 注意（桌面客户端）：宿主通过 setWindowOpenHandler 接管了 window.open，
 * 由宿主自己开新标签，因此 window.open 必然返回 null —— 这是**预期行为**，
 * 不能当成「被拦截」再去兜底 location.href = url，否则会出现
 * 「新标签打开 + 当前标签也被导航走」的重复打开。
 */
export function openLink(url: string): void {
  if (isDesktopHost()) {
    window.open(url, '_blank')
    return
  }
  const win = window.open(url, '_blank')
  if (!win) location.href = url
}
