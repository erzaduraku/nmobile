import { lazy, Suspense, useEffect, useState } from 'react'
import Logo from '@/components/ui/Logo.jsx'
import Spinner from '@/components/ui/Spinner.jsx'
import BusyOverlay from '@/components/ui/BusyOverlay.jsx'
import Toast from '@/components/ui/Toast.jsx'
import BottomNav from '@/components/layout/BottomNav.jsx'
import useEditor from '@/features/editor/hooks/useEditor.js'
import HomePage from '@/features/posts/components/HomePage.jsx'
import EditorScreen from './EditorScreen.jsx'

// Screens are split into their own chunks (loaded when first opened)
const PostsPage = lazy(() => import('@/features/posts/components/PostsPage.jsx'))
const SettingsPage = lazy(() => import('@/features/settings/components/SettingsPage.jsx'))

// App shell. Outside the editor: bottom nav (Kryefaqja / Postimet / Cilësime).
// The editor itself (steps, preview, sticky action) is rendered by EditorScreen.
export default function AppShell({ user }) {
  const base = useEditor(user)
  // back from the Instagram login (?code or ?error): open Settings, where the connection result is shown
  const [screen, setScreen] = useState(() => (/[?&](code|error)=/.test(location.search) ? 'settings' : 'home'))
  const { logoUrl, toast, onPhoto, reuse, refreshPosts } = base
  // Photos are loaded before the editor opens, so it never shows a half-restored draft
  const ed = { ...base, reuse: async (p) => { await reuse(p); setScreen('editor') } }
  useEffect(() => { if (screen !== 'editor') refreshPosts() }, [screen])

  const [photoBusy, setPhotoBusy] = useState(false)
  const startNew = async (e) => {
    setPhotoBusy(true)
    try { base.newPost(); await onPhoto(e); setScreen('editor') } finally { setPhotoBusy(false) }
  }

  if (screen === 'editor') return <EditorScreen ed={ed} onHome={() => setScreen('home')} />

  return (
    <div className="min-h-full max-w-lg mx-auto flex flex-col pb-24">
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-neutral-100 px-4 py-3 flex justify-center"><Logo size={32} custom={logoUrl} /></header>
      <main className="flex-1 p-4">
        {screen === 'home' && <HomePage ed={ed} onPhoto={startNew} openPosts={() => setScreen('posts')} openEditor={() => setScreen('editor')} openSettings={() => setScreen('settings')} />}
        <Suspense fallback={<Spinner />}>
          {screen === 'posts' && <PostsPage ed={ed} />}
          {screen === 'settings' && <SettingsPage ed={ed} />}
        </Suspense>
      </main>
      <BottomNav screen={screen} onChange={setScreen} />
      <Toast message={toast} />
      {photoBusy && <BusyOverlay text="Po përgatitet fotoja…" />}
    </div>
  )
}
