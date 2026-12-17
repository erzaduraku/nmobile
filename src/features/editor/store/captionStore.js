import { create } from 'zustand'
import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { makeCaption, DEFAULT_CAPTION_OPTS, IG_MAX_CHARS, IG_MAX_TAGS, countTags } from '@/features/editor/lib/caption.js'
import { LS } from '@/lib/storage/localStorage.js'
import { say } from '@/features/ui/store/toastStore.js'
import { useDesignStore } from './designStore.js'
import { useSettingsStore } from '@/features/settings/store/settingsStore.js'

const setter = (set, k) => (v) => set((s) => ({ [k]: typeof v === 'function' ? v(s[k]) : v }))

const readCapOpts = () => {
  try {
    return { ...DEFAULT_CAPTION_OPTS, ...JSON.parse(LS.get('capopts', '{}')) }
  } catch {
    return DEFAULT_CAPTION_OPTS
  }
}

// Instagram caption. `captionText` is only the hand-edited text: while !captionEdited the caption shown/saved
// is generated from the design (see useCaption / getCaption), so no effect has to write it into state.
export const useCaptionStore = create((set) => ({
  variant: 0,
  captionText: '',
  captionEdited: false,
  // Caption style + toggles (last choice remembered on this device, and saved with each post in extra.caption_opts)
  capOpts: readCapOpts(),

  setVariant: setter(set, 'variant'),
  setCaption: setter(set, 'captionText'),
  setCaptionEdited: setter(set, 'captionEdited'),
  setCapOpts: (patch) =>
    set((s) => {
      const n = { ...s.capOpts, ...patch }
      LS.set('capopts', JSON.stringify(n))
      return { capOpts: n }
    }),
  setCapOptsState: setter(set, 'capOpts'), // loads saved options (reopened post) without touching localStorage
}))

// the generated caption for the given design (pure)
const auto = (d, contact, variant, capOpts) =>
  makeCaption({ model: d.model, price: d.price, offer: d.offer, specF: d.specF, info: d.info, code: d.code, region: d.region, noActive: d.noActive, ...d.x, contact }, d.theme, variant, capOpts)

export function useCaption() {
  const edited = useCaptionStore((s) => s.captionEdited),
    text = useCaptionStore((s) => s.captionText)
  const variant = useCaptionStore((s) => s.variant),
    capOpts = useCaptionStore((s) => s.capOpts)
  const contact = useSettingsStore((s) => s.contact)
  const d = useDesignStore(
    useShallow((s) => ({ model: s.model, price: s.price, offer: s.offer, specF: s.specF, info: s.info, code: s.code, region: s.region, noActive: s.noActive, x: s.x, theme: s.theme }))
  )
  const generated = useMemo(() => (edited ? '' : auto(d, contact, variant, capOpts)), [edited, d, contact, variant, capOpts])
  return edited ? text : generated
}
export function getCaption() {
  const { captionEdited, captionText, variant, capOpts } = useCaptionStore.getState()
  return captionEdited ? captionText : auto(useDesignStore.getState(), useSettingsStore.getState().contact, variant, capOpts)
}

// Instagram limits for the caption; shows the reason and returns false when it is too long
export function captionOk() {
  const caption = getCaption()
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
export async function copyCaption(silent) {
  try {
    await navigator.clipboard.writeText(getCaption())
    if (!silent) say('Caption u kopjua')
  } catch {
    if (!silent) say('Mbaje gishtin mbi tekst dhe kopjo')
  }
}

export const resetCaptionStore = () => useCaptionStore.setState({ ...useCaptionStore.getInitialState(), capOpts: readCapOpts() }, true)
