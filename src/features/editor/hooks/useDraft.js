import { useEffect, useMemo, useRef, useState } from 'react'
import { renderTo, fontsReady } from '@/features/templates/index.js'
import { themeById } from '@/features/themes/themes.js'
import { DEFAULT_CAPTION_OPTS } from '@/features/editor/lib/caption.js'
import { EMPTY_X } from '@/features/editor/lib/fields.js'
import { EMPTY_SPECS, composeSpec, parseSpec } from '@/features/editor/lib/specFields.js'
import { savePost, postStatus } from '@/features/posts/api/postsApi.js'
import { localPosts, saveLocalRow, removeLocal, newId } from '@/features/posts/lib/localPosts.js'
import { LS } from '@/lib/storage/localStorage.js'
import { loadImg, toBlob } from '@/lib/image/imageUtils.js'
import { canFlood } from '@/lib/image/bgRemove.js'
import { idbPut, idbGet, idbDel, photoKey, blobToImg, blobToDataURL, dataURLToBlob, fetchBlob } from '@/lib/storage/photoStore.js'

// The design being edited: product fields, template/theme, the draft row (identity, photos, save queue,
// autosave), reopening / starting posts and exporting the image.
// Values from hooks that run later (caption, posts) are read from `c` at call time.
export default function useDraft(c) {
  const { user, say, setTab, img, setImg, imgOrig, setImgOrig, setBg, photoRef, setPhotoMissing, contact, logoImg } = c
  const [type, setType] = useState('post')
  const [tpl, setTpl] = useState('hero')
  const [theme, setTheme] = useState('standard')
  const [model, setModel] = useState('')
  const [price, setPrice] = useState('')
  const [offer, setOffer] = useState('')
  const [specF, setSpecF] = useState(EMPTY_SPECS)
  const spec = useMemo(() => composeSpec(specF), [specF])
  const setSpecField = (id, v) => setSpecF((f) => ({ ...f, [id]: v }))
  const setSpec = (t) => setSpecF(parseSpec(t))
  const [x, setXAll] = useState(EMPTY_X)
  const setX = (k, v) => setXAll((o) => ({ ...o, [k]: v }))
  const [img2, setImg2] = useState(null)
  useEffect(() => { if (x.photo2) loadImg(x.photo2).then(setImg2).catch(() => setImg2(null)); else setImg2(null) }, [x.photo2])
  const [code, setCode] = useState('')
  const [region, setRegion] = useState('')
  const [noActive, setNoActive] = useState(false)
  const [draftId, setDraftId] = useState(null)
  // Draft/post identity and its product photos. Refs (not state) so queued/debounced saves
  // always see the latest values. id = client uuid of the row (server and device).
  const idRef = useRef(null)
  const pathsRef = useRef({})                                // { image_path, photo_path, photo2_path } on the server row
  const photo2Saved = useRef('')                             // x.photo2 value last uploaded to the server row
  const restoring = useRef(false), warned = useRef(false)
  const [opening, setOpening] = useState(null)               // id of the post being reopened
  const [draftState, setDraftState] = useState('') // '' | 'saving' | 'saved'
  const draftT = useRef(null), dirty = useRef(false)
  const [info, setInfo] = useState(LS.get('info'))
  const [cta, setCta] = useState(LS.get('cta', 'Bli Tani!'))
  const [igLink, setIgLink] = useState('')
  // The design currently open is already on Instagram: { id (post row), ig_media_id, permalink } or null.
  // Set after a successful direct publish and when a posted row is reopened; cleared by real edits / a new post.
  // While set, the final step shows "Postuar në Instagram" instead of the publish button (no double posting).
  const [published, setPublishedState] = useState(null)
  const publishedRef = useRef(null)
  const setPublished = (v) => { publishedRef.current = v; setPublishedState(v) }
  // photo2 is kept out of `extra` (it is stored as a file, see persistNow)
  const metaNow = (status) => ({ model, price, offer, spec, info, cta, model_code: code, region, no_active: noActive, extra: { ...x, photo2: '', caption_opts: { ...c.capOpts, variant: c.variant, edited: c.captionEdited } }, template: tpl, type, theme, caption: c.caption, status })
  function thumb(q = 0.25) { const c = document.createElement('canvas'); renderTo(c, tpl, type, th, data, q); return c }
  async function persistNow(status, blob, igExtra) {
    const meta = { ...metaNow(status), ...(igExtra || {}) }
    if (!idRef.current) idRef.current = newId()
    const id = idRef.current, p2 = x.photo2 || '', now = new Date().toISOString()
    let serverOk = false
    if (user) {
      try {
        const files = { preview: blob || await toBlob(thumb(0.4), 'image/jpeg', 0.8) }
        if (photoRef.current.dirty) { files.photo = photoRef.current.blob || null; files.photoOrig = photoRef.current.orig || null }
        if (p2 !== photo2Saved.current) files.photo2 = p2 ? await dataURLToBlob(p2) : null
        pathsRef.current = await savePost(user.id, id, meta, files, pathsRef.current)
        photoRef.current.dirty = false; photo2Saved.current = p2; serverOk = true; warned.current = false
        removeLocal(id) // an older device-only copy of this draft is now on the server
      } catch (e) {
        console.error('Saving the post to Supabase failed, keeping it on this device', e)
        if (!warned.current) { warned.current = true; say('Serveri nuk u arrit – u ruajt vetëm në pajisje') }
      }
    }
    if (!serverOk && status === 'scheduled') throw new Error('serveri nuk u arrit') // planned posts live only on the server
    if (!serverOk) {
      const prev = localPosts().find((r) => r.id === id)
      try {
        if (photoRef.current.blob) await idbPut(photoKey(id), photoRef.current.blob)
        if (photoRef.current.orig) await idbPut(photoKey(id, 'orig'), photoRef.current.orig); else await idbDel(photoKey(id, 'orig'))
        if (p2) await idbPut(photoKey(id, 'photo2'), await dataURLToBlob(p2)); else await idbDel(photoKey(id, 'photo2'))
      } catch (e) { console.error('IndexedDB', e) }
      let url = ''; try { url = thumb().toDataURL('image/jpeg', 0.75) } catch {}
      saveLocalRow({ id, created_at: prev?.created_at || now, updated_at: now, ...meta, url, hasPhoto: Boolean(photoRef.current.blob), pending: user ? user.id : undefined, image_path: undefined })
    }
    if (status !== 'posted' && status !== 'scheduled') setDraftId(id) // draft / exported: later edits keep updating this row
    else { // published / planned rows are not changed by later edits: further edits become a new draft with its own photo copies
      idRef.current = null; pathsRef.current = {}; photoRef.current.dirty = Boolean(photoRef.current.blob); photo2Saved.current = ''; setDraftId(null)
    }
    return serverOk || !user
  }
  // One save at a time (autosave + manual save + export must not race)
  const saveQ = useRef(Promise.resolve())
  const persist = (...a) => (saveQ.current = saveQ.current.then(() => persistNow(...a)).catch((e) => { console.error(e); return false }))
  // Download/share -> 'exported'; only a successful direct Instagram publish (has a media id) -> 'posted'
  async function remember(blob, ig) {
    if (!ig?.ig_media_id && publishedRef.current) return // download/share of an already posted design: no extra "Shkarkuar" row
    clearTimeout(draftT.current); dirty.current = false; await persist(ig?.ig_media_id ? 'posted' : 'exported', blob, ig); c.refreshPosts() }
  async function saveDraft(silent) {
    if (!img) return
    clearTimeout(draftT.current); dirty.current = false; setDraftState('saving')
    await persist('draft'); setDraftState('saved'); c.refreshPosts(); if (!silent) say('U ruajt si draft')
  }
  // Stored photo of a row: device copy (IndexedDB) first, then the server file, then legacy inline dataURLs.
  async function photoOf(p, which) {
    const local = await idbGet(photoKey(p.id, which))
    if (local) return local
    if (which === 'orig') return p.pending ? null : fetchBlob(p.photoOrigUrl)
    return which === 'photo' ? fetchBlob(p.photoUrl) : fetchBlob(p.photo2Url || p.extra?.photo2 || '')
  }
  async function reuse(p) {
    setOpening(p.id)
    try {
      await saveQ.current
      const [b1, b2, b0] = await Promise.all([photoOf(p, 'photo'), photoOf(p, 'photo2'), photoOf(p, 'orig')])
      let im = null; if (b1) { try { im = await blobToImg(b1) } catch {} }
      let p2 = ''; if (b2) { try { p2 = await blobToDataURL(b2) } catch {} }
      const pst = postStatus(p), isDraft = pst !== 'posted' // drafts and exported posts are edited in place
      clearTimeout(draftT.current); dirty.current = false
      restoring.current = true // state below is loaded, not edited: no autosave (cleared in finally)
      setPublished(pst === 'posted' ? { id: p.id, ig_media_id: p.ig_media_id || null, permalink: p.ig_permalink || null } : null)
      setIgLink(pst === 'posted' ? p.ig_permalink || '' : '')
      setModel(p.model || ''); setPrice(p.price || ''); setOffer(p.offer || ''); setSpec(p.spec || ''); setInfo(p.info || ''); setCta(p.cta || '')
      const { caption_opts: co, ...ex } = p.extra || {}
      // caption: the saved text is kept when it was edited by hand; otherwise it is regenerated with the saved style
      if (co) { c.setCapOptsState({ ...DEFAULT_CAPTION_OPTS, style: co.style || DEFAULT_CAPTION_OPTS.style, price: co.price !== false, contact: co.contact !== false, tags: co.tags || DEFAULT_CAPTION_OPTS.tags }); c.setVariant(Number(co.variant) || 0) }
      c.setCaptionEdited(Boolean(co?.edited && p.caption)); if (co?.edited && p.caption) c.setCaption(p.caption)
      setXAll({ ...EMPTY_X, ...ex, photo2: p2 }); setCode(p.model_code || ''); setRegion(p.region || ''); setNoActive(Boolean(p.no_active))
      setTpl(p.template || 'hero'); setType(p.type || 'post'); setTheme(p.theme || 'standard')
      // Draft: keep editing the same row. Posted: edits become a new draft (new id, own copies).
      idRef.current = isDraft ? p.id : null
      pathsRef.current = isDraft && !p.pending ? { image_path: p.image_path || null, photo_path: p.photo_path || null, photo2_path: p.photo2_path || null, photo_orig_path: p.photo_orig_path || null } : {}
      photoRef.current = { blob: im ? b1 : null, orig: im ? b0 || null : null, dirty: im ? !(isDraft && p.photo_path) : false }
      let io = null; if (im && b0) { try { io = await blobToImg(b0) } catch {} }
      setImgOrig(io)
      // Older photos with a solid background (white box): offer the same "Hiq sfondin" toggle
      let smooth = false, cut = Boolean(b0)
      if (im && !b0) { try { const a = await canFlood(b1); smooth = a.smooth; cut = a.alpha } catch {} }
      setBg({ removed: cut, smooth, busy: '', progress: 0 })
      photo2Saved.current = isDraft && p.photo2_path ? p2 : ''
      setDraftId(isDraft ? p.id : null); setDraftState('')
      setImg(im); setPhotoMissing(!im)
      const offerBg = im && !cut && smooth
      setTab(im && !offerBg ? 'detajet' : 'foto')
      say(offerBg ? 'Mund ta heqësh sfondin e fotos me “Hiq sfondin”' : im ? (pst === 'draft' ? 'Drafti u hap' : pst === 'exported' ? 'Postimi u hap' : 'Të dhënat u ngarkuan') : 'Fotoja e produktit mungon – ngarkoje përsëri, të dhënat u ruajtën')
    } finally { setOpening(null); setTimeout(() => { restoring.current = false }, 150) }
  }
  function newPost() {
    setPublished(null); setIgLink('')
    idRef.current = null; pathsRef.current = {}; photoRef.current = { blob: null, orig: null, dirty: false }; photo2Saved.current = ''; setImgOrig(null)
    setBg({ removed: false, smooth: false, busy: '', progress: 0 })
    setDraftId(null); setDraftState(''); setPhotoMissing(false); setTheme('standard'); setTpl('hero'); setModel(''); setPrice(''); setOffer(''); setSpec(''); setXAll(EMPTY_X); setCode(''); setRegion(''); setNoActive(false); c.setCaptionEdited(false); dirty.current = false
  }
  useEffect(() => { LS.set('info', info); LS.set('cta', cta) }, [info, cta])
  const th = themeById(theme)
  const data = useMemo(() => ({ img, imgOrig, model, price, offer, spec, info, cta, code, region, noActive, ...x, img2, contact, logo: logoImg }), [img, imgOrig, model, price, offer, spec, info, cta, code, region, noActive, x, img2, contact, logoImg])
  // Autoruajtje e draftit (pas 2.5 s pa ndryshime)
  const firstRun = useRef(true)
  useEffect(() => {
    if (firstRun.current) { firstRun.current = false; return }
    if (restoring.current) return // state is being loaded from a saved post (reuse)
    if (!img) return
    if (publishedRef.current) { setPublished(null); setIgLink('') } // edited after posting = a new design (new draft)
    dirty.current = true; setDraftState('')
    clearTimeout(draftT.current)
    draftT.current = setTimeout(() => { if (dirty.current) saveDraft(true) }, 2500)
  }, [img, model, price, offer, spec, info, cta, code, region, noActive, x, tpl, type, theme])
  async function makeBlob() { const c = document.createElement('canvas'); await fontsReady(); renderTo(c, tpl, type, th, data, 1); return new Promise((res) => c.toBlob(res, 'image/png')) }
  const fileName = () => `nmobile-${(model || 'postim').replace(/[^\w-]+/g, '-').toLowerCase()}-${type}.png`
  const [exporting, setExporting] = useState(false) // the image blob is being rendered (Shkarko / Shpërndaj)
  async function exportBlob() { setExporting(true); try { return await makeBlob() } finally { setExporting(false) } }
  async function download() {
    const b = await exportBlob(); remember(b); const url = URL.createObjectURL(b)
    const a = document.createElement('a'); a.href = url; a.download = fileName(); document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 3000); say('Fotoja u shkarkua')
  }
  async function share() {
    await c.copyCaption(true)
    const b = await exportBlob(); const file = new File([b], fileName(), { type: 'image/png' })
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], text: c.caption }); remember(b); say('Caption-i u kopjua – ngjite në Instagram') } catch (e) { if (e.name !== 'AbortError') say('Ndarja dështoi') }
    } else { await download(); say('Fotoja u shkarkua dhe caption-i u kopjua') }
  }

  return { type, setType, tpl, setTpl, theme, setTheme, model, setModel, price, setPrice, offer, setOffer, specF, spec, setSpecField, setSpec, x, setX, setXAll, img2, code, setCode, region, setRegion, noActive, setNoActive, draftId, setDraftId, draftState, opening, info, setInfo, cta, setCta, igLink, setIgLink, published, publishedRef, setPublished, idRef, pathsRef, photo2Saved, restoring, draftT, dirty, metaNow, thumb, persist, remember, saveDraft, reuse, newPost, th, data, makeBlob, fileName, download, share, exporting }
}
