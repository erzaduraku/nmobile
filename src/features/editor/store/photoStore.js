import { create } from 'zustand'
import { blobToImg, prepPhoto } from '@/lib/storage/photoStore.js'
import { floodRemove, aiRemove, canFlood } from '@/lib/image/bgRemove.js'
import { say } from '@/features/ui/store/toastStore.js'
import { useDesignStore } from './designStore.js'
import { useInstagramStore } from '@/features/instagram/store/instagramStore.js'
import { reportError } from '@/lib/errors.js'

// blob = photo the templates use (cut-out PNG after background removal), orig = the photo as uploaded
// (only kept while the background is removed, so "Rikthe origjinalin" works after reload); dirty = not yet on server
// A plain ref object (not state): queued/debounced saves always read the latest value.
export const photoRef = { current: { blob: null, orig: null, dirty: false } }

const setter = (set, k) => (v) => set((s) => ({ [k]: typeof v === 'function' ? v(s[k]) : v }))

// Product photo: picking, background removal (flood fill / AI) and the stored blobs.
export const usePhotoStore = create((set, get) => ({
  img: null,
  // original (uncut) photo, used by the full-bleed 'Mbi foto' templates when the background was removed
  imgOrig: null,
  bg: { removed: false, smooth: false, busy: '', progress: 0 }, // background-removal UI state
  photoMissing: false, // reopened draft whose photo was never saved

  setImg: setter(set, 'img'),
  setImgOrig: setter(set, 'imgOrig'),
  setBg: setter(set, 'bg'),
  setPhotoMissing: setter(set, 'photoMissing'),
  photoBlob: () => photoRef.current,

  // Picked product photo: downscaled once (max 1600 px, PNG kept if transparent) and kept as a Blob,
  // so drafts store exactly what the editor shows.
  // Solid/gradient backgrounds (any colour) are removed automatically with the fast flood fill;
  // the Photo step then shows the result with "Hiq sfondin" / "Rikthe origjinalin" (and the AI for busy backgrounds).
  applyPhoto: async (blob, orig) => {
    const im = await blobToImg(blob)
    let io = null
    if (orig) {
      try {
        io = await blobToImg(orig)
      } catch (e) {
        reportError(e, 'photo.original')
      }
    }
    photoRef.current = { blob, orig: orig || null, dirty: true }
    set({ img: im, imgOrig: io })
  },
  onPhoto: async (e) => {
    const { setBg, applyPhoto, setPhotoMissing } = get()
    const f = e.target.files?.[0]
    if (!f) return
    e.target.value = ''
    try {
      const b = await prepPhoto(f)
      setBg({ removed: false, smooth: false, busy: 'flood', progress: 0 })
      let cut = null,
        a = { smooth: false, alpha: false }
      try {
        a = await canFlood(b)
        if (a.smooth) cut = await floodRemove(b)
      } catch (err) {
        console.error(err)
      }
      await applyPhoto(cut || b, cut ? b : null)
      useInstagramStore.getState().setPublished(null)
      useInstagramStore.getState().setIgLink('')
      setBg({ removed: Boolean(cut) || a.alpha, smooth: a.smooth, busy: '', progress: 0 })
      useDesignStore.getState().setTab('foto')
      setPhotoMissing(false)
      if (cut) say('Sfondi u hoq automatikisht')
    } catch {
      setBg((s) => ({ ...s, busy: '' }))
      say('Fotoja nuk u lexua – provo një tjetër')
    }
  },
  // on = remove the background (fast flood fill, or the AI for busy backgrounds / when ai = true); off = original
  setBgRemoved: async (on, ai = false) => {
    const { setBg, applyPhoto } = get()
    const cur = photoRef.current
    if (!cur.blob || get().bg.busy) return
    if (!on) {
      if (cur.orig) {
        await applyPhoto(cur.orig, null)
        setBg((s) => ({ ...s, removed: false }))
      }
      return
    }
    const src = cur.orig || cur.blob
    setBg((s) => ({ ...s, busy: ai ? 'ai' : 'flood', progress: 0 }))
    try {
      let out = null
      if (!ai) out = await floodRemove(src, { force: true })
      if (!out) {
        ai = true
        setBg((s) => ({ ...s, busy: 'ai' }))
        out = await aiRemove(src, (v) => setBg((s) => ({ ...s, progress: v })))
      }
      await applyPhoto(out, src)
      setBg((s) => ({ ...s, removed: true, busy: '' }))
      say(ai ? 'Sfondi u hoq (AI)' : 'Sfondi u hoq')
    } catch (err) {
      console.error(err)
      setBg((s) => ({ ...s, busy: '' }))
      say('Heqja e sfondit dështoi – provo përsëri')
    }
  },
}))

export const resetPhotoStore = () => {
  photoRef.current = { blob: null, orig: null, dirty: false }
  usePhotoStore.setState(usePhotoStore.getInitialState(), true)
}
