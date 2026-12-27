import { create } from 'zustand'
import { useMemo } from 'react'
import { MAX_POSTED, postStatus, reschedulePost, cancelSchedule } from '@/features/posts/api/postsApi.js'
import { latestPosted } from '@/features/posts/lib/limits.js'
import { mergeIgFeed } from '@/features/posts/lib/igFeed.js'
import { fmtWhen } from '@/features/posts/lib/schedule.js'
import { newId } from '@/features/posts/lib/localPosts.js'
import { finishInstagramLogin, getInstagramAccount, publishToInstagram, igProfileUrl, fetchInsights, hasInsightsScope, listInstagramMedia } from '@/features/instagram/api/instagram.js'
import { LS } from '@/lib/storage/localStorage.js'
import { toBlob } from '@/lib/image/imageUtils.js'
import { say } from '@/features/ui/store/toastStore.js'
import { useAuthStore } from '@/features/auth/store/authStore.js'
import { useDesignStore } from '@/features/editor/store/designStore.js'
import { getCaption, captionOk } from '@/features/editor/store/captionStore.js'
import { useSettingsStore } from '@/features/settings/store/settingsStore.js'
import { usePostsStore, refreshPosts } from '@/features/posts/store/postsStore.js'
import { useDraftStore, persist, metaNow, detachRow, idRef, draftT, dirty } from '@/features/drafts/store/draftStore.js'
import { fullCanvas, thumb } from '@/features/editor/lib/exportActions.js'
import { reportError } from '@/lib/errors.js'

const EMPTY_FEED = { media: [], loaded: false, busy: false, error: '', code: '' }
const user = () => useAuthStore.getState().user

