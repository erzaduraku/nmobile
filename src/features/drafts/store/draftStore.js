import { create } from 'zustand'
import { DEFAULT_CAPTION_OPTS } from '@/features/editor/lib/caption.js'
import { EMPTY_X } from '@/features/editor/lib/fields.js'
import { thumb } from '@/features/editor/lib/exportActions.js'
import { savePost, deletePost, postStatus } from '@/features/posts/api/postsApi.js'
import { localPosts, writeLocal, saveLocalRow, removeLocal, newId } from '@/features/posts/lib/localPosts.js'
import { toBlob } from '@/lib/image/imageUtils.js'
import { canFlood } from '@/lib/image/bgRemove.js'
import { idbPut, idbGet, idbDel, photoKey, blobToImg, blobToDataURL, dataURLToBlob, fetchBlob } from '@/lib/storage/photoStore.js'
import { say } from '@/features/ui/store/toastStore.js'
import { useAuthStore } from '@/features/auth/store/authStore.js'
import { useDesignStore } from '@/features/editor/store/designStore.js'
import { usePhotoStore, photoRef } from '@/features/editor/store/photoStore.js'
import { useCaptionStore, getCaption } from '@/features/editor/store/captionStore.js'
import { useSettingsStore } from '@/features/settings/store/settingsStore.js'
import { useInstagramStore } from '@/features/instagram/store/instagramStore.js'
import { refreshPosts } from '@/features/posts/store/postsStore.js'
import { reportError } from '@/lib/errors.js'

const D = () => useDesignStore.getState(),
  P = () => usePhotoStore.getState(),
  C = () => useCaptionStore.getState(),
  I = () => useInstagramStore.getState()

// Draft/post identity and its product photos. Refs (not state) so queued/debounced saves
// always see the latest values. id = client uuid of the row (server and device).
export const idRef = { current: null }
export const pathsRef = { current: {} } // { image_path, photo_path, photo2_path } on the server row
export const photo2Saved = { current: '' } // x.photo2 value last uploaded to the server row
export const restoring = { current: false } // state is being loaded from a saved post (no autosave)
export const draftT = { current: null },
  dirty = { current: false }
const warned = { current: false }
// One save at a time (autosave + manual save + export must not race)
const saveQ = { current: Promise.resolve() }

