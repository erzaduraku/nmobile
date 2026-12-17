import { useShallow } from 'zustand/react/shallow'
import { useDesignStore, useTheme, useRenderData, usePreview } from '@/features/editor/store/designStore.js'
import { usePhotoStore } from '@/features/editor/store/photoStore.js'
import { makeBlob } from '@/features/editor/lib/exportActions.js'
import { lazy, Suspense, useState } from 'react'
import EditorHeader from '@/components/layout/EditorHeader.jsx'
import PreviewBar from '@/components/layout/PreviewBar.jsx'
import StickyAction from '@/components/layout/StickyAction.jsx'
import ImageLightbox from '@/components/ui/ImageLightbox.jsx'
import Spinner from '@/components/ui/Spinner.jsx'
import Toast from '@/components/ui/Toast.jsx'
import ErrorBoundary from '@/components/ui/ErrorBoundary.jsx'
import { TABS as STEPS } from './navigation.js'

// Editor steps are split into their own chunks (loaded when first opened)
const PhotoStep = lazy(() => import('@/features/editor/steps/PhotoStep.jsx'))
const TemplateStep = lazy(() => import('@/features/editor/steps/TemplateStep.jsx'))
const ThemeStep = lazy(() => import('@/features/editor/steps/ThemeStep.jsx'))
const DetailsStep = lazy(() => import('@/features/editor/steps/DetailsStep.jsx'))
const PublishStep = lazy(() => import('@/features/editor/steps/PublishStep.jsx'))

const STEP_VIEW = { foto: PhotoStep, template: TemplateStep, tema: ThemeStep, detajet: DetailsStep, posto: PublishStep }

// Editor layout: step header with back + progress, live preview, the current step, sticky "Vazhdo" action.
export default function EditorScreen({ onHome }) {
  const { tab, setTab, type, tpl, ready } = useDesignStore(useShallow((s) => ({ tab: s.tab, setTab: s.setTab, type: s.type, tpl: s.tpl, ready: s.ready })))
  const img = usePhotoStore((s) => s.img),
    th = useTheme(),
    data = useRenderData(),
    preview = usePreview()
  const [zoom, setZoom] = useState(null) // { src } kur pamja e madhe është hapur; src null = duke u gatuar
  const i = STEPS.findIndex((s) => s.id === tab),
    next = STEPS[i + 1]
  // Pamja e madhe: render në madhësi të plotë (1080×1350 / 1080×1920) që teksti të jetë i qartë.
  const openZoom = async () => {
    setZoom({ src: null })
    const b = await makeBlob()
    const url = URL.createObjectURL(b)
    setZoom((z) => (z ? { src: url } : (URL.revokeObjectURL(url), z))) // u mbyll ndërkohë
  }
  const closeZoom = () =>
    setZoom((z) => {
      if (z?.src) URL.revokeObjectURL(z.src)
      return null
    })
  const back = () => history.back() // previous step, or home from the first one (AppShell reacts to the popstate)

  const View = STEP_VIEW[tab] || PhotoStep
  return (
    <div className="min-h-full max-w-lg mx-auto flex flex-col">
      <EditorHeader steps={STEPS} index={i} enabled={img} onBack={back} onClose={onHome} onStep={setTab} />
      {preview && <PreviewBar tpl={tpl} type={type} th={th} data={data} ready={ready} onZoom={openZoom} />}
      <main className="flex-1 p-4 pb-28">
        <ErrorBoundary key={tab} name={'step:' + tab}>
          <Suspense fallback={<Spinner />}>
            <View />
          </Suspense>
        </ErrorBoundary>
      </main>
      {next && img && <StickyAction label={`Vazhdo: ${next.name}`} onClick={() => setTab(next.id)} />}
      {zoom && <ImageLightbox src={zoom.src} alt="Pamja e postimit" onClose={closeZoom} />}
      <Toast />
    </div>
  )
}
