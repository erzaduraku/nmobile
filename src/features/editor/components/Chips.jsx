import { useState } from 'react'
import { Check, X } from 'lucide-react'
import { LS } from '@/lib/storage/localStorage.js'

const load = (field) => {
  try {
    const a = JSON.parse(LS.get('chips_' + field, '[]'))
    return Array.isArray(a) ? a.filter((s) => typeof s === 'string') : []
  } catch {
    return []
  }
}
const same = (a, b) => a.toLowerCase() === b.toLowerCase()
const base = 'min-h-[40px] rounded-full text-sm font-bold border-2'

// Chips only: built-in `list` + user-added chips (saved per `field`) + a "+ Shto" chip.
// `norm` normalises typed/current values (default: trim).
const Chips = ({ list, value, onPick, field, norm = (v) => (v || '').trim(), className = 'mb-2' }) => {
  const [custom, setCustom] = useState(() => (field ? load(field) : []))
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const cur = norm(value)
  const items = [...list, ...custom.filter((c) => !list.some((l) => same(l, c)))]
  const extra = cur && !items.some((c) => same(c, cur)) ? cur : null // value not in the list (e.g. old draft)
  const isCustom = (c) => custom.includes(c) && !list.includes(c)
  const close = () => {
    setAdding(false)
    setText('')
  }
  const add = () => {
    const v = norm(text)
    if (v && ![...items, ...(extra ? [extra] : [])].some((c) => same(c, v))) {
      const next = [...custom, v]
      setCustom(next)
      if (field) LS.set('chips_' + field, JSON.stringify(next))
      onPick(v)
    }
    close()
  }
  const remove = (c) => {
    const next = custom.filter((y) => y !== c)
    setCustom(next)
    if (field) LS.set('chips_' + field, next.length ? JSON.stringify(next) : '')
    if (same(c, cur)) onPick('')
  }
  const on = (c) => same(c, cur)
  return (
    <div className={`flex flex-wrap gap-2 ${className}`}>
      {[...items, ...(extra ? [extra] : [])].map((c) => (
        <span key={c} className={`${base} inline-flex items-center ${on(c) ? 'bg-brand border-brand text-white' : 'border-neutral-200 text-neutral-700'}`}>
          <button type="button" onClick={() => onPick(on(c) ? '' : c)} className={`min-h-[36px] pl-3 ${isCustom(c) ? 'pr-1' : 'pr-3'}`}>
            {c}
          </button>
          {isCustom(c) && (
            <button type="button" onClick={() => remove(c)} className="w-7 h-7 mr-1 grid place-items-center rounded-full" aria-label={`Hiq ${c}`}>
              <X size={14} />
            </button>
          )}
        </span>
      ))}
      {adding ? (
        <span className={`${base} inline-flex items-center border-brand pl-3 pr-1`}>
          <input
            autoFocus
            className="w-24 bg-transparent outline-none text-sm font-bold"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Shkruaj…"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                add()
              } else if (e.key === 'Escape') close()
            }}
            onBlur={() => {
              if (!text.trim()) close()
            }}
          />
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={add} className="w-8 h-8 grid place-items-center rounded-full bg-brand text-white" aria-label="Shto">
            <Check size={16} />
          </button>
        </span>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className={`${base} px-3 border-dashed border-neutral-300 text-neutral-500`}>
          + Shto
        </button>
      )}
    </div>
  )
}

export default Chips
