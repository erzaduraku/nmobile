import { useEffect, useRef, useState } from 'react'
import { makeCaption, DEFAULT_CAPTION_OPTS, IG_MAX_CHARS, IG_MAX_TAGS, countTags } from '@/features/editor/lib/caption.js'
import { LS } from '@/lib/storage/localStorage.js'

// Instagram caption: generated text, style options and the "save with the draft" effect.
export default function useCaption(c) {
  const [variant, setVariant] = useState(0)
  const { say, img, model, price, offer, specF, spec, info, code, region, noActive, x, contact, theme, restoring, dirty, draftT, publishedRef, saveDraft } = c
  const [caption, setCaption] = useState('')
  const [captionEdited, setCaptionEdited] = useState(false)
  // Caption style + toggles (last choice remembered on this device, and saved with each post in extra.caption_opts)
  const [capOpts, setCapOptsState] = useState(() => { try { return { ...DEFAULT_CAPTION_OPTS, ...JSON.parse(LS.get('capopts', '{}')) } } catch { return DEFAULT_CAPTION_OPTS } })
  const setCapOpts = (patch) => setCapOptsState((o) => { const n = { ...o, ...patch }; LS.set('capopts', JSON.stringify(n)); return n })
  // Instagram limits for the caption; shows the reason and returns false when it is too long
  function captionOk() {
    if (caption.length > IG_MAX_CHARS) { say(`Caption-i është shumë i gjatë (${caption.length}/${IG_MAX_CHARS} shkronja)`); return false }
    if (countTags(caption) > IG_MAX_TAGS) { say(`Shumë hashtag (${countTags(caption)}/${IG_MAX_TAGS}) – Instagrami lejon deri në 30`); return false }
    return true
  }
  useEffect(() => { if (!captionEdited) setCaption(makeCaption({ model, price, offer, specF, info, code, region, noActive, ...x, contact }, theme, variant, capOpts)) }, [model, price, offer, spec, info, code, region, noActive, x, contact, theme, variant, captionEdited, capOpts])
  // caption edits / style changes are saved with the draft too (but never turn an already posted design into a new draft)
  const capFirst = useRef(true)
  useEffect(() => {
    if (capFirst.current) { capFirst.current = false; return }
    if (restoring.current || !img || publishedRef.current) return
    dirty.current = true; clearTimeout(draftT.current)
    draftT.current = setTimeout(() => { if (dirty.current) saveDraft(true) }, 2500)
  }, [caption, captionEdited, capOpts])
  async function copyCaption(silent) { try { await navigator.clipboard.writeText(caption); if (!silent) say('Caption u kopjua') } catch { if (!silent) say('Mbaje gishtin mbi tekst dhe kopjo') } }

  return { caption, setCaption, captionEdited, setCaptionEdited, capOpts, setCapOpts, setCapOptsState, variant, setVariant, captionOk, copyCaption }
}
