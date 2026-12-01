// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { removeBackground } from '@imgly/background-removal'
import { aiRemove, analyse, canFlood, floodRemove, removeProductBackground } from './bgRemove.js'

// jsdom cannot decode image bytes. blobToImg only supplies the pixels the real
// flood fill then reads through a pixel canvas. The removal code itself is not stubbed.
vi.mock('@imgly/background-removal', () => ({
  removeBackground: vi.fn(),
}))

vi.mock('./photoStore.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    blobToImg: async (blob) => {
      const px = blob.__px
      if (!px) throw new Error('test image has no pixels')
      return {
        naturalWidth: px.w,
        naturalHeight: px.h,
        width: px.w,
        height: px.h,
        src: 'blob:http://127.0.0.1/photo',
        __px: px,
      }
    },
  }
})

function makeCanvas() {
  let width = 0
  let height = 0
  let data = new Uint8ClampedArray(0)
  const resize = () => {
    data = new Uint8ClampedArray(Math.max(0, width * height * 4))
  }
  const ctx = {
    drawImage(src, a, b, c, d, e, f, g, h) {
      const srcData = src._data || src.__px?.data
      const srcW = src._data ? src.width : src.__px.w
      const srcH = src._data ? src.height : src.__px.h
      let sx, sy, sw, sh, dx, dy, dw, dh
      if (h === undefined) {
        sx = 0
        sy = 0
        sw = srcW
        sh = srcH
        dx = a
        dy = b
        dw = c
        dh = d
      } else {
        sx = a
        sy = b
        sw = c
        sh = d
        dx = e
        dy = f
        dw = g
        dh = h
      }
      for (let y = 0; y < dh; y++) {
        for (let x = 0; x < dw; x++) {
          const ix = Math.min(srcW - 1, sx + Math.floor((x * sw) / dw))
          const iy = Math.min(srcH - 1, sy + Math.floor((y * sh) / dh))
          const s = (iy * srcW + ix) * 4
          const o = ((dy + y) * width + (dx + x)) * 4
          data[o] = srcData[s]
          data[o + 1] = srcData[s + 1]
          data[o + 2] = srcData[s + 2]
          data[o + 3] = srcData[s + 3]
        }
      }
    },
    getImageData(x, y, w, h) {
      const out = new Uint8ClampedArray(w * h * 4)
      for (let row = 0; row < h; row++)
        out.set(
          data.slice(((y + row) * width + x) * 4, ((y + row) * width + x + w) * 4),
          row * w * 4,
        )
      return { data: out, width: w, height: h }
    },
    putImageData(image, x, y) {
      for (let row = 0; row < image.height; row++)
        data.set(
          image.data.slice(row * image.width * 4, (row + 1) * image.width * 4),
          ((y + row) * width + x) * 4,
        )
    },
  }
  return {
    get width() {
      return width
    },
    set width(v) {
      width = v
      resize()
    },
    get height() {
      return height
    },
    set height(v) {
      height = v
      resize()
    },
    get _data() {
      return data
    },
    getContext() {
      return ctx
    },
    toBlob(cb, type) {
      const blob = new Blob([data], { type: type || 'image/png' })
      blob.__px = { w: width, h: height, data: data.slice() }
      cb(blob)
    },
  }
}

function pixels(w, h, paint) {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = paint(x, y)
      const o = (y * w + x) * 4
      data[o] = r
      data[o + 1] = g
      data[o + 2] = b
      data[o + 3] = a ?? 255
    }
  return { data, width: w, height: h }
}

function imageBlob(px) {
  const blob = new Blob([px.data], { type: 'image/png' })
  blob.__px = { w: px.width, h: px.height, data: px.data }
  return blob
}

