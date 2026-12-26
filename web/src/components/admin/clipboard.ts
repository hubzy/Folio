import { useUiStore } from '@/stores/ui'

/** 与旧版 AH.copyText 一致：优先 Clipboard API，失败回退 execCommand，成功统一提示 */
export async function copyText(text: string): Promise<void> {
  const ui = useUiStore()
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    document.body.appendChild(area)
    area.select()
    document.execCommand('copy')
    area.remove()
  }
  ui.toast('已复制到剪贴板', 'ok')
}
