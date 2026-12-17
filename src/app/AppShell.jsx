import { lazy, Suspense, useEffect, useState } from 'react'
import Logo from '@/components/ui/Logo.jsx'
import Spinner from '@/components/ui/Spinner.jsx'
import BusyOverlay from '@/components/ui/BusyOverlay.jsx'
import Toast from '@/components/ui/Toast.jsx'
import BottomNav from '@/components/layout/BottomNav.jsx'
import { initStores } from './initStores.js'
import { useSettingsStore } from '@/features/settings/store/settingsStore.js'
import { usePhotoStore } from '@/features/editor/store/photoStore.js'
import { useDraftStore } from '@/features/drafts/store/draftStore.js'
import { refreshPosts } from '@/features/posts/store/postsStore.js'
import ErrorBoundary from '@/components/ui/ErrorBoundary.jsx'
import HomePage from '@/features/posts/components/HomePage.jsx'
import { useDesignStore } from '@/features/editor/store/designStore.js'
import { useHistoryNav } from '@/hooks/useHistoryNav.js'
import { TABS } from './navigation.js'
import EditorScreen from './EditorScreen.jsx'

// Screens are split into their own chunks (loaded when first opened)
const PostsPage = lazy(() => import('@/features/posts/components/PostsPage.jsx'))
const SettingsPage = lazy(() => import('@/features/settings/components/SettingsPage.jsx'))

// App shell. Outside the editor: bottom nav (Kryefaqja / Postimet / Cilësime).
// The editor itself (steps, preview, sticky action) is rendered by EditorScreen.
export default function AppShell() {
  useEffect(() => initStores(), [])
  // back from the Instagram login (?code or ?error): open Settings, where the connection result is shown
  const [screen, setScreen] = useState(() => (/[?&](code|error)=/.test(location.search) ? 'settings' : 'home'))
  // Back button: history depth = home 0, Postimet/Cilësime 1, editor 1 + step index; Back goes up one level
  const stepIdx = useDesignStore((s) =>
    Math.max(
      0,
      TABS.findIndex((t) => t.id === s.tab)
    )
  )
  useHistoryNav(screen === 'editor' ? 1 + stepIdx : screen === 'home' ? 0 : 1, (d) => {
    if (d < 1) setScreen('home')
    else if (screen === 'editor') useDesignStore.getState().setTab(TABS[Math.min(d, TABS.length) - 1].id)
  })
  const logoUrl = useSettingsStore((s) => s.logoUrl)
  // Photos are loaded before the editor opens, so it never shows a half-restored draft
  const reuse = async (p) => {
    await useDraftStore.getState().reuse(p)
    setScreen('editor')
  }
  useEffect(() => {
    if (screen !== 'editor') refreshPosts()
  }, [screen])

  const [photoBusy, setPhotoBusy] = useState(false)
  const startNew = async (e) => {
    setPhotoBusy(true)
    try {
      useDraftStore.getState().newPost()
      await usePhotoStore.getState().onPhoto(e)
      setScreen('editor')
    } finally {
      setPhotoBusy(false)
    }
  }

  if (screen === 'editor') return <EditorScreen onHome={() => setScreen('home')} />

  return (
    <div className="min-h-full max-w-lg mx-auto flex flex-col pb-24">
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-neutral-100 px-4 py-3 flex justify-center">
        <Logo size={32} custom={logoUrl} />
      </header>
      <main className="flex-1 p-4">
        {screen === 'home' && <HomePage onPhoto={startNew} openPosts={() => setScreen('posts')} openEditor={() => setScreen('editor')} openSettings={() => setScreen('settings')} />}
        <Suspense fallback={<Spinner />}>
          {screen === 'posts' && (
            <ErrorBoundary name="posts">
              <PostsPage reuse={reuse} />
            </ErrorBoundary>
          )}
          {screen === 'settings' && (
            <ErrorBoundary name="settings">
              <SettingsPage />
            </ErrorBoundary>
          )}
        </Suspense>
      </main>
      <BottomNav screen={screen} onChange={setScreen} />
      <Toast />
      {photoBusy && <BusyOverlay text="Po përgatitet fotoja…" />}
    </div>
  )
}