// The draft row of the design being edited: save queue, autosave state, reopening / starting posts.
export const useDraftStore = create((set) => ({
  draftId: null,
  draftState: '', // '' | 'saving' | 'saved'
  opening: null, // id of the post being reopened
  exporting: false, // the image blob is being rendered (Shkarko / Shpërndaj)
  setDraftId: (draftId) => set({ draftId }),
  setExporting: (exporting) => set({ exporting }),

  // Download/share -> 'exported'; only a successful direct Instagram publish (has a media id) -> 'posted'
  remember: async (blob, ig) => {
    if (!ig?.ig_media_id && I().published) return // download/share of an already posted design: no extra "Shkarkuar" row
    clearTimeout(draftT.current)
    dirty.current = false
    await persist(ig?.ig_media_id ? 'posted' : 'exported', blob, ig)
    refreshPosts()
  },
  saveDraft: async (silent) => {
    if (!P().img) return
    clearTimeout(draftT.current)
    dirty.current = false
    set({ draftState: 'saving' })
    await persist('draft')
    set({ draftState: 'saved' })
    refreshPosts()
    if (!silent) say('U ruajt si draft')
  },
  reuse: async (p) => {
    set({ opening: p.id })
    try {
      await saveQ.current
      const [b1, b2, b0] = await Promise.all([photoOf(p, 'photo'), photoOf(p, 'photo2'), photoOf(p, 'orig')])
      let im = null
      if (b1) {
        try {
          im = await blobToImg(b1)
        } catch (e) {
          reportError(e, 'draft.restoreImage')
        }
      }
      let p2 = ''
      if (b2) {
        try {
          p2 = await blobToDataURL(b2)
        } catch (e) {
          reportError(e, 'draft.restorePhoto2')
        }
      }
      const pst = postStatus(p),
        isDraft = pst !== 'posted' // drafts and exported posts are edited in place
      clearTimeout(draftT.current)
      dirty.current = false
      restoring.current = true // state below is loaded, not edited: no autosave (cleared in finally)
      I().setPublished(pst === 'posted' ? { id: p.id, ig_media_id: p.ig_media_id || null, permalink: p.ig_permalink || null } : null)
      I().setIgLink(pst === 'posted' ? p.ig_permalink || '' : '')
      const d = D()
      useDesignStore.setState({ model: p.model || '', price: p.price || '', offer: p.offer || '', info: p.info || '', cta: p.cta || '' })
      d.setSpec(p.spec || '')
      const { caption_opts: co, ...ex } = p.extra || {}
      // caption: the saved text is kept when it was edited by hand; otherwise it is regenerated with the saved style
      if (co) {
        C().setCapOptsState({
          ...DEFAULT_CAPTION_OPTS,
          style: co.style || DEFAULT_CAPTION_OPTS.style,
          price: co.price !== false,
          contact: co.contact !== false,
          tags: co.tags || DEFAULT_CAPTION_OPTS.tags,
        })
        C().setVariant(Number(co.variant) || 0)
      }
      C().setCaptionEdited(Boolean(co?.edited && p.caption))
      if (co?.edited && p.caption) C().setCaption(p.caption)
      d.setXAll({ ...EMPTY_X, ...ex, photo2: p2 })
      useDesignStore.setState({ code: p.model_code || '', region: p.region || '', noActive: Boolean(p.no_active), tpl: p.template || 'hero', type: p.type || 'post', theme: p.theme || 'standard' })
      // Draft: keep editing the same row. Posted: edits become a new draft (new id, own copies).
      idRef.current = isDraft ? p.id : null
      pathsRef.current =
        isDraft && !p.pending ? { image_path: p.image_path || null, photo_path: p.photo_path || null, photo2_path: p.photo2_path || null, photo_orig_path: p.photo_orig_path || null } : {}
      photoRef.current = { blob: im ? b1 : null, orig: im ? b0 || null : null, dirty: im ? !(isDraft && p.photo_path) : false }
      let io = null
      if (im && b0) {
        try {
          io = await blobToImg(b0)
        } catch (e) {
          reportError(e, 'draft.restoreOriginal')
        }
      }
      P().setImgOrig(io)
      // Older photos with a solid background (white box): offer the same "Hiq sfondin" toggle
      let smooth = false,
        cut = Boolean(b0)
      if (im && !b0) {
        try {
          const a = await canFlood(b1)
          smooth = a.smooth
          cut = a.alpha
        } catch (e) {
          reportError(e, 'draft.restoreCutout')
        }
      }
      P().setBg({ removed: cut, smooth, busy: '', progress: 0 })
      photo2Saved.current = isDraft && p.photo2_path ? p2 : ''
      set({ draftId: isDraft ? p.id : null, draftState: '' })
      P().setImg(im)
      P().setPhotoMissing(!im)
      const offerBg = im && !cut && smooth
      d.setTab(im && !offerBg ? 'detajet' : 'foto')
      say(
        offerBg
          ? 'Mund ta heqësh sfondin e fotos me “Hiq sfondin”'
          : im
            ? pst === 'draft'
              ? 'Drafti u hap'
              : pst === 'exported'
                ? 'Postimi u hap'
                : 'Të dhënat u ngarkuan'
            : 'Fotoja e produktit mungon – ngarkoje përsëri, të dhënat u ruajtën'
      )
    } finally {
      set({ opening: null })
      setTimeout(() => {
        restoring.current = false
      }, 150)
    }
  },
  newPost: () => {
    I().setPublished(null)
    I().setIgLink('')
    idRef.current = null
    pathsRef.current = {}
    photoRef.current = { blob: null, orig: null, dirty: false }
    photo2Saved.current = ''
    P().setImgOrig(null)
    P().setBg({ removed: false, smooth: false, busy: '', progress: 0 })
    set({ draftId: null, draftState: '' })
    P().setPhotoMissing(false)
    D().setSpec('')
    D().setXAll(EMPTY_X)
    useDesignStore.setState({ theme: 'standard', tpl: 'hero', model: '', price: '', offer: '', code: '', region: '', noActive: false })
    C().setCaptionEdited(false)
    dirty.current = false
  },
  removePost: async (p) => {
    const user = useAuthStore.getState().user
    if (user && !p.pending) {
      try {
        await deletePost(p)
      } catch {
        say('Fshirja dështoi')
        return
      }
    }
    removeLocal(p.id)
    if (p.id === idRef.current) {
      detachRow()
      set({ draftId: null })
    }
    refreshPosts()
  },
}))

