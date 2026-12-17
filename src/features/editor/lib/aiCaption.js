import { useDesignStore } from '@/features/editor/store/designStore.js'
import { useCaptionStore } from '@/features/editor/store/captionStore.js'
import { useSettingsStore } from '@/features/settings/store/settingsStore.js'
// "Gjenero me AI": asks the generate-caption edge function (Groq) for an Albanian caption written from the
// product data already in the editor. Nothing is asked from the user again; unknown fields are simply left out.
import { invokeFn } from '@/lib/supabase/functions.js'
import { normField } from './specFields.js'

export async function generateAiCaption(previous = '') {
  const { model, price, offer, info, cta, x = {}, specF = {}, code, region, noActive } = useDesignStore.getState()
  const contact = useSettingsStore.getState().contact || {},
    { capOpts } = useCaptionStore.getState()
  const fields = {
    model,
    series: x.series,
    price,
    oldPrice: x.oldPrice,
    offer,
    info,
    cta,
    slogan: x.slogan,
    title: x.title,
    ram: normField('ram', specF.ram),
    storage: normField('storage', specF.storage) || x.capacity,
    camera: normField('camera', specF.camera),
    battery: normField('battery', specF.battery),
    screen: normField('screen', specF.screen),
    specExtra: specF.extra,
    condition: x.condition,
    colors: (x.colors || []).map((c) => [c?.name, c?.delta].filter(Boolean).join(' ')),
    notes: [...(x.notes || []), ...(noActive ? ['No Active (i paaktivizuar)'] : [])],
    region: [region, code && 'Kodi ' + code].filter(Boolean).join(' · '),
    contact,
  }
  const r = await invokeFn('generate-caption', { fields, opts: { style: capOpts.style, price: capOpts.price, contact: capOpts.contact, tags: capOpts.tags }, previous })
  if (!r?.caption) throw new Error('AI nuk dha tekst. Provo sërish.')
  return r.caption
}
