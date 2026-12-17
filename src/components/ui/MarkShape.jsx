import { useId } from 'react'
import { N_SHAPE, SLASH, pts } from '@/lib/canvas/logoGeom.js'

export default function MarkShape({ color }) {
  const id = useId().replace(/:/g, '')
  return (
    <>
      <defs>
        <clipPath id={id}>
          <path clipRule="evenodd" d={`M-200 -200H400V300H-200Z M${pts(SLASH).replace(/ /g, ' L')}Z`} />
        </clipPath>
      </defs>
      <polygon points={pts(N_SHAPE)} fill={color} clipPath={`url(#${id})`} />
    </>
  )
}
