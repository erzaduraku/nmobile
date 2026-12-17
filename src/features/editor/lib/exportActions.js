import { renderTo, fontsReady } from '@/features/templates/index.js'
import { say } from '@/features/ui/store/toastStore.js'
import { useDesignStore, getTheme, getRenderData } from '@/features/editor/store/designStore.js'
import { getCaption, copyCaption } from '@/features/editor/store/captionStore.js'
import { useDraftStore } from '@/features/drafts/store/draftStore.js'

// Rendering / exporting the current design (plain functions: they read the stores when called).

export function thumb(q = 0.25) {
  const { tpl, type } = useDesignStore.getState()
  const c = document.createElement('canvas'); renderTo(c, tpl, type, getTheme(), getRenderData(), q); return c
}
// Full-size render, as sent to Instagram
export async function fullCanvas() {
  const c = document.createElement('canvas'); await fontsReady()
  const { tpl, type } = useDesignStore.getState()
  renderTo(c, tpl, type, getTheme(), getRenderData(), 1); return c
}
export async function makeBlob() { const c = await fullCanvas(); return new Promise((res) => c.toBlob(res, 'image/png')) }
const fileName = () => { const { model, type } = useDesignStore.getState(); return `nmobile-${(model || 'postim').replace(/[^\w-]+/g, '-').toLowerCase()}-${type}.png` }
async function exportBlob() { const { setExporting } = useDraftStore.getState(); setExporting(true); try { return await makeBlob() } finally { setExporting(false) } }

export async function download() {
  const b = await exportBlob(); useDraftStore.getState().remember(b); const url = URL.createObjectURL(b)
  const a = document.createElement('a'); a.href = url; a.download = fileName(); document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 3000); say('Fotoja u shkarkua')
}
export async function share() {
  await copyCaption(true)
  const b = await exportBlob(); const file = new File([b], fileName(), { type: 'image/png' })
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], text: getCaption() }); useDraftStore.getState().remember(b); say('Caption-i u kopjua – ngjite në Instagram') } catch (e) { if (e.name !== 'AbortError') say('Ndarja dështoi') }
  } else { await download(); say('Fotoja u shkarkua dhe caption-i u kopjua') }
}
