import { Check } from 'lucide-react'
import { THEME_ICON } from '@/features/themes/themeIcons.js'

const Sparkles0 = () => null

export default function ThemeCard({ t, on, onPick }) {
  const I = THEME_ICON[t.id] || Sparkles0
  return (
    <button onClick={onPick} className={`relative rounded-2xl border-2 overflow-hidden text-left ${on ? 'border-brand ring-4 ring-red-100' : 'border-neutral-200'}`}>
      <div className="h-16 flex items-center justify-center" style={{ background: `linear-gradient(135deg, ${t.accent} 0%, ${t.accent} 45%, ${t.dark} 45%, ${t.dark} 75%, ${t.accent2} 75%)` }}>
        <span className="bg-white rounded-full p-2 shadow">
          <I size={22} color={t.accent} />
        </span>
      </div>
      <div className="p-3">
        <div className="font-bold">{t.name}</div>
        <div className="text-xs text-neutral-500 leading-snug">{t.desc}</div>
      </div>
      {on && (
        <span className="absolute top-2 right-2 bg-brand text-white rounded-full p-1">
          <Check size={16} />
        </span>
      )}
    </button>
  )
}
