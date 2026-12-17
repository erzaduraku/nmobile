import { ArrowLeft, X } from 'lucide-react'

// Round header button (back / close)
const ROUND_BTN = 'w-11 h-11 rounded-full bg-neutral-100 grid place-items-center'

// Editor step header: back + "Hapi i nga n" + close, with a clickable progress bar
export default function EditorHeader({ steps, index, enabled, onBack, onClose, onStep }) {
  const step = steps[index]
  return (
    <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-neutral-100 px-3 pt-3 pb-2">
      <div className="flex items-center gap-2">
        <button onClick={onBack} className={ROUND_BTN} aria-label="Kthehu">
          <ArrowLeft size={22} />
        </button>
        <div className="flex-1 text-center">
          <div className="text-xs text-neutral-500 font-semibold">
            Hapi {index + 1} nga {steps.length}
          </div>
          <div className="font-extrabold text-lg leading-tight">{step.name}</div>
        </div>
        <button onClick={onClose} className={ROUND_BTN} aria-label="Mbyll">
          <X size={22} />
        </button>
      </div>
      <div className="flex gap-1.5 mt-3">
        {steps.map((s, k) => (
          <button key={s.id} disabled={!enabled} onClick={() => onStep(s.id)} className={`h-1.5 flex-1 rounded-full ${k <= index ? 'bg-brand' : 'bg-neutral-200'}`} aria-label={s.name} />
        ))}
      </div>
    </header>
  )
}
