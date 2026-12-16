import { useRef, useState } from 'react'
import { blobToImg, prepPhoto } from '@/lib/storage/photoStore.js'
import { floodRemove, aiRemove, canFlood } from '@/lib/image/bgRemove.js'

// Product photo: picking, background removal (flood fill / AI) and the stored blobs.
export default function usePhoto(c) {
  const { say, setTab } = c
  const [img, setImg] = useState(null)
  // original (uncut) photo, used by the full-bleed 'Mbi foto' templates when the background was removed
  const [imgOrig, setImgOrig] = useState(null)
  // blob = photo the templates use (cut-out PNG after background removal), orig = the photo as uploaded
  // (only kept while the background is removed, so "Rikthe origjinalin" works after reload); dirty = not yet on server
  const photoRef = useRef({ blob: null, orig: null, dirty: false })
  const [bg, setBg] = useState({ removed: false, smooth: false, busy: '', progress: 0 }) // background-removal UI state
  const [photoMissing, setMissingState] = useState(false)   // reopened draft whose photo was never saved
  const missingRef = useRef(false)
  const setPhotoMissing = (v) => { missingRef.current = v; setMissingState(v) }

  // Picked product photo: downscaled once (max 1600 px, PNG kept if transparent) and kept as a Blob,
  // so drafts store exactly what the editor shows.
  // Solid/gradient backgrounds (any colour) are removed automatically with the fast flood fill;
  // the Photo step then shows the result with "Hiq sfondin" / "Rikthe origjinalin" (and the AI for busy backgrounds).
  async function applyPhoto(blob, orig) {
    const im = await blobToImg(blob)
    let io = null; if (orig) { try { io = await blobToImg(orig) } catch {} }
    photoRef.current = { blob, orig: orig || null, dirty: true }; setImg(im); setImgOrig(io)
  }
  async function onPhoto(e) {
    const f = e.target.files?.[0]; if (!f) return
    e.target.value = ''
    try {
      const b = await prepPhoto(f)
      setBg({ removed: false, smooth: false, busy: 'flood', progress: 0 })
      let cut = null, a = { smooth: false, alpha: false }
      try { a = await canFlood(b); if (a.smooth) cut = await floodRemove(b) } catch (err) { console.error(err) }
      await applyPhoto(cut || b, cut ? b : null)
      c.setPublished(null); c.setIgLink('')
      setBg({ removed: Boolean(cut) || a.alpha, smooth: a.smooth, busy: '', progress: 0 })
      setTab('foto'); setPhotoMissing(false)
      if (cut) say('Sfondi u hoq automatikisht')
    } catch { setBg((s) => ({ ...s, busy: '' })); say('Fotoja nuk u lexua – provo një tjetër') }
  }
  // on = remove the background (fast flood fill, or the AI for busy backgrounds / when ai = true); off = original
  async function setBgRemoved(on, ai = false) {
    const cur = photoRef.current; if (!cur.blob || bg.busy) return
    if (!on) { if (cur.orig) { await applyPhoto(cur.orig, null); setBg((s) => ({ ...s, removed: false })) } return }
    const src = cur.orig || cur.blob
    setBg((s) => ({ ...s, busy: ai ? 'ai' : 'flood', progress: 0 }))
    try {
      let out = null
      if (!ai) out = await floodRemove(src, { force: true })
      if (!out) { ai = true; setBg((s) => ({ ...s, busy: 'ai' })); out = await aiRemove(src, (v) => setBg((s) => ({ ...s, progress: v }))) }
      await applyPhoto(out, src); setBg((s) => ({ ...s, removed: true, busy: '' }))
      say(ai ? 'Sfondi u hoq (AI)' : 'Sfondi u hoq')
    } catch (err) { console.error(err); setBg((s) => ({ ...s, busy: '' })); say('Heqja e sfondit dështoi – provo përsëri') }
  }

  return { img, setImg, imgOrig, setImgOrig, bg, setBg, photoRef, photoMissing, setPhotoMissing, onPhoto, setBgRemoved, photoBlob: () => photoRef.current }
}
