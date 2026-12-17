import { MARK_W, LOGO_VARIANTS } from '@/lib/canvas/logoGeom.js'
import MarkShape from './MarkShape.jsx'

export default function Mark({ size = 36, variant = 'red' }) {
  return (
    <svg width={(size * MARK_W) / 100} height={size} viewBox={`0 0 ${MARK_W} 100`} aria-hidden="true">
      <MarkShape color={LOGO_VARIANTS[variant].a} />
    </svg>
  )
}
