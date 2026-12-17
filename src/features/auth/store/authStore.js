import { create } from 'zustand'

// The signed-in Supabase user (null = local mode). Set once by App.jsx when the session changes;
// every other store/screen reads it from here instead of receiving it as a prop.
export const useAuthStore = create((set) => ({
  user: null,
  setUser: (user) => set({ user }),
}))

export const getUser = () => useAuthStore.getState().user
