import { useMemo, useState } from 'react'
import { CalendarClock, CalendarDays, X } from 'lucide-react'
import { earliest, toLocalInput, MIN_AHEAD_MIN } from '../lib/schedule.js'
import { useModalBack } from '@/hooks/useHistoryNav.js'
import Chip from './schedule/Chip.jsx'
import Stepper from './schedule/Stepper.jsx'
import MonthGrid from './schedule/MonthGrid.jsx'
import { WD, WD_SHORT, MONTHS, cap, QUICK_TIMES, pad, parts, addDays, isoAt, okAt, dayOk } from '@/features/posts/lib/scheduleCalendar.js'

// Albanian date + time picker (Europe/Budapest) for a planned post. onSave(isoTime) may return a promise.
export default function ScheduleModal({ title = 'Planifiko postimin', initial, onSave, onClose }) {
  useModalBack(onClose)
  const start = useMemo(() => {
    const ms = initial && Date.parse(initial) > earliest() ? Date.parse(initial) : earliest() + 50 * 60e3
    const v = toLocalInput(Math.ceil(ms / 300e3) * 300e3)
    return { day: v.slice(0, 10), h: Number(v.slice(11, 13)), m: Number(v.slice(14, 16)) }
  }, [initial])
  const today = toLocalInput(Date.now()).slice(0, 10)
  const [day, setDay] = useState(start.day)
  const [h, setH] = useState(start.h)
  const [m, setM] = useState(start.m)
  const [cal, setCal] = useState(false)
  const [busy, setBusy] = useState(false)
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i))
  const ok = okAt(day, h, m),
    dp = parts(day)
  const save = async () => {
    setBusy(true)
    try {
      await onSave(isoAt(day, h, m))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-3" onClick={onClose}>
      <div className="w-full max-w-sm rounded-2xl bg-white p-4 space-y-4 max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div className="font-extrabold text-lg flex items-center gap-2">
            <CalendarClock size={20} className="text-brand" /> {title}
          </div>
          <button type="button" onClick={onClose} className="w-8 h-8 grid place-items-center rounded-xl bg-neutral-100" aria-label="Mbyll">
            <X size={16} />
          </button>
        </div>
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-bold text-neutral-600">Dita</span>
            <button
              type="button"
              onClick={() => setCal((c) => !c)}
              className={`text-xs font-bold flex items-center gap-1 rounded-xl px-2 py-1 ${cal ? 'bg-brand-soft text-brand' : 'text-neutral-500'}`}
            >
              <CalendarDays size={14} /> Kalendar
            </button>
          </div>
          {cal ? (
            <MonthGrid
              day={day}
              today={today}
              onPick={(d) => {
                setDay(d)
                setCal(false)
              }}
            />
          ) : (
            <div className="flex gap-2 overflow-x-auto -mx-4 px-4 pb-1 snap-x">
              {days.map((d, i) => {
                const p = parts(d)
                return (
                  <Chip key={d} on={d === day} disabled={!dayOk(d)} onClick={() => setDay(d)} className="snap-start shrink-0 min-w-[64px] px-3 py-2 flex flex-col items-center leading-tight">
                    <span className="text-xs">{i === 0 ? 'Sot' : i === 1 ? 'Nesër' : WD_SHORT[p.wd]}</span>
                    <span className="text-lg">{p.d}</span>
                    <span className="text-[11px] font-semibold opacity-80">{cap(MONTHS[p.m].slice(0, 3))}</span>
                  </Chip>
                )
              })}
            </div>
          )}
        </div>
        <div>
          <span className="block text-sm font-bold text-neutral-600 mb-2">Ora</span>
          <div className="grid grid-cols-3 gap-2">
            {QUICK_TIMES.map((t) => {
              const [th, tm] = t.split(':').map(Number)
              return (
                <Chip
                  key={t}
                  on={th === h && tm === m}
                  disabled={!okAt(day, th, tm)}
                  onClick={() => {
                    setH(th)
                    setM(tm)
                  }}
                  className="py-2 text-sm tabular-nums"
                >
                  {t}
                </Chip>
              )
            })}
          </div>
          <div className="flex items-center justify-center gap-2 mt-3">
            <Stepper label="Ora" value={h} onDec={() => setH((v) => (v + 23) % 24)} onInc={() => setH((v) => (v + 1) % 24)} />
            <span className="text-2xl font-extrabold">:</span>
            <Stepper label="Minutat" value={m} onDec={() => setM((v) => (v + 55) % 60)} onInc={() => setM((v) => (v + 5) % 60)} />
          </div>
        </div>
        <div className={`rounded-2xl p-3 text-sm ${ok ? 'bg-brand-soft text-neutral-900' : 'bg-red-50 text-red-700'}`}>
          {ok ? (
            <>
              Do të postohet:{' '}
              <b>
                {WD[dp.wd]}, {dp.d} {MONTHS[dp.m]}, {pad(h)}:{pad(m)}
              </b>
            </>
          ) : (
            <b>Zgjidh një orë të paktën {MIN_AHEAD_MIN} minuta nga tani.</b>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="rounded-2xl bg-neutral-100 font-bold py-3" onClick={onClose}>
            Anulo
          </button>
          <button type="button" className="rounded-2xl bg-brand text-white font-bold py-3 flex items-center justify-center gap-1.5 disabled:opacity-40" disabled={!ok || busy} onClick={save}>
            <CalendarClock size={18} /> {title === 'Ndrysho orën' ? 'Ruaj' : 'Planifiko'}
          </button>
        </div>
      </div>
    </div>
  )
}
