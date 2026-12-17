import { Eye, Users, Heart, MessageCircle, Bookmark, Send } from 'lucide-react'

// Compact numbers: 1250 -> 1,3K
const n = (v) =>
  typeof v !== 'number' ? '–' : v >= 1e6 ? (v / 1e6).toFixed(1).replace('.', ',') + 'M' : v >= 1e4 ? Math.round(v / 1e3) + 'K' : v >= 1e3 ? (v / 1e3).toFixed(1).replace('.', ',') + 'K' : String(v)
const STATS = [
  ['views', Eye, 'Shikime'],
  ['reach', Users, 'Arritje'],
  ['likes', Heart, 'Pëlqime'],
  ['comments', MessageCircle, 'Komente'],
  ['saved', Bookmark, 'Ruajtje'],
  ['shares', Send, 'Ndarje'],
]
export default function StatsGrid({ s }) {
  const rows = STATS.filter(([k]) => !(s.media_product_type === 'STORY' && ['likes', 'comments', 'saved'].includes(k)))
  return (
    <div className="grid grid-cols-3 gap-x-1 gap-y-1 mt-2 rounded-xl bg-neutral-50 p-1.5">
      {rows.map(([k, I, l]) => (
        <div key={k} title={l} className="flex items-center gap-1 text-xs text-neutral-700 min-w-0">
          <I size={12} className="text-neutral-400 shrink-0" aria-label={l} />
          <span className="font-bold truncate">{n(s[k])}</span>
        </div>
      ))}
    </div>
  )
}
