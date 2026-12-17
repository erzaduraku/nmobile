import { NAV } from '@/app/navigation.js'

// Bottom navigation (outside the editor): Kryefaqja / Postimet / Cilësime
export default function BottomNav({ screen, onChange }) {
  return (
    <nav className="fixed bottom-0 inset-x-0 z-20 bg-white border-t border-neutral-200" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="max-w-lg mx-auto grid grid-cols-3">
        {NAV.map((n) => {
          const on = screen === n.id
          return (
            <button key={n.id} onClick={() => onChange(n.id)} className={`py-2.5 flex flex-col items-center gap-1 text-xs font-semibold ${on ? 'text-brand' : 'text-neutral-500'}`}>
              <span className={`rounded-full px-5 py-1 ${on ? 'bg-brand-soft' : ''}`}>
                <n.icon size={22} />
              </span>
              {n.name}
            </button>
          )
        })}
      </div>
    </nav>
  )
}
