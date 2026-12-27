/**
 * 桌面客户端（FolioLauncher）宿主环境判断与打开链接的统一入口。
 *
 * 桌面客户端顶部有标签栏：window.open 会被宿主接管为新标签打开，
 * 浏览器里保持原有的新标签页行为。
 */
export function isDesktopHost(): boolean {
  return /FolioHost\//.test(navigator.userAgent)
}

/**
 * 打开一个链接：新标签（客户端内由宿主开成 tab），被拦截时退化为当前页跳转
 */
export function openLink(url: string): void {
  const win = window.open(url, '_blank')
  if (!win) location.href = url
}