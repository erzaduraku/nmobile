import { useToastStore } from '@/features/ui/store/toastStore.js'
// Transient message above the bottom bar (text comes from the toast store, see say())
export default function Toast() {
  const message = useToastStore((s) => s.toast)
  if (!message) return null
  return <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-40 bg-neutral-900 text-white px-5 py-3 rounded-full shadow-xl text-center max-w-[90vw] text-sm">{message}</div>
}
