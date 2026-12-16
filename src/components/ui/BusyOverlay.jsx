import { Loader2 } from 'lucide-react'

// Full-screen overlay with a spinner and a short message; blocks taps while a longer task runs.
export default function BusyOverlay({ text }) {
  return (
    <div role="status" aria-live="polite" className="fixed inset-0 z-50 bg-white/85 backdrop-blur-sm grid place-items-center">
      <div className="flex flex-col items-center gap-3">
        <Loader2 size={36} className="animate-spin text-brand" />
        <div className="font-bold text-neutral-700">{text}</div>
      </div>
    </div>
  )
}
