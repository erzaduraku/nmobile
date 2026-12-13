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
    render(nextEd) {
      act(() => root.render(<PhotoTab ed={nextEd} />))
    },
    unmount() {
      act(() => root.unmount())
      host.remove()
    },
  }
}

function click(button) {
  act(() => button.dispatchEvent(new MouseEvent('click', { bubbles: true })))
}

function editorProps(setBgRemoved, orig = null) {
  return {
    img: { src: 'blob:photo' },
    onPhoto: vi.fn(),
    photoMissing: false,
    bg: { removed: false, smooth: false, busy: '', progress: 0 },
    setBgRemoved,
    photoBlob: () => ({ orig }),
  }
}

const buttonContaining = (host, text) =>
  [...host.querySelectorAll('button')].find((button) => button.textContent.includes(text))

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('PhotoTab background removal actions', () => {
  test('the main switch requests only flood-fill', () => {
    const setBgRemoved = vi.fn()
    const view = mount(editorProps(setBgRemoved))

    click(buttonContaining(view.host, 'Sfond i ndërlikuar'))

    expect(setBgRemoved).toHaveBeenCalledWith(true)
    view.unmount()
  })

  test('the AI action is usable after processing finishes and requests AI directly', () => {
    const setBgRemoved = vi.fn()
    const ed = editorProps(setBgRemoved)
    ed.bg.busy = 'flood'
    const view = mount(ed)
    const aiButton = buttonContaining(view.host, 'Hiq sfondin (AI)')
    expect(aiButton.disabled).toBe(true)

    ed.bg.busy = ''
    view.render(ed)
    expect(buttonContaining(view.host, 'Hiq sfondin (AI)').disabled).toBe(false)

    click(buttonContaining(view.host, 'Hiq sfondin (AI)'))

    expect(setBgRemoved).toHaveBeenCalledWith(true, true)
    view.unmount()
  })

  test('the restore button requests the original photo', () => {
    const setBgRemoved = vi.fn()
    const original = new Blob(['original'], { type: 'image/png' })
    const view = mount(editorProps(setBgRemoved, original))

    click(buttonContaining(view.host, 'Rikthe origjinalin'))

    expect(setBgRemoved).toHaveBeenCalledWith(false)
    view.unmount()
  })
})
