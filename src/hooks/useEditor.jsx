import { useEffect, useMemo, useRef, useState } from 'react'
import { renderTo, fontsReady } from '../features/templates/index.js'
import { themeById } from '../features/themes/themes.js'
import {
  makeCaption,
  DEFAULT_CAPTION_OPTS,
  IG_MAX_CHARS,
  IG_MAX_TAGS,
  countTags,
} from '../features/editor/caption.js'
import { loadSettings, saveSettings } from '../features/settings/settingsApi.js'
import {
  savePost,
  listPosts,
  deletePost,
  postStatus,
  reschedulePost,
  cancelSchedule,
  MAX_POSTED,
} from '../features/posts/postsApi.js'
import { nextLocalPosts, postsForView, restoreTarget } from '../features/posts/devicePosts.js'
import { latestPosted } from '../features/posts/limits.js'
import { mergeIgFeed } from '../features/posts/igFeed.js'
import {
  finishInstagramLogin,
  getInstagramAccount,
  publishToInstagram,
  findPermalinks,
  igProfileUrl,
  fetchInsights,
  hasInsightsScope,
  listInstagramMedia,
} from '../features/instagram/instagram.js'
import { LS, loadImg } from '../lib/storage.js'
import { fmtWhen } from '../features/posts/schedule.js'
import { floodRemove, removeProductBackground, canFlood } from '../lib/bgRemove.js'
import {
  idbPut,
  idbGet,
  idbDel,
  idbKeys,
  photoKey,
  blobToImg,
  blobToDataURL,
  dataURLToBlob,
  fetchBlob,
  prepPhoto,
} from '../lib/photoStore.js'
import { TABS } from '../app/tabs.js'
import { EMPTY_X, EMPTY_CONTACT } from '../features/editor/fields.js'
import {
  EMPTY_SPECS,
  composeSpec,
  parseSpec,
  normField,
  SPEC_FIELDS,
} from '../features/editor/specFields.js'
import { loadOptionSets, saveOptionSets, cleanOptions } from '../features/editor/options.js'
import { analyzePostImage, listAnalyses } from '../features/insights/api.js'

