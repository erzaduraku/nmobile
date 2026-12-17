import { create } from 'zustand'

let toastT = null

// Transient message above the bottom bar. `say(m)` shows it; it hides itself after a time that grows with the length.
export const useToastStore = create((set) => ({
  toast: '',
  setToast: (toast) => set({ toast }),
  say: (m) => {
    set({ toast: m })
    clearTimeout(toastT)
    toastT = setTimeout(() => set({ toast: '' }), Math.min(9000, Math.max(2600, String(m).length * 60)))
  },
}))

// for plain functions / other stores
export const say = (m) => useToastStore.getState().say(m)
