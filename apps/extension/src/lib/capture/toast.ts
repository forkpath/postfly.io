export type ToastTone = 'progress' | 'success' | 'problem'

/**
 * Shows one short message in the corner of the page. It runs inside the page (injected with
 * `scripting.executeScript`), so it must stay self-contained. The message sits in a shadow root:
 * the page's styles do not reach it and its styles do not leak out. A newer message replaces
 * the one on screen.
 */
export function showToastInPage(text: string, tone: ToastTone, lifeMs: number): void {
  const HOST_ID = 'postfly-capture-toast'
  document.getElementById(HOST_ID)?.remove()

  const host = document.createElement('div')
  host.id = HOST_ID
  host.style.cssText = 'all:initial;position:fixed;top:16px;right:16px;z-index:2147483647'
  const root = host.attachShadow({ mode: 'open' })

  const colors = { progress: '#52525b', success: '#15803d', problem: '#b91c1c' }
  const box = document.createElement('div')
  box.setAttribute('role', tone === 'problem' ? 'alert' : 'status')
  box.dataset.tone = tone
  box.style.cssText = [
    'display:flex',
    'align-items:center',
    'gap:8px',
    'max-width:340px',
    'padding:10px 14px',
    'border-radius:10px',
    'background:#fff',
    'color:#18181b',
    'border:1px solid #e4e4e7',
    'box-shadow:0 6px 24px rgba(0,0,0,.16)',
    'font:13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif'
  ].join(';')
  const dot = document.createElement('span')
  dot.style.cssText = `flex:none;width:8px;height:8px;border-radius:50%;background:${colors[tone]}`
  const label = document.createElement('span')
  label.textContent = text
  box.append(dot, label)
  root.append(box)
  document.documentElement.append(host)

  setTimeout(() => host.remove(), lifeMs)
}