beforeEach(() => {
  vi.mocked(removeBackground).mockReset()
  URL.revokeObjectURL = () => {}
  const real = document.createElement.bind(document)
  document.createElement = (tag, ...args) =>
    String(tag).toLowerCase() === 'canvas' ? makeCanvas() : real(tag, ...args)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('analyse', () => {
  test('a flat border is smooth and an existing cut-out is left alone', () => {
    const flat = pixels(32, 32, () => [240, 240, 240])
    const smooth = analyse(flat, 32, 32)
    expect(smooth.smooth).toBe(true)
    expect(smooth.alpha).toBeUndefined()

    const cut = pixels(32, 32, () => [240, 240, 240, 0])
    expect(analyse(cut, 32, 32).alpha).toBe(true)

    expect(
      analyse(
        pixels(8, 8, () => [255, 255, 255]),
        8,
        8,
      ).smooth,
    ).toBe(false)
  })

  test('a border that keeps changing colour is not a plain background', () => {
    const busy = pixels(32, 32, (x, y) => [(x * 40) % 255, (y * 70) % 255, 20])
    expect(analyse(busy, 32, 32).smooth).toBe(false)
  })
})

describe('floodRemove', () => {
  test('removes a plain border and keeps the product', async () => {
    const px = pixels(40, 40, (x, y) =>
      x > 12 && x < 28 && y > 10 && y < 30 ? [20, 20, 20] : [250, 250, 250],
    )
    const out = await floodRemove(imageBlob(px))
    expect(out).toBeInstanceOf(Blob)
    expect(out.type).toBe('image/png')
    const alphas = out.__px.data.filter((_, i) => i % 4 === 3)
    expect(alphas.some((a) => a === 0)).toBe(true)
    expect(alphas.some((a) => a > 200)).toBe(true)
  })

  test('removes only edge-connected background and keeps secondary objects', async () => {
    const px = pixels(48, 48, (x, y) => {
      if (x >= 5 && x <= 21 && y >= 8 && y <= 35) return [20, 20, 20]
      if (x >= 25 && x <= 38 && y >= 14 && y <= 29) return [40, 40, 40]
      return [250, 250, 250]
    })

    const out = await floodRemove(imageBlob(px))
    const data = out.__px.data
    const visiblePixels = (r) => {
      let n = 0
      for (let i = 0; i < data.length; i += 4)
        if (data[i] === r && data[i + 1] === r && data[i + 2] === r && data[i + 3] >= 32) n++
      return n
    }

    expect(visiblePixels(20)).toBeGreaterThan(300)
    expect(visiblePixels(40)).toBeGreaterThan(100)
    expect(data.some((value, i) => i % 4 === 3 && value === 0)).toBe(true)
  })

  test('does not strip a photo that is already transparent or has a busy border', async () => {
    const cut = pixels(32, 32, (x, y) => [20, 20, 20, x > 8 && x < 24 && y > 8 && y < 24 ? 255 : 0])
    expect(await floodRemove(imageBlob(cut))).toBeNull()
    const busy = pixels(32, 32, (x, y) => [(x * 50) % 255, (y * 90) % 255, (x * y) % 255])
    expect(await floodRemove(imageBlob(busy))).toBeNull()
    const check = await canFlood(imageBlob(busy))
    expect(check).toEqual({ alpha: false, smooth: false })
  })
})

describe('aiRemove', () => {
  test('uses a model supported by the installed background-removal package', async () => {
    const px = pixels(32, 32, (x, y) =>
      x > 8 && x < 24 && y > 8 && y < 24 ? [20, 20, 20] : [250, 250, 250, 0],
    )
    const blob = imageBlob(px)
    vi.mocked(removeBackground).mockResolvedValue(blob)

    await aiRemove(blob)

    expect(removeBackground).toHaveBeenCalledWith(
      blob,
      expect.objectContaining({ model: 'medium' }),
    )
  })

  test('keeps connected fine alpha details from the AI cut-out', async () => {
    const details = pixels(40, 40, (x, y) => {
      if (x >= 15 && x <= 25 && y >= 14 && y <= 27) return [20, 20, 20, 255]
      if (x === 20 && y >= 9 && y <= 13) return [20, 20, 20, 100]
      return [250, 250, 250, 0]
    })
    const blob = imageBlob(details)
    vi.mocked(removeBackground).mockResolvedValue(blob)

    const out = await aiRemove(blob)
    const alphas = out.__px.data.filter((_, i) => i % 4 === 3)

    expect(alphas).toContain(100)
    expect(alphas).toContain(0)
    expect(alphas).toContain(255)
  })

  test('preserves smaller disconnected product objects and accessories', async () => {
    const composition = pixels(100, 100, (x, y) => {
      if (x >= 10 && x <= 49 && y >= 12 && y <= 71) return [20, 20, 20, 255]
      if (x >= 51 && x <= 63 && y >= 22 && y <= 43) return [40, 40, 40, 255]
      if (x >= 70 && x <= 71 && y >= 20 && y <= 65) return [60, 60, 60, 255]
      if (x >= 75 && x <= 89 && y >= 68 && y <= 73) return [80, 80, 80, 255]
      return [250, 250, 250, 0]
    })
    const blob = imageBlob(composition)
    vi.mocked(removeBackground).mockResolvedValue(blob)

    const out = await aiRemove(blob)
    const data = out.__px.data
    const visiblePixels = (r, g, b) => {
      let n = 0
      for (let i = 0; i < data.length; i += 4)
        if (data[i] === r && data[i + 1] === g && data[i + 2] === b && data[i + 3] >= 32) n++
      return n
    }

    expect(visiblePixels(20, 20, 20)).toBeGreaterThan(1000)
    expect(visiblePixels(40, 40, 40)).toBeGreaterThan(100)
    expect(visiblePixels(60, 60, 60)).toBeGreaterThan(50)
    expect(visiblePixels(80, 80, 80)).toBeGreaterThan(50)
  })
})

describe('removeProductBackground', () => {
  test('uses flood-fill for a uniform background without invoking AI', async () => {
    const px = pixels(40, 40, (x, y) =>
      x > 12 && x < 28 && y > 10 && y < 30 ? [20, 20, 20] : [250, 250, 250],
    )

    const out = await removeProductBackground(imageBlob(px))

    expect(out).toBeInstanceOf(Blob)
    expect(out.__px.data.some((value, i) => i % 4 === 3 && value === 0)).toBe(true)
    expect(removeBackground).not.toHaveBeenCalled()
  })

  test('does not invoke AI when flood-fill cannot handle a complex border', async () => {
    const busy = imageBlob(
      pixels(32, 32, (x, y) => [(x * 50) % 255, (y * 90) % 255, (x * y) % 255]),
    )

    const out = await removeProductBackground(busy)

    expect(out).toBeNull()
    expect(removeBackground).not.toHaveBeenCalled()
  })

  test('a separate AI request works after flood-fill returns null', async () => {
    const busy = imageBlob(
      pixels(32, 32, (x, y) => [(x * 50) % 255, (y * 90) % 255, (x * y) % 255]),
    )
    const result = imageBlob(
      pixels(32, 32, (x, y) =>
        x > 8 && x < 24 && y > 8 && y < 24 ? [20, 20, 20] : [250, 250, 250, 0],
      ),
    )
    vi.mocked(removeBackground).mockResolvedValue(result)

    expect(await removeProductBackground(busy)).toBeNull()
    const out = await removeProductBackground(busy, { ai: true })

    expect(out).toBeInstanceOf(Blob)
    expect(removeBackground).toHaveBeenCalledWith(
      busy,
      expect.objectContaining({ model: 'medium' }),
    )
  })

  test('explicit AI runs directly without attempting flood-fill', async () => {
    const invalidForCanvas = new Blob(['input'], { type: 'image/jpeg' })
    const result = imageBlob(
      pixels(32, 32, (x, y) =>
        x > 8 && x < 24 && y > 8 && y < 24 ? [20, 20, 20] : [250, 250, 250, 0],
      ),
    )
    vi.mocked(removeBackground).mockResolvedValue(result)

    await removeProductBackground(invalidForCanvas, { ai: true })

    expect(removeBackground).toHaveBeenCalledWith(
      invalidForCanvas,
      expect.objectContaining({ model: 'medium' }),
    )
  })

  test('does not fall back when flood-fill throws, and surfaces AI errors to the caller', async () => {
    const invalidForCanvas = new Blob(['input'], { type: 'image/jpeg' })

    await expect(removeProductBackground(invalidForCanvas)).rejects.toThrow(
      'test image has no pixels',
    )
    expect(removeBackground).not.toHaveBeenCalled()

    vi.mocked(removeBackground).mockRejectedValueOnce(new Error('AI model failed'))
    await expect(removeProductBackground(invalidForCanvas, { ai: true })).rejects.toThrow(
      'AI model failed',
    )
  })
})
