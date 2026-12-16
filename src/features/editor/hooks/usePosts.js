import { useEffect, useState } from 'react'
import { listPosts, deletePost, reschedulePost, cancelSchedule } from '@/features/posts/api/postsApi.js'
import { localPosts, writeLocal, removeLocal } from '@/features/posts/lib/localPosts.js'
import { idbPut, photoKey, dataURLToBlob } from '@/lib/storage/photoStore.js'

// Posts list (server rows + device-only rows) and actions on it: refresh, reschedule, cancel schedule, delete.
export default function usePosts(c) {
  const { user, say, idRef, pathsRef, photoRef, photo2Saved, setDraftId } = c
  const planAction = (fn, msg) => async (...a) => { try { await fn(...a); say(msg); refreshPosts() } catch (e) { say('Nuk u ruajt: ' + (e.message || e)) } }
  const reschedule = planAction((p, at) => reschedulePost(p.id, at), 'Ora u ndryshua')
  const unschedule = planAction((p) => cancelSchedule(user.id, p.id), 'Planifikimi u anulua – u kthye në draft')
  const [posts, setPosts] = useState([])
  const [postsBusy, setPostsBusy] = useState(false)
  // Posts deleted directly on Instagram (posts.ig_deleted_at, migration 012) are hidden everywhere; rows/photos are kept
  const visible = (p) => !p.ig_deleted_at
  async function refreshPosts() {
    setPostsBusy(true)
    try {
      if (user) {
        // server rows + drafts that could only be saved on this device (synced on the next successful save)
        const server = await listPosts(), ids = new Set(server.map((p) => p.id))
        const pend = localPosts().filter((p) => p.pending === user.id && !ids.has(p.id))
        setPosts([...pend, ...server].filter(visible).sort((a, b) => String(b.updated_at || b.created_at).localeCompare(String(a.updated_at || a.created_at))))
      } else setPosts(localPosts().filter((p) => !p.pending && visible(p)))
    } catch { setPosts(localPosts().filter(visible)); say('Postimet nuk u ngarkuan nga serveri') }
    setPostsBusy(false)
  }
  useEffect(() => { refreshPosts() }, [user])
  async function removePost(p) {
    if (user && !p.pending) { try { await deletePost(p) } catch { say('Fshirja dështoi'); return } }
    removeLocal(p.id)
    if (p.id === idRef.current) { idRef.current = null; pathsRef.current = {}; photoRef.current.dirty = Boolean(photoRef.current.blob); photo2Saved.current = ''; setDraftId(null) }
    refreshPosts()
  }
  // One-time move of photos that older versions kept as dataURLs inside localStorage into IndexedDB.
  useEffect(() => {
    (async () => {
      const moved = {}
      for (const p of localPosts()) {
        const m = {}
        if (typeof p.photoUrl === 'string' && p.photoUrl.startsWith('data:')) { try { await idbPut(photoKey(p.id), await dataURLToBlob(p.photoUrl)); m.photoUrl = undefined; m.hasPhoto = true } catch {} }
        if (typeof p.extra?.photo2 === 'string' && p.extra.photo2.startsWith('data:')) { try { await idbPut(photoKey(p.id, 'photo2'), await dataURLToBlob(p.extra.photo2)); m.extra = { ...p.extra, photo2: '' } } catch {} }
        if (Object.keys(m).length) moved[p.id] = m
      }
      if (Object.keys(moved).length) writeLocal(localPosts().map((p) => (moved[p.id] ? { ...p, ...moved[p.id] } : p)))
    })()
  }, [])

  return { posts, setPosts, postsBusy, setPostsBusy, refreshPosts, reschedule, unschedule, removePost, localPosts }
}
