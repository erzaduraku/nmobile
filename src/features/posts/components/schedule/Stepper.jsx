import { Minus, Plus } from 'lucide-react'
import { pad } from '@/features/posts/lib/scheduleCalendar.js'

const Stepper = ({ label, value, onDec, onInc }) => (
  <div className="flex items-center gap-1 rounded-2xl bg-neutral-100 p-1" aria-label={label}>
    <button type="button" onClick={onDec} className="w-9 h-9 rounded-xl bg-white shadow grid place-items-center" aria-label={`${label} më pak`}>
      <Minus size={16} />
    </button>
    <span className="w-10 text-center text-2xl font-extrabold tabular-nums">{pad(value)}</span>
    <button type="button" onClick={onInc} className="w-9 h-9 rounded-xl bg-white shadow grid place-items-center" aria-label={`${label} më shumë`}>
      <Plus size={16} />
    </button>
  </div>
)

export default Stepper
