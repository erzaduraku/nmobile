import { ChevronRight } from 'lucide-react'

// Sticky bottom action of the editor ("Vazhdo: <next step>")
export default function StickyAction({ label, onClick }) {
  return (
    <div className="fixed bottom-0 inset-x-0 z-20 bg-white/95 backdrop-blur border-t border-neutral-100 p-3" style={{ paddingBottom: 'calc(12px + env(safe-area-inset-bottom))' }}>
      <div className="max-w-lg mx-auto">
        <button className="btn-red flex items-center justify-center gap-2" onClick={onClick}>
          {label} <ChevronRight size={22} />
        </button>
      </div>
    </div>
  )
}