// All editor state + actions. Returned object `ed` is passed to every tab component.
export default function useEditor(user) {
  const [ready, setReady] = useState(false)
  const [tab, setTab] = useState('foto')
  const [img, setImg] = useState(null)
  // original (uncut) photo, used by the full-bleed 'Mbi foto' templates when the background was removed
  const [imgOrig, setImgOrig] = useState(null)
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
  useEffect(() => {
    if (x.photo2)
      loadImg(x.photo2)
        .then(setImg2)
        .catch(() => setImg2(null))
    else setImg2(null)
  }, [x.photo2])
  const [contact, setContactAll] = useState(() => {
    try {
      return { ...EMPTY_CONTACT, ...JSON.parse(LS.get('contact', '{}')) }
    } catch {
      return EMPTY_CONTACT
    }
  })
  const setContact = (k, v) => setContactAll((o) => ({ ...o, [k]: v }))
  useEffect(() => {
    LS.set('contact', JSON.stringify(contact))
  }, [contact])
  const [code, setCode] = useState('')
  const [region, setRegion] = useState('')
  const [noActive, setNoActive] = useState(false)
  const [draftId, setDraftId] = useState(null)
  // Draft/post identity and its product photos. Refs (not state) so queued/debounced saves
  // always see the latest values. id = client uuid of the row (server and device).
  const idRef = useRef(null)
  const imgRef = useRef(null)
  const imgOrigRef = useRef(null)
  const formRef = useRef({})
  const pathsRef = useRef({}) // { image_path, photo_path, photo2_path } on the server row
  // blob = photo the templates use (cut-out PNG after background removal), orig = the photo as uploaded
  // (only kept while the background is removed, so "Rikthe origjinalin" works after reload); dirty = not yet on server
  const photoRef = useRef({ blob: null, orig: null, dirty: false })
  const [bg, setBg] = useState({ removed: false, smooth: false, busy: '', progress: 0 }) // background-removal UI state
  const bgTaskRef = useRef(false)
  const photo2Saved = useRef('') // x.photo2 value last uploaded to the server row
  const restoring = useRef(false),
    warned = useRef(false)
  const [photoMissing, setMissingState] = useState(false) // reopened draft whose photo was never saved
  const missingRef = useRef(false)
  const setPhotoMissing = (v) => {
    missingRef.current = v
    setMissingState(v)
  }
  const [opening, setOpening] = useState(null) // id of the post being reopened
  const [draftState, setDraftState] = useState('') // '' | 'saving' | 'saved'
  const draftT = useRef(null),
    dirty = useRef(false)
  const [info, setInfo] = useState(LS.get('info'))
  const [cta, setCta] = useState(LS.get('cta', 'Bli Tani!'))
  const [logoUrl, setLogoUrl] = useState(LS.get('logo'))
  const [logoImg, setLogoImg] = useState(null)
  const [variant, setVariant] = useState(0)
  const [caption, setCaption] = useState('')
  const [captionEdited, setCaptionEdited] = useState(false)
  // Caption style + toggles (last choice remembered on this device, and saved with each post in extra.caption_opts)
  const [capOpts, setCapOptsState] = useState(() => {
    try {
      return { ...DEFAULT_CAPTION_OPTS, ...JSON.parse(LS.get('capopts', '{}')) }
    } catch {
      return DEFAULT_CAPTION_OPTS
    }
  })
  const setCapOpts = (patch) =>
    setCapOptsState((o) => {
      const n = { ...o, ...patch }
      LS.set('capopts', JSON.stringify(n))
      return n
    })
  // Editable option lists, one independent set per field; stored on this device.
  const [optionSets, setOptionSets] = useState(() =>
    loadOptionSets({
      capacity: x.capacity,
      cta,
      title: x.title,
      badge: x.seriesBadge,
      condition: x.condition,
      notes: x.notes || [],
      colors: (x.colors || []).map((c) => c.name),
      ...Object.fromEntries(
        SPEC_FIELDS.map((f) => ['spec.' + f.id, normField(f.id, specF[f.id] || '')]),
      ),
    }),
  )
  const replaceOptions = (key, list) => {
    setOptionSets((current) => {
      const sets = { ...current, [key]: cleanOptions(list) }
      saveOptionSets(sets)
      return sets
    })
  }
  const [settings, setSettings] = useState(false)
  const [toast, setToast] = useState('')
  const [synced, setSynced] = useState(!user)
  const saveT = useRef(null)
  const [ig, setIg] = useState(null)
  const [igBusy, setIgBusy] = useState(false)
  const [igLink, setIgLink] = useState('')
  useEffect(() => {
    if (!user) return
    finishInstagramLogin()
      .then((r) => {
        if (r)
          say(
            r.missingInsights
              ? `Instagrami u lidh (@${r.username}), por pa lejen për statistikat – shtoje te Meta dhe lidhe sërish`
              : 'Instagrami u lidh: @' + r.username,
          )
      })
      .catch((e) => say('Lidhja e Instagramit dështoi: ' + e.message))
      .finally(() =>
        getInstagramAccount()
          .then(setIg)
          .catch(() => {}),
      )
  }, [user])
  // The design currently open is already on Instagram: { id (post row), ig_media_id, permalink } or null.
  // Set after a successful direct publish and when a posted row is reopened; cleared by real edits / a new post.
  // While set, the final step shows "Postuar në Instagram" instead of the publish button (no double posting).
  const [published, setPublishedState] = useState(null)
  const publishedRef = useRef(null)
  const setPublished = (v) => {
    publishedRef.current = v
    setPublishedState(v)
  }
  // Instagram limits for the caption; shows the reason and returns false when it is too long
  function captionOk() {
    if (caption.length > IG_MAX_CHARS) {
      say(`Caption-i është shumë i gjatë (${caption.length}/${IG_MAX_CHARS} shkronja)`)
      return false
    }
    if (countTags(caption) > IG_MAX_TAGS) {
      say(`Shumë hashtag (${countTags(caption)}/${IG_MAX_TAGS}) – Instagrami lejon deri në 30`)
      return false
    }
    return true
  }
  // Full-size render, as sent to Instagram
  async function fullCanvas() {
    const c = document.createElement('canvas')
    await fontsReady()
    renderTo(c, tpl, type, th, data, 1)
    return c
  }
  async function publishDirect(again = false) {
    if (igBusy || (publishedRef.current && !again)) return
    if (!captionOk()) return
    setIgBusy(true)
    setIgLink('')
    try {
      const jpg = await toBlob(await fullCanvas(), 'image/jpeg', 0.92)
      // posting again = a new post row (the previous one stays as it is)
      if (again) {
        idRef.current = null
        pathsRef.current = {}
        photoRef.current.dirty = Boolean(photoRef.current.blob)
        photo2Saved.current = ''
      }
      // 1) save the row with the final JPEG on the server; 2) the server publishes it and stores the result.
      // The browser never marks a row as posted, so a closed tab or lost connection cannot lose the result.
      clearTimeout(draftT.current)
      dirty.current = false
      if (!(await persist('draft', jpg, null, { serverOnly: true })))
        throw new Error('serveri nuk u arrit')
      const rowId = idRef.current
      if (!rowId) throw new Error('postimi nuk u ruajt')
      const r = await publishToInstagram(rowId)
      if (!r?.id) throw new Error('Instagrami nuk ktheu ID të postimit')
      const igx = { ig_media_id: String(r.id), ig_permalink: r.permalink || null }
      // the row is final now: later edits start a new draft (same as after a scheduled publish)
      idRef.current = null
      pathsRef.current = {}
      photoRef.current.dirty = Boolean(photoRef.current.blob)
      photo2Saved.current = ''
      setDraftId(null)
      const now = new Date().toISOString()
      setPublished({ id: rowId, ...igx, permalink: igx.ig_permalink })
      setIgLink(igx.ig_permalink || '')
      say('U postua në Instagram')
      // show it under "Të postuarat" right away; the server row replaces it after refreshPosts()
      let url = ''
      try {
        url = thumb().toDataURL('image/jpeg', 0.75)
      } catch {}
      setPosts((list) => [
        {
          ...(list.find((p) => p.id === rowId) || {}),
          ...metaNow('posted'),
          ...igx,
          id: rowId,
          url: url || list.find((p) => p.id === rowId)?.url,
          created_at: list.find((p) => p.id === rowId)?.created_at || now,
          updated_at: now,
        },
        ...list.filter((p) => p.id !== rowId),
      ])
      setIgFeed((f) => ({ ...f, loaded: false })) // reload the Instagram feed (merged by ig_media_id, no duplicate)
      refreshPosts()
    } catch (e) {
      say('Postimi dështoi: ' + e.message)
      refreshPosts()
    }
    setIgBusy(false)
  }
  // Planned post: the final JPEG is uploaded now; instagram-scheduler publishes it at `at` (ISO time)
  async function schedulePost(at) {
    if (igBusy || !user || !ig || !captionOk()) return false
    setIgBusy(true)
    try {
      const jpg = await toBlob(await fullCanvas(), 'image/jpeg', 0.92)
      clearTimeout(draftT.current)
      dirty.current = false
      const ok = await persist('scheduled', jpg, { scheduled_at: at, schedule_error: null })
      if (!ok) throw new Error('serveri nuk u arrit')
      say('U planifikua për ' + fmtWhen(at))
      refreshPosts()
      return true
    } catch (e) {
      say('Planifikimi dështoi: ' + e.message)
      return false
    } finally {
      setIgBusy(false)
    }
  }
  const planAction =
    (fn, msg) =>
    async (...a) => {
      try {
        await fn(...a)
        say(msg)
        refreshPosts()
      } catch (e) {
        say('Nuk u ruajt: ' + (e.message || e))
      }
    }
  const reschedule = planAction((p, at) => reschedulePost(p.id, at), 'Ora u ndryshua')
  const unschedule = planAction(
    (p) => cancelSchedule(user.id, p.id),
    'Planifikimi u anulua – u kthye në draft',
  )
  const [posts, setPosts] = useState([])
  const [analyses, setAnalyses] = useState([])
  const [postsBusy, setPostsBusy] = useState(false)
  const localPosts = () => {
    try {
      return JSON.parse(LS.get('posts', '[]'))
    } catch {
      return []
    }
  }
  // Posts deleted directly on Instagram (posts.ig_deleted_at, migration 012) are hidden everywhere; rows/photos are kept
  function markIgDeleted(mediaIds) {
    const gone = new Set((mediaIds || []).map(String))
    if (!gone.size) return
    const hit = (p) => p.ig_media_id && gone.has(String(p.ig_media_id))
    const n = Math.max(posts.filter(hit).length, 0)
    setPosts((list) => list.filter((p) => !hit(p)))
    const now = new Date().toISOString(),
      loc = localPosts()
    if (loc.some(hit)) writeLocal(loc.map((p) => (hit(p) ? { ...p, ig_deleted_at: now } : p)))
    setIgFeed((f) => ({ ...f, media: f.media.filter((m) => !gone.has(String(m.id))) }))
    if (n)
      say(
        n === 1
          ? '1 postim u fshi në Instagram dhe u hoq nga lista'
          : `${n} postime u fshinë në Instagram dhe u hoqën nga lista`,
      )
  }
  async function refreshPosts() {
    setPostsBusy(true)
    try {
      if (user) {
        // server rows + drafts that could only be saved on this device (synced on the next successful save)
        const server = await listPosts()
        setPosts(postsForView({ userId: user.id, server, local: localPosts() }))
        listAnalyses()
          .then(setAnalyses)
          .catch(() => {})
      } else {
        setPosts(postsForView({ local: localPosts() }))
        setAnalyses([])
      }
    } catch {
      setPosts(postsForView({ failed: true, local: localPosts() }))
      say('Postimet nuk u ngarkuan nga serveri')
    }
    setPostsBusy(false)
  }
  // refreshPosts is recreated every render. Reload the list only when the signed-in user changes.
  useEffect(() => {
    refreshPosts()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user])
  // Linku i Instagramit për postimet e vjetra pa ig_permalink (kërkohet një herë për seancë)
  const linkTried = useRef(new Set())
  useEffect(() => {
    if (!user || !ig) return
    const need = posts.filter(
      (p) => postStatus(p) === 'posted' && !p.ig_permalink && !linkTried.current.has(p.id),
    )
    if (!need.length) return
    need.forEach((p) => linkTried.current.add(p.id))
    findPermalinks(
      need.map((p) => ({
        id: p.id,
        media_id: p.ig_media_id || null,
        caption: p.caption || '',
        at: p.updated_at || p.created_at,
      })),
    )
      .then(({ links }) => {
        if (!links || !Object.keys(links).length) return
        setPosts((list) => list.map((p) => (links[p.id] ? { ...p, ig_permalink: links[p.id] } : p)))
        const loc = localPosts()
        if (loc.some((p) => links[p.id]))
          LS.set(
            'posts',
            JSON.stringify(loc.map((p) => (links[p.id] ? { ...p, ig_permalink: links[p.id] } : p))),
          )
      })
      .catch(() => {})
  }, [posts, ig, user])
  // What is actually published on the connected Instagram account (also posts made outside the app or from
  // another app login connected to the same account). Loaded once per session + with the refresh button;
  // the last result is cached per Instagram account in localStorage so the list shows instantly.
  const [igFeed, setIgFeed] = useState({
    media: [],
    loaded: false,
    busy: false,
    error: '',
    code: '',
  })
  const [igStats, setIgStats] = useState({}) // media id -> latest insights fetched in this session
  const feedKey = ig?.ig_user_id ? 'igfeed_' + ig.ig_user_id : ''
  useEffect(() => {
    setIgStats({})
    if (!feedKey) {
      setIgFeed({ media: [], loaded: false, busy: false, error: '', code: '' })
      return
    }
    let media = []
    try {
      media = JSON.parse(LS.get(feedKey, '[]'))
    } catch {}
    setIgFeed({ media, loaded: false, busy: false, error: '', code: '' })
  }, [feedKey])
  async function loadIgFeed() {
    if (!user || !ig) return null
    setIgFeed((f) => ({ ...f, busy: true, error: '', code: '' }))
    try {
      // media ids of our posted rows, so the server can verify which ones were deleted on Instagram
      const known = posts
        .filter((p) => postStatus(p) === 'posted' && p.ig_media_id)
        .map((p) => String(p.ig_media_id))
      const r = await listInstagramMedia(MAX_POSTED, known)
      if (r.error) {
        setIgFeed((f) => ({
          ...f,
          busy: false,
          loaded: true,
          error: r.error,
          code: r.code || 'instagram',
        }))
        return null
      }
      const media = r.media || []
      setIgFeed({ media, loaded: true, busy: false, error: '', code: '' })
      if (r.deleted?.length) markIgDeleted(r.deleted)
      try {
        LS.set(feedKey, JSON.stringify(media))
      } catch {}
      return media
    } catch (e) {
      setIgFeed((f) => ({ ...f, busy: false, loaded: true, error: e.message, code: 'network' }))
      return null
    }
  }
  const postsView = useMemo(
    () => mergeIgFeed(posts, user && ig ? igFeed.media : [], igStats),
    [posts, igFeed.media, igStats, user, ig],
  )
  // Instagram statistics for every published post (app rows cached in posts.ig_stats, all media also in
  // instagram_media_stats). Refreshed automatically when older than 6h (once per session) or with the button.
  const [stats, setStats] = useState({ busy: false, needsReconnect: false, error: '' })
  const statsAuto = useRef(false)
  async function refreshStats(manual = true, rows = postsView) {
    // statistics only for the MAX_POSTED most recent published posts
    const items = latestPosted(rows.filter((p) => postStatus(p) === 'posted' && p.ig_media_id)).map(
      (p) => ({ id: p.id, media_id: String(p.ig_media_id) }),
    )
    if (!user || !ig || !items.length) return
    setStats((s) => ({ ...s, busy: true, error: '' }))
    try {
      const r = await fetchInsights(items)
      const byMedia = {}
      for (const it of items) if (r.stats?.[it.id]) byMedia[it.media_id] = r.stats[it.id]
      setIgStats((m) => ({ ...m, ...byMedia }))
      setPosts((list) =>
        list.map((p) =>
          r.stats?.[p.id]
            ? { ...p, ig_stats: r.stats[p.id], ig_stats_at: r.stats[p.id].fetched_at }
            : p,
        ),
      )
      setStats({ busy: false, needsReconnect: Boolean(r.needsReconnect), error: '' })
      if (r.deleted?.length) markIgDeleted(r.deleted)
      if (manual)
        say(
          r.needsReconnect
            ? 'Lidhe sërish Instagramin për statistikat'
            : 'Statistikat u përditësuan',
        )
    } catch (e) {
      setStats({ busy: false, needsReconnect: false, error: 'Statistikat nuk u ngarkuan' })
      if (manual) say('Statistikat nuk u ngarkuan')
    }
  }
  // Refresh button: Instagram feed first (new media), then statistics for everything
  async function refreshInstagram() {
    const media = await loadIgFeed()
    await refreshStats(true, media ? mergeIgFeed(posts, media, igStats) : postsView)
  }
  // loadIgFeed is recreated every render. loaded/busy already allow one fetch per account.
  useEffect(() => {
    if (user && ig && !postsBusy && !igFeed.loaded && !igFeed.busy) loadIgFeed()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, ig, postsBusy, igFeed.loaded, igFeed.busy])
  useEffect(() => {
    if (statsAuto.current || !user || !ig || postsBusy || !igFeed.loaded) return
    const pub = postsView.filter((p) => postStatus(p) === 'posted' && p.ig_media_id)
    if (!pub.length) return
    statsAuto.current = true
    if (
      pub.some(
        (p) => !p.ig_stats?.fetched_at || Date.now() - Date.parse(p.ig_stats.fetched_at) > 6 * 36e5,
      )
    )
      refreshStats(false)
    // refreshStats is recreated every render. statsAuto.current runs this once per session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postsView, ig, user, postsBusy, igFeed.loaded])
  const statsNeedReconnect = Boolean(ig) && (stats.needsReconnect || !hasInsightsScope(ig))
  // Ku të çojë "Hape në Instagram": postimi i saktë, ose profili nëse linku s'dihet
  // Only for rows published to Instagram (media id or permalink); null otherwise
  const igUrlFor = (p) =>
    postStatus(p) === 'posted'
      ? p.ig_permalink || igProfileUrl(ig?.username || contact.instagram)
      : null
  // photo2 is kept out of `extra` (it is stored as a file, see persistNow)
  const metaNow = (status) => ({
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
    caption,
    status,
  })
  imgRef.current = img
  imgOrigRef.current = imgOrig
  formRef.current = {
    model,
    price,
    offer,
    spec,
    info,
    cta,
    code,
    region,
    noActive,
    x,
    capOpts,
    variant,
    captionEdited,
    tpl,
    type,
    theme,
    caption,
  }
  const revokeImg = (im) => {
    if (im?.src?.startsWith('blob:')) URL.revokeObjectURL(im.src)
  }
  const showImgs = (next, orig) => {
    if (imgRef.current && imgRef.current !== next) revokeImg(imgRef.current)
    if (imgOrigRef.current && imgOrigRef.current !== orig) revokeImg(imgOrigRef.current)
    imgRef.current = next
    imgOrigRef.current = orig
    setImg(next)
    setImgOrig(orig)
  }
  function thumb(q = 0.25) {
    const c = document.createElement('canvas')
    renderTo(c, tpl, type, th, data, q)
    return c
  }
  const toBlob = (c, t, q) =>
    new Promise((res, rej) => {
      try {
        c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), t, q)
      } catch (e) {
        rej(e)
      }
    })
  const newId = () =>
    globalThis.crypto?.randomUUID
      ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
          const r = (Math.random() * 16) | 0
          return (ch === 'x' ? r : (r & 3) | 8).toString(16)
        })
  // Device list (localStorage): metadata + small thumbnail only; photos are in IndexedDB.
  function writeLocal(out) {
    try {
      localStorage.setItem('nm_posts', JSON.stringify(out))
      return true
    } catch {}
    try {
      localStorage.setItem(
        'nm_posts',
        JSON.stringify(out.map((p, i) => (i ? { ...p, url: undefined } : p))),
      )
      return true
    } catch {
      return false
    }
  }
  function saveLocalRow(row) {
    const out = nextLocalPosts(localPosts(), row)
    const ok = writeLocal(out)
    const ids = new Set(out.map((p) => p.id))
    idbKeys().then((ks) => {
      const drop = ks.filter((k) => !ids.has(String(k).split(':')[0]))
      if (drop.length) idbDel(...drop)
    })
    return ok
  }
  function removeLocal(id) {
    const list = localPosts()
    if (list.some((p) => p.id === id)) writeLocal(list.filter((p) => p.id !== id))
    idbDel(photoKey(id), photoKey(id, 'photo2'), photoKey(id, 'orig'))
  }
  // opts.serverOnly: fail instead of falling back to the device (the server needs the row, e.g. to publish it)
  async function persistNow(status, blob, igExtra, opts) {
    if (!idRef.current) idRef.current = newId()
    const id = idRef.current
    const f = formRef.current
    const meta = {
      model: f.model,
      price: f.price,
      offer: f.offer,
      spec: f.spec,
      info: f.info,
      cta: f.cta,
      model_code: f.code,
      region: f.region,
      no_active: f.noActive,
      extra: {
        ...f.x,
        photo2: '',
        caption_opts: { ...f.capOpts, variant: f.variant, edited: f.captionEdited },
      },
      template: f.tpl,
      type: f.type,
      theme: f.theme,
      caption: f.caption,
      status,
      ...(igExtra || {}),
    }
    const p2 = f.x?.photo2 || '',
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
      }
    }
    if (!serverOk && (status === 'scheduled' || opts?.serverOnly))
      throw new Error('serveri nuk u arrit') // planned / published posts live only on the server
    let localOk = false
    if (!serverOk) {
      const prev = localPosts().find((r) => r.id === id)
      let photosOk = true
      try {
        if (photoRef.current.blob) await idbPut(photoKey(id), photoRef.current.blob)
        if (photoRef.current.orig) await idbPut(photoKey(id, 'orig'), photoRef.current.orig)
        else await idbDel(photoKey(id, 'orig'))
        if (p2) await idbPut(photoKey(id, 'photo2'), await dataURLToBlob(p2))
        else await idbDel(photoKey(id, 'photo2'))
      } catch (e) {
        console.error('IndexedDB', e)
        photosOk = false
      }
      if (photosOk) {
        let url = ''
        try {
          url = thumb().toDataURL('image/jpeg', 0.75)
        } catch {}
        localOk = saveLocalRow({
          id,
          created_at: prev?.created_at || now,
          updated_at: now,
          ...meta,
          url,
          hasPhoto: Boolean(photoRef.current.blob),
          pending: user ? user.id : undefined,
          image_path: undefined,
        })
      }
      if (!localOk) say('Drafti nuk u ruajt në pajisje. Provo sërish.')
      else if (user && !warned.current) {
        warned.current = true
        say('Serveri nuk u arrit – u ruajt vetëm në pajisje')
      }
    }
    if (status !== 'posted' && status !== 'scheduled')
      setDraftId(id) // draft / exported: later edits keep updating this row
    else {
      // published / planned rows are not changed by later edits: further edits become a new draft with its own photo copies
      idRef.current = null
      pathsRef.current = {}
      photoRef.current.dirty = Boolean(photoRef.current.blob)
      photo2Saved.current = ''
      setDraftId(null)
    }
    return serverOk || localOk
  }
  // One save at a time (autosave + manual save + export must not race)
  const saveQ = useRef(Promise.resolve())
  const persist = (...a) =>
    (saveQ.current = saveQ.current
      .then(() => persistNow(...a))
      .catch((e) => {
        console.error(e)
        return false
      }))
  // Download/share -> 'exported'; only a successful direct Instagram publish (has a media id) -> 'posted'
  async function remember(blob, ig) {
    if (!ig?.ig_media_id && publishedRef.current) return // download/share of an already posted design: no extra "Shkarkuar" row
    clearTimeout(draftT.current)
    dirty.current = false
    await persist(ig?.ig_media_id ? 'posted' : 'exported', blob, ig)
    refreshPosts()
  }
  async function saveDraft(silent) {
    if (!imgRef.current) return
    clearTimeout(draftT.current)
    dirty.current = false
    setDraftState('saving')
    const ok = await persist('draft')
    if (!ok) {
      setDraftState('')
      return
    }
    setDraftState('saved')
    refreshPosts()
    if (!silent) say('U ruajt si draft')
  }
  // Stored photo of a row: device copy (IndexedDB) first, then the server file, then legacy inline dataURLs.
  async function photoOf(p, which) {
    const local = await idbGet(photoKey(p.id, which))
    if (local) return local
    if (which === 'orig') return p.pending ? null : fetchBlob(p.photoOrigUrl)
    return which === 'photo'
      ? fetchBlob(p.photoUrl)
      : fetchBlob(p.photo2Url || p.extra?.photo2 || '')
  }
  async function reuse(p) {
    setOpening(p.id)
    restoring.current = true
    clearTimeout(draftT.current)
    try {
      if (dirty.current && imgRef.current) {
        dirty.current = false
        const ok = await persist('draft')
        if (!ok) {
          say('Drafti aktual nuk u ruajt. Hapja u ndal.')
          return
        }
      }
      await saveQ.current
      const [b1, b2, b0] = await Promise.all([
        photoOf(p, 'photo'),
        photoOf(p, 'photo2'),
        photoOf(p, 'orig'),
      ])
      let im = null
      if (b1) {
        try {
          im = await blobToImg(b1)
        } catch {}
      }
      let p2 = ''
      if (b2) {
        try {
          p2 = await blobToDataURL(b2)
        } catch {}
      }
      const target = restoreTarget(p),
        pst = target.status,
        isDraft = target.editInPlace
      dirty.current = false
      setPublished(
        pst === 'posted'
          ? { id: p.id, ig_media_id: p.ig_media_id || null, permalink: p.ig_permalink || null }
          : null,
      )
      setIgLink(pst === 'posted' ? p.ig_permalink || '' : '')
      setModel(p.model || '')
      setPrice(p.price || '')
      setOffer(p.offer || '')
      setSpec(p.spec || '')
      setInfo(p.info || '')
      setCta(p.cta || '')
      const { caption_opts: co, ...ex } = p.extra || {}
      // caption: the saved text is kept when it was edited by hand; otherwise it is regenerated with the saved style
      if (co) {
        setCapOptsState({
          ...DEFAULT_CAPTION_OPTS,
          style: co.style || DEFAULT_CAPTION_OPTS.style,
          price: co.price !== false,
          contact: co.contact !== false,
          tags: co.tags || DEFAULT_CAPTION_OPTS.tags,
        })
        setVariant(Number(co.variant) || 0)
      }
      setCaptionEdited(Boolean(co?.edited && p.caption))
      if (co?.edited && p.caption) setCaption(p.caption)
      setXAll({ ...EMPTY_X, ...ex, photo2: p2 })
      setCode(p.model_code || '')
      setRegion(p.region || '')
      setNoActive(Boolean(p.no_active))
      setTpl(p.template || 'hero')
      setType(p.type || 'post')
      setTheme(p.theme || 'standard')
      // Draft: keep editing the same row. Posted: edits become a new draft (new id, own copies).
      idRef.current = target.id
      pathsRef.current = target.paths
      photoRef.current = {
        blob: im ? b1 : null,
        orig: im ? b0 || null : null,
        dirty: im ? !(isDraft && p.photo_path) : false,
      }
      let io = null
      if (im && b0) {
        try {
          io = await blobToImg(b0)
        } catch {}
      }
      // Older photos with a solid background (white box): offer the same "Hiq sfondin" toggle
      let smooth = false,
        cut = Boolean(b0)
      if (im && !b0) {
        try {
          const a = await canFlood(b1)
          smooth = a.smooth
          cut = a.alpha
        } catch {}
      }
      setBg({ removed: cut, smooth, busy: '', progress: 0 })
      photo2Saved.current = isDraft && p.photo2_path ? p2 : ''
      setDraftId(target.id)
      setDraftState('')
      showImgs(im, io)
      setPhotoMissing(!im)
      const offerBg = im && !cut && smooth
      setTab(im && !offerBg ? 'detajet' : 'foto')
      say(
        offerBg
          ? 'Mund ta heqësh sfondin e fotos me “Hiq sfondin”'
          : im
            ? pst === 'draft'
              ? 'Drafti u hap'
              : pst === 'exported'
                ? 'Postimi u hap'
                : 'Të dhënat u ngarkuan'
            : 'Fotoja e produktit mungon – ngarkoje përsëri, të dhënat u ruajtën',
      )
    } finally {
      setOpening(null)
      setTimeout(() => {
        restoring.current = false
      }, 150)
    }
  }
  function newPost() {
    clearTimeout(draftT.current)
    dirty.current = false
    restoring.current = true
    setPublished(null)
    setIgLink('')
    idRef.current = null
    pathsRef.current = {}
    photoRef.current = { blob: null, orig: null, dirty: false }
    photo2Saved.current = ''
    showImgs(null, null)
    setBg({ removed: false, smooth: false, busy: '', progress: 0 })
    setDraftId(null)
    setDraftState('')
    setPhotoMissing(false)
    setTheme('standard')
    setTpl('hero')
    setModel('')
    setPrice('')
    setOffer('')
    setSpec('')
    setXAll(EMPTY_X)
    setCode('')
    setRegion('')
    setNoActive(false)
    setCaptionEdited(false)
    setTimeout(() => {
      restoring.current = false
    }, 150)
  }
  async function removePost(p) {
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
      idRef.current = null
      pathsRef.current = {}
      photoRef.current.dirty = Boolean(photoRef.current.blob)
      photo2Saved.current = ''
      setDraftId(null)
    }
    refreshPosts()
  }
  // One-time move of photos that older versions kept as dataURLs inside localStorage into IndexedDB.
  useEffect(() => {
    ;(async () => {
      const moved = {}
      for (const p of localPosts()) {
        const m = {}
        if (typeof p.photoUrl === 'string' && p.photoUrl.startsWith('data:')) {
          try {
            await idbPut(photoKey(p.id), await dataURLToBlob(p.photoUrl))
            m.photoUrl = undefined
            m.hasPhoto = true
          } catch {}
        }
        if (typeof p.extra?.photo2 === 'string' && p.extra.photo2.startsWith('data:')) {
          try {
            await idbPut(photoKey(p.id, 'photo2'), await dataURLToBlob(p.extra.photo2))
            m.extra = { ...p.extra, photo2: '' }
          } catch {}
        }
        if (Object.keys(m).length) moved[p.id] = m
      }
      if (Object.keys(moved).length)
        writeLocal(localPosts().map((p) => (moved[p.id] ? { ...p, ...moved[p.id] } : p)))
    })()
  }, [])

  useEffect(() => {
    fontsReady().then(() => setReady(true))
  }, [])
  useEffect(() => {
    LS.set('info', info)
    LS.set('cta', cta)
  }, [info, cta])
  useEffect(() => {
    if (logoUrl)
      loadImg(logoUrl)
        .then(setLogoImg)
        .catch(() => setLogoImg(null))
    else setLogoImg(null)
  }, [logoUrl])

  // Ngarko cilësimet nga Supabase (localStorage mbetet si cache)
  useEffect(() => {
    if (!user) return
    loadSettings(user.id)
      .then((s) => {
        if (s) {
          setLogoUrl(s.logo || '')
          setContactAll((o) => ({
            ...o,
            ...Object.fromEntries(
              ['phone', 'whatsapp', 'address', 'instagram']
                .filter((k) => s[k])
                .map((k) => [k, s[k]]),
            ),
          }))
        }
      })
      .catch(() => say('Pa lidhje – po përdoren të dhënat e ruajtura në pajisje'))
      .finally(() => setSynced(true))
  }, [user])
  useEffect(() => {
    LS.set('logo', logoUrl)
    if (!user || !synced) return
    clearTimeout(saveT.current)
    saveT.current = setTimeout(
      () =>
        saveSettings(user.id, { logo: logoUrl, ...contact }).catch(() =>
          saveSettings(user.id, { logo: logoUrl }).catch(() => {}),
        ),
      800,
    )
  }, [logoUrl, contact, user, synced])

  const th = themeById(theme)
  const data = useMemo(
    () => ({
      img,
      imgOrig,
      model,
      price,
      offer,
      spec,
      info,
      cta,
      code,
      region,
      noActive,
      ...x,
      img2,
      contact,
      logo: logoImg,
    }),
    [
      img,
      imgOrig,
      model,
      price,
      offer,
      spec,
      info,
      cta,
      code,
      region,
      noActive,
      x,
      img2,
      contact,
      logoImg,
    ],
  )
  useEffect(() => {
    if (!captionEdited)
      setCaption(
        makeCaption(
          { model, price, offer, specF, info, code, region, noActive, ...x, contact },
          theme,
          variant,
          capOpts,
        ),
      )
  }, [
    model,
    price,
    offer,
    spec,
    specF,
    info,
    code,
    region,
    noActive,
    x,
    contact,
    theme,
    variant,
    captionEdited,
    capOpts,
  ])
  // caption edits / style changes are saved with the draft too (but never turn an already posted design into a new draft)
  const capFirst = useRef(true)
  useEffect(() => {
    if (capFirst.current) {
      capFirst.current = false
      return
    }
    if (restoring.current || !img || publishedRef.current) return
    dirty.current = true
    clearTimeout(draftT.current)
    draftT.current = setTimeout(() => {
      if (dirty.current) saveDraft(true)
    }, 2500)
    // saveDraft is recreated every render and would restart this timer immediately. Photo changes are saved by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caption, captionEdited, capOpts])
  // Autoruajtje e draftit (pas 2.5 s pa ndryshime)
  const firstRun = useRef(true)
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false
      return
    }
    if (restoring.current) return // state is being loaded from a saved post (reuse)
    if (!img) return
    if (publishedRef.current) {
      setPublished(null)
      setIgLink('')
    } // edited after posting = a new design (new draft)
    dirty.current = true
    setDraftState('')
    clearTimeout(draftT.current)
    draftT.current = setTimeout(() => {
      if (dirty.current) saveDraft(true)
    }, 2500)
    // saveDraft is recreated every render and would restart this timer on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [img, model, price, offer, spec, info, cta, code, region, noActive, x, tpl, type, theme])

  const toastT = useRef(null)
  function say(m) {
    setToast(m)
    clearTimeout(toastT.current)
    toastT.current = setTimeout(
      () => setToast(''),
      Math.min(9000, Math.max(2600, String(m).length * 60)),
    )
  }
  // Picked product photo: downscaled once (max 1600 px, PNG kept if transparent) and kept as a Blob,
  // so drafts store exactly what the editor shows.
  // Solid/gradient backgrounds (any colour) are removed automatically with the fast flood fill;
  // the Photo step then shows the result with "Hiq sfondin" / "Rikthe origjinalin" (and the AI for busy backgrounds).
  async function applyPhoto(blob, orig) {
    const im = await blobToImg(blob)
    let io = null
    if (orig) {
      try {
        io = await blobToImg(orig)
      } catch {}
    }
    photoRef.current = { blob, orig: orig || null, dirty: true }
    showImgs(im, io)
  }
  async function onPhoto(e) {
    const f = e.target.files?.[0]
    if (!f) return
    e.target.value = ''
    if (bgTaskRef.current) return
    bgTaskRef.current = true
    setBg({ removed: false, smooth: false, busy: 'flood', progress: 0 })
    try {
      const b = await prepPhoto(f)
      let cut = null,
        a = { smooth: false, alpha: false }
      try {
        a = await canFlood(b)
        if (a.smooth) cut = await floodRemove(b)
      } catch (err) {
        console.error(err)
      }
      await applyPhoto(cut || b, cut ? b : null)
      setPublished(null)
      setIgLink('')
      setBg({ removed: Boolean(cut) || a.alpha, smooth: a.smooth, busy: '', progress: 0 })
      setTab('foto')
      setPhotoMissing(false)
      if (cut) say('Sfondi u hoq automatikisht')
    } catch {
      setBg((s) => ({ ...s, busy: '' }))
      say('Fotoja nuk u lexua – provo një tjetër')
    } finally {
      bgTaskRef.current = false
    }
  }
  // The main action tries flood-fill then AI; the explicit AI action skips flood-fill.
  async function setBgRemoved(on, ai = false) {
    const cur = photoRef.current
    if (!cur.blob || bgTaskRef.current) return
    bgTaskRef.current = true
    try {
      if (!on) {
        if (cur.orig) {
          await applyPhoto(cur.orig, null)
          setBg((s) => ({ ...s, removed: false }))
        }
        return
      }
      const src = cur.orig || cur.blob
      let method = ai ? 'ai' : 'flood'
      setBg((s) => ({ ...s, busy: method, progress: 0 }))
      const out = await removeProductBackground(src, {
        ai,
        progress: (v) => setBg((s) => ({ ...s, progress: v })),
        onMethod: (next) => {
          method = next
          setBg((s) => ({ ...s, busy: next, progress: 0 }))
        },
      })
      await applyPhoto(out, src)
      setBg((s) => ({ ...s, removed: true, busy: '' }))
      say(method === 'ai' ? 'Sfondi u hoq (AI)' : 'Sfondi u hoq')
    } catch (err) {
      console.error(err)
      setBg((s) => ({ ...s, busy: '' }))
      say(
        on ? 'Heqja e sfondit dështoi – provo përsëri' : 'Rikthimi i fotos dështoi – provo përsëri',
      )
    } finally {
      bgTaskRef.current = false
    }
  }

  async function runAnalysis(post) {
    const r = await analyzePostImage(post)
    if (r?.analysis)
      setAnalyses((list) => [r.analysis, ...list.filter((a) => a.id !== r.analysis.id)])
    return r
  }

  async function makeBlob() {
    const c = document.createElement('canvas')
    await fontsReady()
    renderTo(c, tpl, type, th, data, 1)
    return new Promise((res) => c.toBlob(res, 'image/png'))
  }
  const fileName = () =>
    `nmobile-${(model || 'postim').replace(/[^\w-]+/g, '-').toLowerCase()}-${type}.png`
  async function download() {
    const b = await makeBlob()
    remember(b)
    const url = URL.createObjectURL(b)
    const a = document.createElement('a')
    a.href = url
    a.download = fileName()
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 3000)
    say('Fotoja u shkarkua')
  }
  async function copyCaption(silent) {
    try {
      await navigator.clipboard.writeText(caption)
      if (!silent) say('Caption u kopjua')
    } catch {
      if (!silent) say('Mbaje gishtin mbi tekst dhe kopjo')
    }
  }
  async function share() {
    await copyCaption(true)
    const b = await makeBlob()
    const file = new File([b], fileName(), { type: 'image/png' })
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], text: caption })
        remember(b)
        say('Caption-i u kopjua – ngjite në Instagram')
      } catch (e) {
        if (e.name !== 'AbortError') say('Ndarja dështoi')
      }
    } else {
      await download()
      say('Fotoja u shkarkua dhe caption-i u kopjua')
    }
  }

  const idx = TABS.findIndex((t) => t.id === tab)
  const next = TABS[idx + 1]
  const preview = img && !['foto', 'template'].includes(tab)

  return {
    analyses,
    runAnalysis,
    schedulePost,
    reschedule,
    unschedule,
    capOpts,
    setCapOpts,
    optionSets,
    replaceOptions,
    published,
    stats,
    refreshStats,
    statsNeedReconnect,
    postsView,
    igFeed,
    refreshInstagram,
    bg,
    setBgRemoved,
    photoBlob: () => photoRef.current,
    photoMissing,
    opening,
    igUrlFor,
    x,
    setX,
    setXAll,
    img2,
    contact,
    setContact,
    specF,
    setSpecField,
    code,
    setCode,
    region,
    setRegion,
    noActive,
    setNoActive,
    draftId,
    draftState,
    saveDraft,
    newPost,
    caption,
    captionEdited,
    copyCaption,
    cta,
    data,
    download,
    fileName,
    idx,
    ig,
    igBusy,
    igLink,
    img,
    info,
    localPosts,
    logoImg,
    logoUrl,
    makeBlob,
    model,
    next,
    offer,
    onPhoto,
    posts,
    postsBusy,
    preview,
    price,
    publishDirect,
    ready,
    refreshPosts,
    remember,
    removePost,
    reuse,
    saveT,
    say,
    setCaption,
    setCaptionEdited,
    setCta,
    setIg,
    setIgBusy,
    setIgLink,
    setImg,
    setInfo,
    setLogoImg,
    setLogoUrl,
    setModel,
    setOffer,
    setPosts,
    setPostsBusy,
    setPrice,
    setReady,
    setSettings,
    setSpec,
    setSynced,
    setTab,
    setTheme,
    setToast,
    setTpl,
    setType,
    setVariant,
    settings,
    share,
    spec,
    synced,
    tab,
    th,
    theme,
    toast,
    tpl,
    type,
    user,
    variant,
  }
}