// The open design stops being tied to its row: the next save creates a new row with its own photo copies.
export function detachRow() {
  idRef.current = null
  pathsRef.current = {}
  photoRef.current.dirty = Boolean(photoRef.current.blob)
  photo2Saved.current = ''
}

// photo2 is kept out of `extra` (it is stored as a file, see persistNow)
export function metaNow(status) {
  const { model, price, offer, spec, info, cta, code, region, noActive, x, tpl, type, theme } = D(),
    { capOpts, variant, captionEdited } = C()
  return {
    model,
    price,
    offer,
    spec,
    info,
    cta,
    model_code: code,
    region,
    no_active: noActive,
    extra: { ...x, photo2: '', caption_opts: { ...capOpts, variant, edited: captionEdited } },
    template: tpl,
    type,
    theme,
    caption: getCaption(),
    status,
  }
}
async function persistNow(status, blob, igExtra) {
  const user = useAuthStore.getState().user,
    setDraftId = useDraftStore.getState().setDraftId
  const meta = { ...metaNow(status), ...(igExtra || {}) }
  if (!idRef.current) idRef.current = newId()
  const id = idRef.current,
    p2 = D().x.photo2 || '',
    now = new Date().toISOString()
  let serverOk = false
  if (user) {
    try {
      const files = { preview: blob || (await toBlob(thumb(0.4), 'image/jpeg', 0.8)) }
      if (photoRef.current.dirty) {
        files.photo = photoRef.current.blob || null
        files.photoOrig = photoRef.current.orig || null
      }
      if (p2 !== photo2Saved.current) files.photo2 = p2 ? await dataURLToBlob(p2) : null
      pathsRef.current = await savePost(user.id, id, meta, files, pathsRef.current)
      photoRef.current.dirty = false
      photo2Saved.current = p2
      serverOk = true
      warned.current = false
      removeLocal(id) // an older device-only copy of this draft is now on the server
    } catch (e) {
      console.error('Saving the post to Supabase failed, keeping it on this device', e)
      if (!warned.current) {
        warned.current = true
        say('Serveri nuk u arrit – u ruajt vetëm në pajisje')
      }
    }
  }
  if (!serverOk && status === 'scheduled') throw new Error('serveri nuk u arrit') // planned posts live only on the server
  if (!serverOk) {
    const prev = localPosts().find((r) => r.id === id)
    try {
      if (photoRef.current.blob) await idbPut(photoKey(id), photoRef.current.blob)
      if (photoRef.current.orig) await idbPut(photoKey(id, 'orig'), photoRef.current.orig)
      else await idbDel(photoKey(id, 'orig'))
      if (p2) await idbPut(photoKey(id, 'photo2'), await dataURLToBlob(p2))
      else await idbDel(photoKey(id, 'photo2'))
    } catch (e) {
      console.error('IndexedDB', e)
    }
    let url = ''
    try {
      url = thumb().toDataURL('image/jpeg', 0.75)
    } catch (e) {
      reportError(e, 'draft.thumb')
    }
    saveLocalRow({ id, created_at: prev?.created_at || now, updated_at: now, ...meta, url, hasPhoto: Boolean(photoRef.current.blob), pending: user ? user.id : undefined, image_path: undefined })
  }
  if (status !== 'posted' && status !== 'scheduled')
    setDraftId(id) // draft / exported: later edits keep updating this row
  else {
    detachRow()
    setDraftId(null)
  } // published / planned rows are not changed by later edits: further edits become a new draft with its own photo copies
  return serverOk || !user
}
// The single save queue: autosave, manual save, export and publish all go through here
export const persist = (...a) =>
  (saveQ.current = saveQ.current
    .then(() => persistNow(...a))
    .catch((e) => {
      console.error(e)
      return false
    }))

