import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { MONTHS, WD_SHORT, cap, dayOk, pad, parts } from '@/features/posts/lib/scheduleCalendar.js'

// Compact month grid, Monday first
export default function MonthGrid({ day, today, onPick }) {
  const [view, setView] = useState(day.slice(0, 7) + '-01')
  const p = parts(view),
    lead = (p.wd + 6) % 7
  const len = new Date(Date.UTC(p.y, p.m + 1, 0)).getUTCDate()
  const cells = [...Array(lead).fill(null), ...Array.from({ length: len }, (_, i) => `${view.slice(0, 8)}${pad(i + 1)}`)]
  const shift = (n) => setView(new Date(Date.UTC(p.y, p.m + n, 1)).toISOString().slice(0, 10))
  return (
    <div className="rounded-2xl border-2 border-neutral-200 p-2">
      <div className="flex items-center justify-between mb-1">
        <button
          type="button"
          disabled={view <= today.slice(0, 7) + '-01'}
          onClick={() => shift(-1)}
          className="w-8 h-8 grid place-items-center rounded-xl disabled:opacity-30"
          aria-label="Muaji i kaluar"
        >
          <ChevronLeft size={18} />
        </button>
        <span className="font-extrabold text-sm">
          {cap(MONTHS[p.m])} {p.y}
        </span>
        <button type="button" onClick={() => shift(1)} className="w-8 h-8 grid place-items-center rounded-xl" aria-label="Muaji tjetër">
          <ChevronRight size={18} />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {[1, 2, 3, 4, 5, 6, 0].map((w) => (
          <span key={w} className="text-[10px] font-bold text-neutral-400 py-1">
            {WD_SHORT[w]}
          </span>
        ))}
        {cells.map((c, i) =>
          c ? (
            <button
              key={c}
              type="button"
              disabled={!dayOk(c)}
              onClick={() => onPick(c)}
              className={`h-8 rounded-xl text-sm font-bold disabled:text-neutral-300 ${c === day ? 'bg-brand text-white' : c === today ? 'text-brand' : 'text-neutral-700'}`}
            >
              {parts(c).d}
            </button>
          ) : (
            <span key={'e' + i} />
          )
        )}
      </div>
    </div>
  )
}
