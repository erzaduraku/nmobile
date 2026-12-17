// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import ErrorBoundary from './ErrorBoundary.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let broken = true
const Bomb = () => {
  if (broken) throw new Error('boom')
  return <p>ok</p>
}

let host, root
beforeEach(() => {
  broken = true
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

describe('ErrorBoundary', () => {
  it('renders the Albanian fallback when a child throws', () => {
    act(() =>
      root.render(
        <ErrorBoundary name="test">
          <Bomb />
        </ErrorBoundary>
      )
    )
    expect(host.textContent).toContain('Diçka shkoi keq')
    const labels = [...host.querySelectorAll('button')].map((b) => b.textContent)
    expect(labels).toEqual(['Provo sërish', 'Rifillo aplikacionin'])
  })
  it('"Provo sërish" re-renders the children', () => {
    act(() =>
      root.render(
        <ErrorBoundary>
          <Bomb />
        </ErrorBoundary>
      )
    )
    broken = false
    act(() => host.querySelector('button').click())
    expect(host.textContent).toBe('ok')
  })
  it('renders children untouched when nothing throws', () => {
    broken = false
    act(() =>
      root.render(
        <ErrorBoundary>
          <Bomb />
        </ErrorBoundary>
      )
    )
    expect(host.textContent).toBe('ok')
  })
})
