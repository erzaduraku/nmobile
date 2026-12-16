import { useEffect, useMemo, useRef, useState } from 'react'
import { renderTo, fontsReady } from '@/features/templates/index.js'
import { MAX_POSTED, postStatus } from '@/features/posts/api/postsApi.js'
import { latestPosted } from '@/features/posts/lib/limits.js'
import { mergeIgFeed } from '@/features/posts/lib/igFeed.js'
import { fmtWhen } from '@/features/posts/lib/schedule.js'
import { localPosts, writeLocal, newId } from '@/features/posts/lib/localPosts.js'
import { finishInstagramLogin, getInstagramAccount, publishToInstagram, findPermalinks, igProfileUrl, fetchInsights, hasInsightsScope, listInstagramMedia } from '@/features/instagram/api/instagram.js'
import { LS } from '@/lib/storage/localStorage.js'
import { toBlob } from '@/lib/image/imageUtils.js'

// Instagram: connection, direct publish / scheduling, the account's media feed and post statistics.
export default function useInstagram(c) {
  const { user, say, contact, th, data, tpl, type, caption, captionOk, photoRef, idRef, pathsRef, photo2Saved, draftT, dirty, setPublished, publishedRef, setIgLink, thumb, metaNow, persist, remember, posts, setPosts, postsBusy, refreshPosts } = c
  const [ig, setIg] = useState(null)
  const [igBusy, setIgBusy] = useState(false)
  const [igLoading, setIgLoading] = useState(Boolean(user)) // account lookup running
  const [igConnecting, setIgConnecting] = useState(false) // finishing the Instagram login (?code in the URL)
  useEffect(() => {
    if (!user) { setIgLoading(false); return }
    setIgLoading(true)
    if (/[?&]code=/.test(location.search)) setIgConnecting(true)
    finishInstagramLogin().then((r) => { if (r) say(r.missingInsights ? `Instagrami u lidh (@${r.username}), por pa lejen për statistikat – shtoje te Meta dhe lidhe sërish` : 'Instagrami u lidh: @' + r.username) }).catch((e) => say('Lidhja e Instagramit dështoi: ' + e.message)).finally(() => { setIgConnecting(false); getInstagramAccount().then(setIg).catch(() => {}).finally(() => setIgLoading(false)) })
  }, [user])
  // Full-size render, as sent to Instagram
  async function fullCanvas() { const c = document.createElement('canvas'); await fontsReady(); renderTo(c, tpl, type, th, data, 1); return c }
  async function publishDirect(again = false) {
    if (igBusy || (publishedRef.current && !again)) return
    if (!captionOk()) return
    setIgBusy(true); setIgLink('')
    try {
      const c = await fullCanvas()
      const jpg = c.toDataURL('image/jpeg', 0.92)
      const r = await publishToInstagram(jpg, caption, type)
      if (!r?.id) throw new Error('Instagrami nuk ktheu ID të postimit')
      const igx = { ig_media_id: String(r.id), ig_permalink: r.permalink || null }
      // posting again = a new post row (the previous one stays as it is)
      if (again) { idRef.current = null; pathsRef.current = {}; photoRef.current.dirty = Boolean(photoRef.current.blob); photo2Saved.current = '' }
      if (!idRef.current) idRef.current = newId()
      const rowId = idRef.current, now = new Date().toISOString()
      setPublished({ id: rowId, ...igx, permalink: igx.ig_permalink }); setIgLink(igx.ig_permalink || ''); say('U postua në Instagram')
      // show it under "Të postuarat" right away; the saved row replaces it after refreshPosts()
      let url = ''; try { url = thumb().toDataURL('image/jpeg', 0.75) } catch {}
      setPosts((list) => [{ ...(list.find((p) => p.id === rowId) || {}), ...metaNow('posted'), ...igx, id: rowId, url: url || list.find((p) => p.id === rowId)?.url, created_at: list.find((p) => p.id === rowId)?.created_at || now, updated_at: now }, ...list.filter((p) => p.id !== rowId)])
      setIgFeed((f) => ({ ...f, loaded: false })) // reload the Instagram feed (merged by ig_media_id, no duplicate)
      const b = await new Promise((res) => c.toBlob(res, 'image/png'))
      await remember(b || undefined, igx)
    } catch (e) { say('Postimi dështoi: ' + e.message) }
    setIgBusy(false)
  }
  // Planned post: the final JPEG is uploaded now; instagram-scheduler publishes it at `at` (ISO time)
  async function schedulePost(at) {
    if (igBusy || !user || !ig || !captionOk()) return false
    setIgBusy(true)
    try {
      const jpg = await toBlob(await fullCanvas(), 'image/jpeg', 0.92)
      clearTimeout(draftT.current); dirty.current = false
      const ok = await persist('scheduled', jpg, { scheduled_at: at, schedule_error: null })
      if (!ok) throw new Error('serveri nuk u arrit')
      say('U planifikua për ' + fmtWhen(at)); refreshPosts()
      return true
    } catch (e) { say('Planifikimi dështoi: ' + e.message); return false }
    finally { setIgBusy(false) }
  }
  function markIgDeleted(mediaIds) {
    const gone = new Set((mediaIds || []).map(String)); if (!gone.size) return
    const hit = (p) => p.ig_media_id && gone.has(String(p.ig_media_id))
    const n = Math.max(posts.filter(hit).length, 0)
    setPosts((list) => list.filter((p) => !hit(p)))
    const now = new Date().toISOString(), loc = localPosts()
    if (loc.some(hit)) writeLocal(loc.map((p) => (hit(p) ? { ...p, ig_deleted_at: now } : p)))
    setIgFeed((f) => ({ ...f, media: f.media.filter((m) => !gone.has(String(m.id))) }))
    if (n) say(n === 1 ? '1 postim u fshi në Instagram dhe u hoq nga lista' : `${n} postime u fshinë në Instagram dhe u hoqën nga lista`)
  }
  // Linku i Instagramit për postimet e vjetra pa ig_permalink (kërkohet një herë për seancë)
  const linkTried = useRef(new Set())
  useEffect(() => {
    if (!user || !ig) return
    const need = posts.filter((p) => postStatus(p) === 'posted' && !p.ig_permalink && !linkTried.current.has(p.id))
    if (!need.length) return
    need.forEach((p) => linkTried.current.add(p.id))
    findPermalinks(need.map((p) => ({ id: p.id, media_id: p.ig_media_id || null, caption: p.caption || '', at: p.updated_at || p.created_at })))
      .then(({ links }) => {
        if (!links || !Object.keys(links).length) return
        setPosts((list) => list.map((p) => (links[p.id] ? { ...p, ig_permalink: links[p.id] } : p)))
        const loc = localPosts(); if (loc.some((p) => links[p.id])) LS.set('posts', JSON.stringify(loc.map((p) => (links[p.id] ? { ...p, ig_permalink: links[p.id] } : p))))
      }).catch(() => {})
  }, [posts, ig, user])
  // What is actually published on the connected Instagram account (also posts made outside the app or from
  // another app login connected to the same account). Loaded once per session + with the refresh button;
  // the last result is cached per Instagram account in localStorage so the list shows instantly.
  const [igFeed, setIgFeed] = useState({ media: [], loaded: false, busy: false, error: '', code: '' })
  const [igStats, setIgStats] = useState({}) // media id -> latest insights fetched in this session
  const feedKey = ig?.ig_user_id ? 'igfeed_' + ig.ig_user_id : ''
  useEffect(() => {
    setIgStats({})
    if (!feedKey) { setIgFeed({ media: [], loaded: false, busy: false, error: '', code: '' }); return }
    let media = []; try { media = JSON.parse(LS.get(feedKey, '[]')) } catch {}
    setIgFeed({ media, loaded: false, busy: false, error: '', code: '' })
  }, [feedKey])
  async function loadIgFeed() {
    if (!user || !ig) return null
    setIgFeed((f) => ({ ...f, busy: true, error: '', code: '' }))
    try {
      // media ids of our posted rows, so the server can verify which ones were deleted on Instagram
      const known = posts.filter((p) => postStatus(p) === 'posted' && p.ig_media_id).map((p) => String(p.ig_media_id))
      const r = await listInstagramMedia(MAX_POSTED, known)
      if (r.error) { setIgFeed((f) => ({ ...f, busy: false, loaded: true, error: r.error, code: r.code || 'instagram' })); return null }
      const media = r.media || []
      setIgFeed({ media, loaded: true, busy: false, error: '', code: '' })
      if (r.deleted?.length) markIgDeleted(r.deleted)
      try { LS.set(feedKey, JSON.stringify(media)) } catch {}
      return media
    } catch (e) { setIgFeed((f) => ({ ...f, busy: false, loaded: true, error: e.message, code: 'network' })); return null }
  }
  const postsView = useMemo(() => mergeIgFeed(posts, user && ig ? igFeed.media : [], igStats), [posts, igFeed.media, igStats, user, ig])
  // Instagram statistics for every published post (app rows cached in posts.ig_stats, all media also in
  // instagram_media_stats). Refreshed automatically when older than 6h (once per session) or with the button.
  const [stats, setStats] = useState({ busy: false, needsReconnect: false, error: '' })
  const statsAuto = useRef(false)
  async function refreshStats(manual = true, rows = postsView) {
    // statistics only for the MAX_POSTED most recent published posts
    const items = latestPosted(rows.filter((p) => postStatus(p) === 'posted' && p.ig_media_id)).map((p) => ({ id: p.id, media_id: String(p.ig_media_id) }))
    if (!user || !ig || !items.length) return
    setStats((s) => ({ ...s, busy: true, error: '' }))
    try {
      const r = await fetchInsights(items)
      const byMedia = {}
      for (const it of items) if (r.stats?.[it.id]) byMedia[it.media_id] = r.stats[it.id]
      setIgStats((m) => ({ ...m, ...byMedia }))
      setPosts((list) => list.map((p) => (r.stats?.[p.id] ? { ...p, ig_stats: r.stats[p.id], ig_stats_at: r.stats[p.id].fetched_at } : p)))
      setStats({ busy: false, needsReconnect: Boolean(r.needsReconnect), error: '' })
      if (r.deleted?.length) markIgDeleted(r.deleted)
      if (manual) say(r.needsReconnect ? 'Lidhe sërish Instagramin për statistikat' : 'Statistikat u përditësuan')
    } catch (e) { setStats({ busy: false, needsReconnect: false, error: 'Statistikat nuk u ngarkuan' }); if (manual) say('Statistikat nuk u ngarkuan') }
  }
  // Refresh button: Instagram feed first (new media), then statistics for everything
  async function refreshInstagram() {
    const media = await loadIgFeed()
    await refreshStats(true, media ? mergeIgFeed(posts, media, igStats) : postsView)
  }
  useEffect(() => { if (user && ig && !postsBusy && !igFeed.loaded && !igFeed.busy) loadIgFeed() }, [user, ig, postsBusy, igFeed.loaded])
  useEffect(() => {
    if (statsAuto.current || !user || !ig || postsBusy || !igFeed.loaded) return
    const pub = postsView.filter((p) => postStatus(p) === 'posted' && p.ig_media_id)
    if (!pub.length) return
    statsAuto.current = true
    if (pub.some((p) => !p.ig_stats?.fetched_at || Date.now() - Date.parse(p.ig_stats.fetched_at) > 6 * 36e5)) refreshStats(false)
  }, [postsView, ig, user, postsBusy, igFeed.loaded])
  const statsNeedReconnect = Boolean(ig) && (stats.needsReconnect || !hasInsightsScope(ig))
  // Ku të çojë "Hape në Instagram": postimi i saktë, ose profili nëse linku s'dihet
  // Only for rows published to Instagram (media id or permalink); null otherwise
  const igUrlFor = (p) => (postStatus(p) === 'posted' ? p.ig_permalink || igProfileUrl(ig?.username || contact.instagram) : null)

  return { ig, setIg, igLoading, igConnecting, igBusy, setIgBusy, igFeed, refreshInstagram, stats, refreshStats, statsNeedReconnect, postsView, igUrlFor, publishDirect, schedulePost }
}
