import { useToastStore } from '@/features/ui/store/toastStore.js'
import { initDesignSync, resetDesignStore } from '@/features/editor/store/designStore.js'
import { resetPhotoStore } from '@/features/editor/store/photoStore.js'
import { resetCaptionStore } from '@/features/editor/store/captionStore.js'
import { initSettingsSync, resetSettingsStore } from '@/features/settings/store/settingsStore.js'
import { initPostsSync, resetPostsStore } from '@/features/posts/store/postsStore.js'
import { initInstagramSync, resetInstagramStore } from '@/features/instagram/store/instagramStore.js'
import { initAutosave, migrateLegacyPhotos, resetDraftStore } from '@/features/drafts/store/draftStore.js'

// Wires the effects that sync the stores with the outside world (fonts, localStorage, Supabase, Instagram, timers)
// and the autosave watcher. Called once when the app shell mounts; the returned cleanup also puts every store back
// to its initial state, so signing out and in again starts clean (like the old per-mount hook state).
export function initStores() {
  const offs = [initDesignSync(), initSettingsSync(), initPostsSync(), initInstagramSync(), initAutosave()]
  migrateLegacyPhotos()
  return () => {
    offs.forEach((off) => off())
    resetDraftStore()
    resetInstagramStore()
    resetPostsStore()
    resetSettingsStore()
    resetCaptionStore()
    resetPhotoStore()
    resetDesignStore()
    useToastStore.setState(useToastStore.getInitialState(), true)
  }
}
