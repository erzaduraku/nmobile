// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act, useState } from 'react'
import { useHistoryNav, useModalBack, resetHistoryNav } from './useHistoryNav.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const tick = () => act(() => new Promise((r) => setTimeout(r, 20)))

const Modal = ({ onClose }) => {
  useModalBack(onClose)
  return <i id="modal" />
}
let api
// screen: 'home' | 'posts' | 'editor'; step = editor step index (depth = 1 + step)
function App() {
  const [screen, setScreen] = useState('home'),
    [step, setStep] = useState(0),
    [modal, setModal] = useState(false)
  useHistoryNav(screen === 'home' ? 0 : screen === 'editor' ? 1 + step : 1, (d) => {
    if (d < 1) setScreen('home')
    else if (screen === 'editor') setStep(d - 1)
  })
  api = { setScreen, setStep, setModal }
  return (
    <div id="s">
      {screen}:{step}
      {modal && <Modal onClose={() => setModal(false)} />}
    </div>
  )
}

let host, root
const text = () => host.querySelector('#s').textContent
const hasModal = () => !!host.querySelector('#modal')
beforeEach(async () => {
  resetHistoryNav()
  history.replaceState(null, '')
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<App />))
  await tick()
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  resetHistoryNav()
})

describe('useHistoryNav', () => {
  it('pushes one history entry per level and Back goes up one level at a time', async () => {
    expect(history.state?.nm ?? 0).toBe(0)
    await act(async () => {
      api.setScreen('editor')
    })
    await tick()
    expect(history.state.nm).toBe(1)
    await act(async () => {
      api.setStep(1)
    })
    await tick()
    expect(history.state.nm).toBe(2)
    await act(async () => history.back())
    await tick()
    expect(text()).toBe('editor:0')
    await act(async () => history.back())
    await tick()
    expect(text()).toBe('home:0')
    expect(history.state?.nm ?? 0).toBe(0)
  })
  it('posts/settings is one level: Back returns home', async () => {
    await act(async () => {
      api.setScreen('posts')
    })
    await tick()
    expect(history.state.nm).toBe(1)
    await act(async () => history.back())
    await tick()
    expect(text()).toBe('home:0')
  })
  it('closing from the UI (no Back) pops the matching entries', async () => {
    await act(async () => {
      api.setScreen('editor')
      api.setStep(2)
    })
    await tick()
    expect(history.state.nm).toBe(3)
    await act(async () => {
      api.setScreen('home')
    })
    await tick()
    expect(history.state?.nm ?? 0).toBe(0)
    expect(text()).toBe('home:2')
  })
  it('Back closes an open modal first, then navigates', async () => {
    await act(async () => {
      api.setScreen('editor')
    })
    await tick()
    await act(async () => {
      api.setModal(true)
    })
    await tick()
    expect(hasModal()).toBe(true)
    expect(history.state.nm).toBe(2)
    await act(async () => history.back())
    await tick()
    expect(hasModal()).toBe(false)
    expect(text()).toBe('editor:0')
    await act(async () => history.back())
    await tick()
    expect(text()).toBe('home:0')
  })
  it('closing a modal with its own button removes its history entry', async () => {
    await act(async () => {
      api.setModal(true)
    })
    await tick()
    expect(history.state.nm).toBe(1)
    await act(async () => {
      api.setModal(false)
    })
    await tick()
    expect(history.state?.nm ?? 0).toBe(0)
  })
})
