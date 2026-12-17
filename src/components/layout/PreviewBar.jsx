import { Maximize2 } from 'lucide-react'
import PostCanvas from '@/components/canvas/PostCanvas.jsx'
import { TEMPLATES } from '@/features/templates/index.js'

// Sticky live preview under the editor header; tapping it opens the full-size view
export default function PreviewBar({ tpl, type, th, data, ready, onZoom }) {
  return (
    <div className="sticky top-[97px] z-10 bg-neutral-50 border-b border-neutral-100 py-3">
      <button
        type="button"
        onClick={onZoom}
        aria-label="Shiko të madhe"
        className="relative block mx-auto rounded-xl overflow-hidden shadow-lg"
        style={{ width: type === 'story' ? 'calc(30vh * 0.5625)' : 'calc(30vh * 0.8)', maxWidth: '80%' }}
      >
        <PostCanvas tpl={tpl} type={type} theme={th} data={data} scale={0.4} ready={ready} />
        <span className="absolute bottom-1.5 right-1.5 w-7 h-7 rounded-full bg-black/55 text-white grid place-items-center">
          <Maximize2 size={14} />
        </span>
      </button>
      <p className="text-center text-xs text-neutral-500 mt-2">
        {TEMPLATES.find((t) => t.id === tpl).name} · {th.name} · {type === 'post' ? 'Post' : 'Story'}
      </p>
    </div>
  )
}
