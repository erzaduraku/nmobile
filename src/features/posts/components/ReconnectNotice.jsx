import { AlertTriangle, Link2 } from 'lucide-react'
import { startInstagramLogin } from '@/features/instagram/api/instagram.js'

// Amber "reconnect Instagram" notice (expired link or missing statistics permission)
export default function ReconnectNotice({ title, text }) {
  return (
    <div className="mb-4 rounded-2xl border-2 border-amber-300 bg-amber-50 p-3 flex items-start gap-2">
      <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">
        <div className="text-sm font-bold">{title}</div>
        <p className="text-xs text-neutral-600 mt-0.5">{text}</p>
        <button onClick={startInstagramLogin} className="mt-2 rounded-xl bg-brand text-white text-xs font-bold px-3 py-1.5 flex items-center gap-1">
          <Link2 size={14} /> Lidhe sërish
        </button>
      </div>
    </div>
  )
}
