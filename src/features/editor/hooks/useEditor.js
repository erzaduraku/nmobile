import { useEffect, useRef, useState } from 'react'
import { fontsReady } from '@/features/templates/index.js'
import { TABS } from '@/app/navigation.js'
import useSettings from './useSettings.js'
import usePhoto from './usePhoto.js'
import useDraft from './useDraft.js'
import useCaption from './useCaption.js'
import usePosts from './usePosts.js'
import useInstagram from './useInstagram.js'

// All editor state + actions. Returned object `ed` is passed to every step component.
// It is composed from focused hooks that share one per-render context object `c`: each hook receives `c`
// (everything the hooks before it returned) and may read values of hooks that run later at call time
// (inside functions/effects), exactly like the single closure it was split from.
export default function useEditor(user) {
  const [ready, setReady] = useState(false)
  const [tab, setTab] = useState('foto')
  const [toast, setToast] = useState('')
  const toastT = useRef(null)
  function say(m) { setToast(m); clearTimeout(toastT.current); toastT.current = setTimeout(() => setToast(''), Math.min(9000, Math.max(2600, String(m).length * 60))) }
  useEffect(() => { fontsReady().then(() => setReady(true)) }, [])

  const c = { user, ready, setReady, tab, setTab, toast, setToast, say }
  Object.assign(c, useSettings(c))
  Object.assign(c, usePhoto(c))
  Object.assign(c, useDraft(c))
  Object.assign(c, useCaption(c))
  Object.assign(c, usePosts(c))
  Object.assign(c, useInstagram(c))

  const idx = TABS.findIndex((t) => t.id === tab)
  const next = TABS[idx + 1]
  const preview = c.img && !['foto', 'template'].includes(tab)

  return { schedulePost: c.schedulePost, reschedule: c.reschedule, unschedule: c.unschedule, capOpts: c.capOpts, setCapOpts: c.setCapOpts, published: c.published, stats: c.stats, refreshStats: c.refreshStats, statsNeedReconnect: c.statsNeedReconnect, postsView: c.postsView, igFeed: c.igFeed, refreshInstagram: c.refreshInstagram, bg: c.bg, setBgRemoved: c.setBgRemoved, photoBlob: c.photoBlob, photoMissing: c.photoMissing, opening: c.opening, igUrlFor: c.igUrlFor, x: c.x, setX: c.setX, setXAll: c.setXAll, img2: c.img2, contact: c.contact, setContact: c.setContact, specF: c.specF, setSpecField: c.setSpecField, code: c.code, setCode: c.setCode, region: c.region, setRegion: c.setRegion, noActive: c.noActive, setNoActive: c.setNoActive, draftId: c.draftId, draftState: c.draftState, saveDraft: c.saveDraft, newPost: c.newPost, caption: c.caption, captionEdited: c.captionEdited, copyCaption: c.copyCaption, cta: c.cta, data: c.data, download: c.download, exporting: c.exporting, igLoading: c.igLoading, igConnecting: c.igConnecting, fileName: c.fileName, idx, ig: c.ig, igBusy: c.igBusy, igLink: c.igLink, img: c.img, info: c.info, localPosts: c.localPosts, logoImg: c.logoImg, logoUrl: c.logoUrl, makeBlob: c.makeBlob, model: c.model, next, offer: c.offer, onPhoto: c.onPhoto, posts: c.posts, postsBusy: c.postsBusy, preview, price: c.price, publishDirect: c.publishDirect, ready, refreshPosts: c.refreshPosts, remember: c.remember, removePost: c.removePost, reuse: c.reuse, saveT: c.saveT, say, setCaption: c.setCaption, setCaptionEdited: c.setCaptionEdited, setCta: c.setCta, setIg: c.setIg, setIgBusy: c.setIgBusy, setIgLink: c.setIgLink, setImg: c.setImg, setInfo: c.setInfo, setLogoImg: c.setLogoImg, setLogoUrl: c.setLogoUrl, setModel: c.setModel, setOffer: c.setOffer, setPosts: c.setPosts, setPostsBusy: c.setPostsBusy, setPrice: c.setPrice, setReady, setSettings: c.setSettings, setSpec: c.setSpec, setSynced: c.setSynced, setTab, setTheme: c.setTheme, setToast, setTpl: c.setTpl, setType: c.setType, setVariant: c.setVariant, settings: c.settings, share: c.share, spec: c.spec, synced: c.synced, tab, th: c.th, theme: c.theme, toast, tpl: c.tpl, type: c.type, user, variant: c.variant }
}
