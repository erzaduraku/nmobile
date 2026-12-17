import { useEffect, useRef, useState } from 'react'
import { renderTo } from '@/features/templates/index.js'

export default function PostCanvas({ tpl, type, theme, data, scale = 0.3, className = '', ready }) {
  const ref = useRef(null)
  const [drawn, setDrawn] = useState(false)
  useEffect(() => {
    if (!ready || !ref.current) {
      setDrawn(false)
      return
    }
    const id = requestAnimationFrame(() => {
      renderTo(ref.current, tpl, type, theme, data, scale)
      setDrawn(true)
    })
    return () => cancelAnimationFrame(id)
  }, [tpl, type, theme, data, scale, ready])
  return (
    <>
      {!drawn && <div className={`w-full bg-neutral-200 animate-pulse ${type === 'story' ? 'aspect-[9/16]' : 'aspect-[4/5]'}`} />}
      <canvas ref={ref} className={`w-full h-auto ${drawn ? 'block' : 'hidden'} ${className}`} />
    </>
  )
}
