import { useEffect, useRef, useState } from 'react'
import { loadSettings, saveSettings } from '@/features/settings/api/settingsApi.js'
import { EMPTY_CONTACT } from '@/features/editor/lib/fields.js'
import { LS } from '@/lib/storage/localStorage.js'
import { loadImg } from '@/lib/image/imageUtils.js'

// Shop settings: custom logo + contact details (localStorage is the cache, Supabase the source when signed in).
export default function useSettings({ user, say }) {
  const [contact, setContactAll] = useState(() => { try { return { ...EMPTY_CONTACT, ...JSON.parse(LS.get('contact', '{}')) } } catch { return EMPTY_CONTACT } })
  const setContact = (k, v) => setContactAll((o) => ({ ...o, [k]: v }))
  useEffect(() => { LS.set('contact', JSON.stringify(contact)) }, [contact])
  const [logoUrl, setLogoUrl] = useState(LS.get('logo'))
  const [logoImg, setLogoImg] = useState(null)
  const [settings, setSettings] = useState(false)
  const [synced, setSynced] = useState(!user)
  const saveT = useRef(null)
  useEffect(() => { if (logoUrl) loadImg(logoUrl).then(setLogoImg).catch(() => setLogoImg(null)); else setLogoImg(null) }, [logoUrl])
  // Ngarko cilësimet nga Supabase (localStorage mbetet si cache)
  useEffect(() => {
    if (!user) return
    loadSettings(user.id).then((s) => { if (s) { setLogoUrl(s.logo || ''); setContactAll((o) => ({ ...o, ...Object.fromEntries(['phone', 'whatsapp', 'address', 'instagram'].filter((k) => s[k]).map((k) => [k, s[k]])) })) } }).catch(() => say('Pa lidhje – po përdoren të dhënat e ruajtura në pajisje')).finally(() => setSynced(true))
  }, [user])
  useEffect(() => {
    LS.set('logo', logoUrl)
    if (!user || !synced) return
    clearTimeout(saveT.current)
    saveT.current = setTimeout(() => saveSettings(user.id, { logo: logoUrl, ...contact }).catch(() => saveSettings(user.id, { logo: logoUrl }).catch(() => {})), 800)
  }, [logoUrl, contact, user, synced])

  return { contact, setContact, setContactAll, logoUrl, setLogoUrl, logoImg, setLogoImg, settings, setSettings, synced, setSynced, saveT }
}
