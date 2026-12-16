import { lazy, Suspense, useState } from 'react'
import EditorHeader from '@/components/layout/EditorHeader.jsx'
import PreviewBar from '@/components/layout/PreviewBar.jsx'
import StickyAction from '@/components/layout/StickyAction.jsx'
import ImageLightbox from '@/components/ui/ImageLightbox.jsx'
import Spinner from '@/components/ui/Spinner.jsx'
import Toast from '@/components/ui/Toast.jsx'
import { TABS as STEPS } from './navigation.js'

// Editor steps are split into their own chunks (loaded when first opened)
const PhotoStep = lazy(() => import('@/features/editor/steps/PhotoStep.jsx'))
const TemplateStep = lazy(() => import('@/features/editor/steps/TemplateStep.jsx'))
const ThemeStep = lazy(() => import('@/features/editor/steps/ThemeStep.jsx'))
const DetailsStep = lazy(() => import('@/features/editor/steps/DetailsStep.jsx'))
const PublishStep = lazy(() => import('@/features/editor/steps/PublishStep.jsx'))

const STEP_VIEW = { foto: PhotoStep, template: TemplateStep, tema: ThemeStep, detajet: DetailsStep, posto: PublishStep }

// Editor layout: step header with back + progress, live preview, the current step, sticky "Vazhdo" action.
export default function EditorScreen({ ed, onHome }) {
  const { tab, setTab, img, type, tpl, th, data, ready, preview, toast, makeBlob } = ed
  const [zoom, setZoom] = useState(null) // { src } kur pamja e madhe është hapur; src null = duke u gatuar
  const i = STEPS.findIndex((s) => s.id === tab), next = STEPS[i + 1]
  // Pamja e madhe: render në madhësi të plotë (1080×1350 / 1080×1920) që teksti të jetë i qartë.
  const openZoom = async () => {
    setZoom({ src: null })
    const b = await makeBlob()
    const url = URL.createObjectURL(b)
    setZoom((z) => (z ? { src: url } : (URL.revokeObjectURL(url), z))) // u mbyll ndërkohë
  }
  const closeZoom = () => setZoom((z) => { if (z?.src) URL.revokeObjectURL(z.src); return null })
  const back = () => (i > 0 ? setTab(STEPS[i - 1].id) : onHome())

  const View = STEP_VIEW[tab] || PhotoStep
  return (
    <div className="min-h-full max-w-lg mx-auto flex flex-col">
      <EditorHeader steps={STEPS} index={i} enabled={img} onBack={back} onClose={onHome} onStep={setTab} />
      {preview && <PreviewBar tpl={tpl} type={type} th={th} data={data} ready={ready} onZoom={openZoom} />}
      <main className="flex-1 p-4 pb-28"><Suspense fallback={<Spinner />}><View ed={ed} /></Suspense></main>
      {next && img && <StickyAction label={`Vazhdo: ${next.name}`} onClick={() => setTab(next.id)} />}
      {zoom && <ImageLightbox src={zoom.src} alt="Pamja e postimit" onClose={closeZoom} />}
      <Toast message={toast} />
    </div>
  )
}
