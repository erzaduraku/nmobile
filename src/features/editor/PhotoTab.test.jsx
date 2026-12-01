// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import PhotoTab from './PhotoTab.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

function mount(ed) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  act(() => root.render(<PhotoTab ed={ed} />))
  return {
    host,
    unmount() {
      act(() => root.unmount())
      host.remove()
    },
  }
}

function click(button) {
  act(() => button.dispatchEvent(new MouseEvent('click', { bubbles: true })))
}

function editorProps(setBgRemoved) {
  return {
    img: { src: 'blob:photo' },
    onPhoto: vi.fn(),
    photoMissing: false,
    bg: { removed: false, smooth: false, busy: '', progress: 0 },
    setBgRemoved,
    photoBlob: () => ({ orig: null }),
  }
}

const buttonContaining = (host, text) =>
  [...host.querySelectorAll('button')].find((button) => button.textContent.includes(text))

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('PhotoTab background removal actions', () => {
  test('the main action delegates method selection to flood-fill then AI fallback', () => {
    const setBgRemoved = vi.fn()
    const view = mount(editorProps(setBgRemoved))

    click(buttonContaining(view.host, 'Sfond i ndërlikuar'))

    expect(setBgRemoved).toHaveBeenCalledWith(true)
    view.unmount()
  })

  test('the explicit AI action requests AI directly', () => {
    const setBgRemoved = vi.fn()
    const view = mount(editorProps(setBgRemoved))

    click(buttonContaining(view.host, 'Hiq sfondin (AI)'))

    expect(setBgRemoved).toHaveBeenCalledWith(true, true)
    view.unmount()
  })
})
