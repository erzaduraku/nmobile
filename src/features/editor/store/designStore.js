import { create } from 'zustand'
import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { fontsReady } from '@/features/templates/index.js'
import { themeById } from '@/features/themes/themes.js'
import { EMPTY_X } from '@/features/editor/lib/fields.js'
import { EMPTY_SPECS, composeSpec, parseSpec } from '@/features/editor/lib/specFields.js'
import { LS } from '@/lib/storage/localStorage.js'
import { loadImg } from '@/lib/image/imageUtils.js'
import { usePhotoStore } from './photoStore.js'
import { useSettingsStore } from '@/features/settings/store/settingsStore.js'

// setter that also accepts an updater function, like a useState setter
const field = (set, k) => (v) => set((s) => ({ [k]: typeof v === 'function' ? v(s[k]) : v }))

// The design being edited: product fields, template/theme/type, current wizard tab.
export const useDesignStore = create((set, get) => ({
  ready: false, // fonts loaded
  tab: 'foto',
  type: 'post',
  tpl: 'hero',
  theme: 'standard',
  model: '',
  price: '',
  offer: '',
  specF: EMPTY_SPECS,
  spec: composeSpec(EMPTY_SPECS), // derived from specF (kept in sync by setSpecF)
  x: EMPTY_X,
  img2: null,
  code: '',
  region: '',
  noActive: false,
  info: LS.get('info'),
  cta: LS.get('cta', 'Bli Tani!'),

  setReady: field(set, 'ready'),
  setTab: field(set, 'tab'),
  setType: field(set, 'type'),
  setTpl: field(set, 'tpl'),
  setTheme: field(set, 'theme'),
  setModel: field(set, 'model'),
  setPrice: field(set, 'price'),
  setOffer: field(set, 'offer'),
  setCode: field(set, 'code'),
  setRegion: field(set, 'region'),
  setNoActive: field(set, 'noActive'),
  setInfo: field(set, 'info'),
  setCta: field(set, 'cta'),
  setSpecF: (f) =>
    set((s) => {
      const specF = typeof f === 'function' ? f(s.specF) : f
      return { specF, spec: composeSpec(specF) }
    }),
  setSpecField: (id, v) => get().setSpecF((f) => ({ ...f, [id]: v })),
  setSpec: (t) => get().setSpecF(parseSpec(t)),
  setXAll: (v) => {
    const prev = get().x.photo2
    set((s) => ({ x: typeof v === 'function' ? v(s.x) : v }))
    syncImg2(prev)
  },
  setX: (k, v) => get().setXAll((o) => ({ ...o, [k]: v })),
}))

// second photo (x.photo2, a dataURL) -> decoded image used by the templates
function syncImg2(prev) {
  const p = useDesignStore.getState().x.photo2
  if (p === prev) return
  if (p)
    loadImg(p)
      .then((im) => useDesignStore.setState({ img2: im }))
      .catch(() => useDesignStore.setState({ img2: null }))
  else useDesignStore.setState({ img2: null })
}

export const useTheme = () => useDesignStore((s) => themeById(s.theme)) // `th`: themeById returns a stable object
export const getTheme = () => themeById(useDesignStore.getState().theme)
export const usePreview = () => {
  const img = usePhotoStore((s) => s.img)
  return useDesignStore((s) => Boolean(img) && !['foto', 'template'].includes(s.tab))
}

// What the templates draw: the current `data` object (memoised, same shape as before).
export function useRenderData() {
  const img = usePhotoStore((s) => s.img),
    imgOrig = usePhotoStore((s) => s.imgOrig)
  const { model, price, offer, spec, info, cta, code, region, noActive, x, img2 } = useDesignStore(
    useShallow((s) => ({ model: s.model, price: s.price, offer: s.offer, spec: s.spec, info: s.info, cta: s.cta, code: s.code, region: s.region, noActive: s.noActive, x: s.x, img2: s.img2 }))
  )
  const contact = useSettingsStore((s) => s.contact),
    logoImg = useSettingsStore((s) => s.logoImg)
  return useMemo(
    () => ({ img, imgOrig, model, price, offer, spec, info, cta, code, region, noActive, ...x, img2, contact, logo: logoImg }),
    [img, imgOrig, model, price, offer, spec, info, cta, code, region, noActive, x, img2, contact, logoImg]
  )
}
// same object for code outside React (saving, exporting)
export function getRenderData() {
  const { model, price, offer, spec, info, cta, code, region, noActive, x, img2 } = useDesignStore.getState()
  const { img, imgOrig } = usePhotoStore.getState(),
    { contact, logoImg } = useSettingsStore.getState()
  return { img, imgOrig, model, price, offer, spec, info, cta, code, region, noActive, ...x, img2, contact, logo: logoImg }
}

// Effects that sync with the outside world: fonts, localStorage (info / cta are remembered on this device).
export function initDesignSync() {
  let alive = true
  fontsReady().then(() => {
    if (alive) useDesignStore.setState({ ready: true })
  })
  const save = ({ info, cta }) => {
    LS.set('info', info)
    LS.set('cta', cta)
  }
  save(useDesignStore.getState())
  const off = useDesignStore.subscribe((s, p) => {
    if (s.info !== p.info || s.cta !== p.cta) save(s)
  })
  return () => {
    alive = false
    off()
  }
}

// Back to the initial design (the app shell was closed, e.g. on sign-out); localStorage values are read again
export const resetDesignStore = () => useDesignStore.setState({ ...useDesignStore.getInitialState(), info: LS.get('info'), cta: LS.get('cta', 'Bli Tani!') }, true)
