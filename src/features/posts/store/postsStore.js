import { create } from 'zustand'
import { listPosts, postStatus } from '@/features/posts/api/postsApi.js'
import { localPosts, writeLocal } from '@/features/posts/lib/localPosts.js'
import { findPermalinks } from '@/features/instagram/api/instagram.js'
import { LS } from '@/lib/storage/localStorage.js'
import { say } from '@/features/ui/store/toastStore.js'
import { useAuthStore } from '@/features/auth/store/authStore.js'
import { useInstagramStore } from '@/features/instagram/store/instagramStore.js'

// Posts list (server rows + device-only rows).
export const usePostsStore = create((set, get) => ({
  posts: [],
  postsBusy: false,
  setPosts: (v) => set((s) => ({ posts: typeof v === 'function' ? v(s.posts) : v })),
  setPostsBusy: (postsBusy) => set({ postsBusy }),

  // Posts deleted directly on Instagram (posts.ig_deleted_at, migration 012) are hidden everywhere; rows/photos are kept
  refreshPosts: async () => {
    const user = useAuthStore.getState().user,
      { setPosts } = get()
    const visible = (p) => !p.ig_deleted_at
    set({ postsBusy: true })
    try {
      if (user) {
        // server rows + drafts that could only be saved on this device (synced on the next successful save)
        const server = await listPosts(),
          ids = new Set(server.map((p) => p.id))
        const pend = localPosts().filter((p) => p.pending === user.id && !ids.has(p.id))
        setPosts([...pend, ...server].filter(visible).sort((a, b) => String(b.updated_at || b.created_at).localeCompare(String(a.updated_at || a.created_at))))
      } else setPosts(localPosts().filter((p) => !p.pending && visible(p)))
    } catch {
      setPosts(localPosts().filter(visible))
      say('Postimet nuk u ngarkuan nga serveri')
    }
    set({ postsBusy: false })
  },

  // Posts that disappeared on Instagram: hide them (rows stay in the database), drop them from the feed cache
  markIgDeleted: (mediaIds) => {
    const gone = new Set((mediaIds || []).map(String))
    if (!gone.size) return
    const hit = (p) => p.ig_media_id && gone.has(String(p.ig_media_id))
    const n = Math.max(get().posts.filter(hit).length, 0)
    get().setPosts((list) => list.filter((p) => !hit(p)))
    const now = new Date().toISOString(),
      loc = localPosts()
    if (loc.some(hit)) writeLocal(loc.map((p) => (hit(p) ? { ...p, ig_deleted_at: now } : p)))
    useInstagramStore.getState().setIgFeed((f) => ({ ...f, media: f.media.filter((m) => !gone.has(String(m.id))) }))
    if (n) say(n === 1 ? '1 postim u fshi në Instagram dhe u hoq nga lista' : `${n} postime u fshinë në Instagram dhe u hoqën nga lista`)
  },
}))

export const refreshPosts = () => usePostsStore.getState().refreshPosts()

// Linku i Instagramit për postimet e vjetra pa ig_permalink (kërkohet një herë për seancë)
const linkTried = new Set()
function lookupPermalinks() {
  const user = useAuthStore.getState().user,
    ig = useInstagramStore.getState().ig,
    { posts, setPosts } = usePostsStore.getState()
  if (!user || !ig) return
  const need = posts.filter((p) => postStatus(p) === 'posted' && !p.ig_permalink && !linkTried.has(p.id))
  if (!need.length) return
  need.forEach((p) => linkTried.add(p.id))
  findPermalinks(need.map((p) => ({ id: p.id, media_id: p.ig_media_id || null, caption: p.caption || '', at: p.updated_at || p.created_at })))
    .then(({ links }) => {
      if (!links || !Object.keys(links).length) return
      setPosts((list) => list.map((p) => (links[p.id] ? { ...p, ig_permalink: links[p.id] } : p)))
      const loc = localPosts()
      if (loc.some((p) => links[p.id])) LS.set('posts', JSON.stringify(loc.map((p) => (links[p.id] ? { ...p, ig_permalink: links[p.id] } : p))))
    })
    .catch(() => {})
}

// Loads the list for the signed-in user (again whenever the user changes) and looks up missing Instagram links.
export function initPostsSync() {
  refreshPosts()
  lookupPermalinks()
  const offA = useAuthStore.subscribe((s, p) => {
    if (s.user !== p.user) {
      refreshPosts()
      lookupPermalinks()
    }
  })
  const offP = usePostsStore.subscribe((s, p) => {
    if (s.posts !== p.posts) lookupPermalinks()
  })
  const offI = useInstagramStore.subscribe((s, p) => {
    if (s.ig !== p.ig) lookupPermalinks()
  })
  return () => {
    offA()
    offP()
    offI()
  }
}

export const resetPostsStore = () => {
  linkTried.clear()
  usePostsStore.setState(usePostsStore.getInitialState(), true)
}
