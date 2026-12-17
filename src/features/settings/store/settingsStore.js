import { create } from 'zustand'
import { loadSettings, saveSettings } from '@/features/settings/api/settingsApi.js'
import { EMPTY_CONTACT } from '@/features/editor/lib/fields.js'
import { LS } from '@/lib/storage/localStorage.js'
import { loadImg } from '@/lib/image/imageUtils.js'
import { say } from '@/features/ui/store/toastStore.js'
import { useAuthStore } from '@/features/auth/store/authStore.js'

const readContact = () => {
  try {
    return { ...EMPTY_CONTACT, ...JSON.parse(LS.get('contact', '{}')) }
  } catch {
    return EMPTY_CONTACT
  }
}

// Shop settings: custom logo + contact details (localStorage is the cache, Supabase the source when signed in).
export const useSettingsStore = create((set, get) => ({
  contact: readContact(),
  logoUrl: LS.get('logo'),
  logoImg: null,
  synced: !useAuthStore.getState().user, // Supabase settings loaded (or no account)

  setContactAll: (v) => set((s) => ({ contact: typeof v === 'function' ? v(s.contact) : v })),
  setContact: (k, v) => get().setContactAll((o) => ({ ...o, [k]: v })),
  setLogoImg: (logoImg) => set({ logoImg }),
  setSynced: (synced) => set({ synced }),
  setLogoUrl: (v) => {
    const logoUrl = typeof v === 'function' ? v(get().logoUrl) : v
    if (logoUrl === get().logoUrl) return
    set({ logoUrl })
    loadLogo()
  },
}))

function loadLogo() {
  const { logoUrl, setLogoImg } = useSettingsStore.getState()
  if (logoUrl)
    loadImg(logoUrl)
      .then(setLogoImg)
      .catch(() => setLogoImg(null))
  else setLogoImg(null)
}

// Effects that sync with the outside world: localStorage (cache), the logo image, and Supabase (load on login, debounced save).
export function initSettingsSync() {
  const st = () => useSettingsStore.getState()
  let saveT = null
  loadLogo()
  LS.set('contact', JSON.stringify(st().contact))
  // Ngarko cilësimet nga Supabase (localStorage mbetet si cache)
  const loadRemote = () => {
    const user = useAuthStore.getState().user
    if (!user) return
    loadSettings(user.id)
      .then((s) => {
        if (s) {
          st().setLogoUrl(s.logo || '')
          st().setContactAll((o) => ({ ...o, ...Object.fromEntries(['phone', 'whatsapp', 'address', 'instagram'].filter((k) => s[k]).map((k) => [k, s[k]])) }))
        }
      })
      .catch(() => say('Pa lidhje – po përdoren të dhënat e ruajtura në pajisje'))
      .finally(() => st().setSynced(true))
  }
  const saveRemote = () => {
    const { logoUrl, contact, synced } = st(),
      user = useAuthStore.getState().user
    LS.set('logo', logoUrl)
    if (!user || !synced) return
    clearTimeout(saveT)
    saveT = setTimeout(() => saveSettings(user.id, { logo: logoUrl, ...contact }).catch(() => saveSettings(user.id, { logo: logoUrl }).catch(() => {})), 800)
  }
  loadRemote()
  saveRemote()
  const offS = useSettingsStore.subscribe((s, p) => {
    if (s.contact !== p.contact) LS.set('contact', JSON.stringify(s.contact))
    if (s.contact !== p.contact || s.logoUrl !== p.logoUrl || s.synced !== p.synced) saveRemote()
  })
  const offA = useAuthStore.subscribe((s, p) => {
    if (s.user !== p.user) {
      loadRemote()
      saveRemote()
    }
  })
  return () => {
    offS()
    offA()
  }
}

export const resetSettingsStore = () =>
  useSettingsStore.setState({ ...useSettingsStore.getInitialState(), contact: readContact(), logoUrl: LS.get('logo'), synced: !useAuthStore.getState().user }, true)