// Instagram: connection, direct publish / scheduling, the account's media feed and post statistics.
export const useInstagramStore = create((set, get) => ({
  ig: null,
  igBusy: false,
  igLoading: Boolean(useAuthStore.getState().user), // account lookup running
  igConnecting: false, // finishing the Instagram login (?code in the URL)
  igLink: '',
  // The design currently open is already on Instagram: { id (post row), ig_media_id, permalink } or null.
  // Set after a successful direct publish and when a posted row is reopened; cleared by real edits / a new post.
  // While set, the final step shows "Postuar në Instagram" instead of the publish button (no double posting).
  published: null,
  // What is actually published on the connected Instagram account (also posts made outside the app or from
  // another app login connected to the same account). Loaded once per session + with the refresh button;
  // the last result is cached per Instagram account in localStorage so the list shows instantly.
  igFeed: EMPTY_FEED,
  igStats: {}, // media id -> latest insights fetched in this session
  // Instagram statistics for every published post (app rows cached in posts.ig_stats, all media also in
  // instagram_media_stats). Refreshed automatically when older than 6h (once per session) or with the button.
  stats: { busy: false, needsReconnect: false, error: '' },

  setIg: (ig) => set({ ig }),
  setIgBusy: (igBusy) => set({ igBusy }),
  setIgLink: (igLink) => set({ igLink }),
  setPublished: (published) => set({ published }),
  setIgFeed: (v) => set((s) => ({ igFeed: typeof v === 'function' ? v(s.igFeed) : v })),

  publishDirect: async (again = false) => {
    if (get().igBusy || (get().published && !again)) return
    if (!captionOk()) return
    set({ igBusy: true, igLink: '' })
    try {
      const c = await fullCanvas()
      const jpg = c.toDataURL('image/jpeg', 0.92)
      const r = await publishToInstagram(jpg, getCaption(), useDesignStore.getState().type)
      if (!r?.id) throw new Error('Instagrami nuk ktheu ID të postimit')
      const igx = { ig_media_id: String(r.id), ig_permalink: r.permalink || null }
      // posting again = a new post row (the previous one stays as it is)
      if (again) detachRow()
      if (!idRef.current) idRef.current = newId()
      const rowId = idRef.current,
        now = new Date().toISOString()
      set({ published: { id: rowId, ...igx, permalink: igx.ig_permalink }, igLink: igx.ig_permalink || '' })
      say('U postua në Instagram')
      // show it under "Të postuarat" right away; the saved row replaces it after refreshPosts()
      let url = ''
      try {
        url = thumb().toDataURL('image/jpeg', 0.75)
      } catch (e) {
        reportError(e, 'instagram.thumb')
      }
      usePostsStore.getState().setPosts((list) => [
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
      get().setIgFeed((f) => ({ ...f, loaded: false })) // reload the Instagram feed (merged by ig_media_id, no duplicate)
      const b = await new Promise((res) => c.toBlob(res, 'image/png'))
      await useDraftStore.getState().remember(b || undefined, igx)
    } catch (e) {
      // unknown_result: the post may be live, so it is not called a failure
      say(e.code === 'unknown_result' ? e.message : 'Postimi dështoi: ' + e.message)
    }
    set({ igBusy: false })
  },
  // Planned post: the final JPEG is uploaded now; instagram-scheduler publishes it at `at` (ISO time)
  schedulePost: async (at) => {
    if (get().igBusy || !user() || !get().ig || !captionOk()) return false
    set({ igBusy: true })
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
      set({ igBusy: false })
    }
  },
  reschedule: (p, at) => planAction(() => reschedulePost(p.id, at), 'Ora u ndryshua'),
  unschedule: (p) => planAction(() => cancelSchedule(user().id, p.id), 'Planifikimi u anulua – u kthye në draft'),

  loadIgFeed: async () => {
    const { ig, setIgFeed } = get(),
      u = user()
    if (!u || !ig) return null
    const feedKey = ig.ig_user_id ? 'igfeed_' + ig.ig_user_id : ''
    setIgFeed((f) => ({ ...f, busy: true, error: '', code: '' }))
    try {
      // media ids of our posted rows, so the server can verify which ones were deleted on Instagram
      const known = usePostsStore
        .getState()
        .posts.filter((p) => postStatus(p) === 'posted' && p.ig_media_id)
        .map((p) => String(p.ig_media_id))
      const r = await listInstagramMedia(MAX_POSTED, known)
      if (r.error) {
        setIgFeed((f) => ({ ...f, busy: false, loaded: true, error: r.error, code: r.code || 'instagram' }))
        return null
      }
      const media = r.media || []
      setIgFeed({ media, loaded: true, busy: false, error: '', code: '' })
      if (r.deleted?.length) usePostsStore.getState().markIgDeleted(r.deleted)
      try {
        LS.set(feedKey, JSON.stringify(media))
      } catch {
        /* silent on purpose: the feed cache is optional (localStorage quota) */
      }
      return media
    } catch (e) {
      setIgFeed((f) => ({ ...f, busy: false, loaded: true, error: e.message, code: 'network' }))
      return null
    }
  },
  refreshStats: async (manual = true, rows = getPostsView()) => {
    // statistics only for the MAX_POSTED most recent published posts
    const items = latestPosted(rows.filter((p) => postStatus(p) === 'posted' && p.ig_media_id)).map((p) => ({ id: p.id, media_id: String(p.ig_media_id) }))
    if (!user() || !get().ig || !items.length) return
    set((s) => ({ stats: { ...s.stats, busy: true, error: '' } }))
    try {
      const r = await fetchInsights(items)
      const byMedia = {}
      for (const it of items) if (r.stats?.[it.id]) byMedia[it.media_id] = r.stats[it.id]
      set((s) => ({ igStats: { ...s.igStats, ...byMedia } }))
      usePostsStore.getState().setPosts((list) => list.map((p) => (r.stats?.[p.id] ? { ...p, ig_stats: r.stats[p.id], ig_stats_at: r.stats[p.id].fetched_at } : p)))
      set({ stats: { busy: false, needsReconnect: Boolean(r.needsReconnect), error: '' } })
      if (r.deleted?.length) usePostsStore.getState().markIgDeleted(r.deleted)
      if (manual) say(r.needsReconnect ? 'Lidhe sërish Instagramin për statistikat' : 'Statistikat u përditësuan')
    } catch (e) {
      set({ stats: { busy: false, needsReconnect: false, error: 'Statistikat nuk u ngarkuan' } })
      if (manual) say('Statistikat nuk u ngarkuan')
    }
  },
  // Refresh button: Instagram feed first (new media), then statistics for everything
  refreshInstagram: async () => {
    const posts = usePostsStore.getState().posts,
      igStats = get().igStats,
      postsView = getPostsView()
    const media = await get().loadIgFeed()
    await get().refreshStats(true, media ? mergeIgFeed(posts, media, igStats) : postsView)
  },
}))

// reschedule / unschedule: run, tell the user, reload the list
async function planAction(fn, msg) {
  try {
    await fn()
    say(msg)
    refreshPosts()
  } catch (e) {
    say('Nuk u ruajt: ' + (e.message || e))
  }
}

// Merged list: our rows + what is on the Instagram account (memoised on its inputs, like the old useMemo)
let view = { args: [], out: [] }
function mergeView(posts, media, stats, u, ig) {
  const args = [posts, media, stats, u, ig]
  if (view.args.length && args.every((a, i) => a === view.args[i])) return view.out
  view = { args, out: mergeIgFeed(posts, u && ig ? media : [], stats) }
  return view.out
}
export function getPostsView() {
  const { ig, igFeed, igStats } = useInstagramStore.getState()
  return mergeView(usePostsStore.getState().posts, igFeed.media, igStats, user(), ig)
}
export function usePostsView() {
  const posts = usePostsStore((s) => s.posts),
    media = useInstagramStore((s) => s.igFeed.media),
    stats = useInstagramStore((s) => s.igStats)
  const u = useAuthStore((s) => s.user),
    ig = useInstagramStore((s) => s.ig)
  return useMemo(() => mergeView(posts, media, stats, u, ig), [posts, media, stats, u, ig])
}
export const selectStatsNeedReconnect = (s) => Boolean(s.ig) && (s.stats.needsReconnect || !hasInsightsScope(s.ig))
// Ku të çojë "Hape në Instagram": postimi i saktë, ose profili nëse linku s'dihet
// Only for rows published to Instagram (media id or permalink); null otherwise
export const igUrlFor = (p) => (postStatus(p) === 'posted' ? p.ig_permalink || igProfileUrl(useInstagramStore.getState().ig?.username || useSettingsStore.getState().contact.instagram) : null)

let statsAuto = false
// Account lookup on login, the feed cache per account, feed load and the 6h automatic statistics refresh.
export function initInstagramSync() {
  const S = () => useInstagramStore.getState()
  statsAuto = false
  const loadAccount = () => {
    if (!user()) {
      set({ igLoading: false })
      return
    }
    set({ igLoading: true })
    if (/[?&]code=/.test(location.search)) set({ igConnecting: true })
    finishInstagramLogin()
      .then((r) => {
        if (r) say(r.missingInsights ? `Instagrami u lidh (@${r.username}), por pa lejen për statistikat – shtoje te Meta dhe lidhe sërish` : 'Instagrami u lidh: @' + r.username)
      })
      .catch((e) => say('Lidhja e Instagramit dështoi: ' + e.message))
      .finally(() => {
        set({ igConnecting: false })
        getInstagramAccount()
          .then((ig) => set({ ig }))
          .catch(() => {})
          .finally(() => set({ igLoading: false }))
      })
  }
  const set = (p) => useInstagramStore.setState(p)
  const feedKeyOf = (ig) => (ig?.ig_user_id ? 'igfeed_' + ig.ig_user_id : '')
  const resetFeed = () => {
    set({ igStats: {} })
    const key = feedKeyOf(S().ig)
    if (!key) {
      set({ igFeed: EMPTY_FEED })
      return
    }
    let media = []
    try {
      media = JSON.parse(LS.get(key, '[]'))
    } catch {
      /* silent on purpose: a corrupt cache just means an empty one */
    }
    set({ igFeed: { ...EMPTY_FEED, media } })
  }
  const maybeLoadFeed = () => {
    const { igFeed, ig } = S()
    if (user() && ig && !usePostsStore.getState().postsBusy && !igFeed.loaded && !igFeed.busy) S().loadIgFeed()
  }
  const maybeAutoStats = () => {
    const { ig, igFeed } = S()
    if (statsAuto || !user() || !ig || usePostsStore.getState().postsBusy || !igFeed.loaded) return
    const pub = getPostsView().filter((p) => postStatus(p) === 'posted' && p.ig_media_id)
    if (!pub.length) return
    statsAuto = true
    if (pub.some((p) => !p.ig_stats?.fetched_at || Date.now() - Date.parse(p.ig_stats.fetched_at) > 6 * 36e5)) S().refreshStats(false)
  }
  const react = () => {
    maybeLoadFeed()
    maybeAutoStats()
  }

  loadAccount()
  resetFeed()
  react()
  const offA = useAuthStore.subscribe((s, p) => {
    if (s.user !== p.user) {
      loadAccount()
      react()
    }
  })
  const offI = useInstagramStore.subscribe((s, p) => {
    if (feedKeyOf(s.ig) !== feedKeyOf(p.ig)) resetFeed()
    if (s.ig !== p.ig || s.igFeed.loaded !== p.igFeed.loaded || s.igFeed.media !== p.igFeed.media || s.igStats !== p.igStats) react()
  })
  const offP = usePostsStore.subscribe((s, p) => {
    if (s.posts !== p.posts || s.postsBusy !== p.postsBusy) react()
  })
  return () => {
    offA()
    offI()
    offP()
  }
}

export const resetInstagramStore = () => useInstagramStore.setState({ ...useInstagramStore.getInitialState(), igLoading: Boolean(user()) }, true)