// Stored photo of a row: device copy (IndexedDB) first, then the server file, then legacy inline dataURLs.
async function photoOf(p, which) {
  const local = await idbGet(photoKey(p.id, which))
  if (local) return local
  if (which === 'orig') return p.pending ? null : fetchBlob(p.photoOrigUrl)
  return which === 'photo' ? fetchBlob(p.photoUrl) : fetchBlob(p.photo2Url || p.extra?.photo2 || '')
}

// One-time move of photos that older versions kept as dataURLs inside localStorage into IndexedDB.
export async function migrateLegacyPhotos() {
  const moved = {}
  for (const p of localPosts()) {
    const m = {}
    if (typeof p.photoUrl === 'string' && p.photoUrl.startsWith('data:')) {
      try {
        await idbPut(photoKey(p.id), await dataURLToBlob(p.photoUrl))
        m.photoUrl = undefined
        m.hasPhoto = true
      } catch (e) {
        reportError(e, 'draft.migratePhoto')
      }
    }
    if (typeof p.extra?.photo2 === 'string' && p.extra.photo2.startsWith('data:')) {
      try {
        await idbPut(photoKey(p.id, 'photo2'), await dataURLToBlob(p.extra.photo2))
        m.extra = { ...p.extra, photo2: '' }
      } catch (e) {
        reportError(e, 'draft.migratePhoto2')
      }
    }
    if (Object.keys(m).length) moved[p.id] = m
  }
  if (Object.keys(moved).length) writeLocal(localPosts().map((p) => (moved[p.id] ? { ...p, ...moved[p.id] } : p)))
}

// Autoruajtje e draftit (pas 2.5 s pa ndryshime): one debounced watcher over the design, photo and caption stores.
const designSig = () => {
  const d = D()
  return [P().img, d.model, d.price, d.offer, d.spec, d.info, d.cta, d.code, d.region, d.noActive, d.x, d.tpl, d.type, d.theme]
}
const captionSig = () => [getCaption(), C().captionEdited, C().capOpts]
const differs = (a, b) => a.some((v, i) => v !== b[i])
export function initAutosave() {
  let prevD = designSig(),
    prevC = captionSig(),
    queued = false
  const arm = () => {
    dirty.current = true
    clearTimeout(draftT.current)
    draftT.current = setTimeout(() => {
      if (dirty.current) useDraftStore.getState().saveDraft(true)
    }, 2500)
  }
  const check = () => {
    queued = false
    const d = designSig(),
      c = captionSig(),
      designChanged = differs(d, prevD),
      captionChanged = differs(c, prevC)
    prevD = d
    prevC = c
    if (restoring.current || !P().img) return // state is being loaded from a saved post (reuse) / nothing to save yet
    if (designChanged) {
      if (I().published) {
        I().setPublished(null)
        I().setIgLink('')
      } // edited after posting = a new design (new draft)
      dirty.current = true
      useDraftStore.setState({ draftState: '' })
      arm()
    }
    // caption edits / style changes are saved with the draft too (but never turn an already posted design into a new draft)
    if (captionChanged && !I().published) arm()
  }
  // changes made in one go (e.g. newPost, reuse) are looked at once, after they are all applied
  const kick = () => {
    if (!queued) {
      queued = true
      queueMicrotask(check)
    }
  }
  const offs = [
    useDesignStore.subscribe(kick),
    usePhotoStore.subscribe((s, p) => {
      if (s.img !== p.img) kick()
    }),
    useCaptionStore.subscribe(kick),
    useSettingsStore.subscribe((s, p) => {
      if (s.contact !== p.contact) kick()
    }),
  ]
  return () => offs.forEach((off) => off())
}

export const resetDraftStore = () => {
  idRef.current = null
  pathsRef.current = {}
  photo2Saved.current = ''
  restoring.current = false
  warned.current = false
  dirty.current = false
  clearTimeout(draftT.current)
  useDraftStore.setState(useDraftStore.getInitialState(), true)
}
