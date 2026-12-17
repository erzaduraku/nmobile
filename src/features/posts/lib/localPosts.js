import { LS } from '@/lib/storage/localStorage.js'
import { idbDel, idbKeys, photoKey } from '@/lib/storage/photoStore.js'
import { MAX_DRAFTS } from '@/features/posts/api/postsApi.js'

export const localPosts = () => {
  try {
    return JSON.parse(LS.get('posts', '[]'))
  } catch {
    return []
  }
}
export const newId = () =>
  globalThis.crypto?.randomUUID
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
        const r = (Math.random() * 16) | 0
        return (ch === 'x' ? r : (r & 3) | 8).toString(16)
      })
// Device list (localStorage): metadata + small thumbnail only; photos are in IndexedDB.
export function writeLocal(out) {
  try {
    localStorage.setItem('nm_posts', JSON.stringify(out))
    return true
  } catch {
    /* silent on purpose: quota exceeded, retried below without images */
  }
  try {
    localStorage.setItem('nm_posts', JSON.stringify(out.map((p, i) => (i ? { ...p, url: undefined } : p))))
    return true
  } catch {
    return false
  }
}
export function saveLocalRow(row) {
  const all = [row, ...localPosts().filter((p) => p.id !== row.id)]
  const keep = new Set(
    all
      .filter((p) => p.status === 'draft')
      .slice(0, MAX_DRAFTS)
      .map((p) => p.id)
  )
  const out = all.filter((p) => p.status !== 'draft' || keep.has(p.id)).slice(0, 40)
  const ok = writeLocal(out)
  const ids = new Set(out.map((p) => p.id))
  idbKeys().then((ks) => {
    const drop = ks.filter((k) => !ids.has(String(k).split(':')[0]))
    if (drop.length) idbDel(...drop)
  })
  return ok
}
export function removeLocal(id) {
  const list = localPosts()
  if (list.some((p) => p.id === id)) writeLocal(list.filter((p) => p.id !== id))
  idbDel(photoKey(id), photoKey(id, 'photo2'), photoKey(id, 'orig'))
}
