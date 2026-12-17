import { useDesignStore } from '@/features/editor/store/designStore.js'
import { Check, Lightbulb } from 'lucide-react'
import { THEMES, GROUPS, suggestTheme } from '@/features/themes/themes.js'
import ThemeCard from '@/features/themes/components/ThemeCard.jsx'

export default function ThemeStep() {
  const setTheme = useDesignStore((s) => s.setTheme),
    theme = useDesignStore((s) => s.theme)
  const sug = suggestTheme()
  return (
    <div>
      <h2 className="text-lg font-extrabold">Zgjidh temën</h2>
      <p className="text-sm text-neutral-500 mb-3">Tema ndryshon ngjyrat dhe dekorimin e postimit.</p>
      <button onClick={() => setTheme(sug.theme.id)} className="w-full min-h-[56px] mb-4 flex items-center gap-3 rounded-2xl bg-brand-soft border-2 border-brand/30 p-3 text-left">
        <span className="w-11 h-11 rounded-xl bg-brand text-white grid place-items-center shrink-0">
          <Lightbulb size={22} />
        </span>
        <span className="flex-1">
          <span className="block font-bold">Sugjerim për sot: {sug.theme.name}</span>
          <span className="block text-xs text-neutral-600">
            {sug.reason}
            {sug.upcoming ? ` · Së shpejti: ${sug.upcoming.t.name} (${sug.fmt(sug.upcoming.d)})` : ''}
          </span>
        </span>
        {theme === sug.theme.id ? <Check className="text-brand" /> : <span className="text-brand font-bold text-sm">Përdore</span>}
      </button>
      {GROUPS.map(([g, label]) => (
        <section key={g} className="mb-5">
          <h3 className="font-extrabold mb-2">{label}</h3>
          <div className="grid grid-cols-2 gap-3">
            {THEMES.filter((t) => t.group === g).map((t) => (
              <ThemeCard key={t.id} t={t} on={theme === t.id} onPick={() => setTheme(t.id)} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
