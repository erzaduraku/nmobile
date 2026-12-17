import { describe, it, expect } from 'vitest'
import { makeCaption, countTags, CAPTION_STYLES, HASHTAG_SETS, DEFAULT_CAPTION_OPTS, IG_MAX_CHARS, IG_MAX_TAGS } from './caption.js'

const phone = {
  model: 'iPhone 16 Pro',
  price: '899',
  oldPrice: '1000',
  offer: '10%',
  condition: 'I ri në pako',
  specF: { ram: '8', storage: '256', camera: '48', battery: '4000', screen: '6.3', extra: '5G' },
  colors: [{ name: 'Titan' }, { name: 'Zi', delta: '+20€' }],
  contact: { phone: '044 111 222', whatsapp: '044 111 222', address: 'Prizren' },
}

describe('countTags', () => {
  it('counts hashtags at the start or after whitespace', () => {
    expect(countTags('#a #b text')).toBe(2)
    expect(countTags('line\n#c')).toBe(1)
    expect(countTags('mail#x not a tag')).toBe(0)
  })
  it('supports unicode letters', () => {
    expect(countTags('#shqipëri #çmim')).toBe(2)
  })
  it('handles empty', () => {
    expect(countTags('')).toBe(0)
    expect(countTags(null)).toBe(0)
  })
})

describe('constants', () => {
  it('Instagram limits and defaults', () => {
    expect(IG_MAX_CHARS).toBe(2200)
    expect(IG_MAX_TAGS).toBe(30)
    expect(DEFAULT_CAPTION_OPTS).toEqual({ style: 'detailed', price: true, contact: true, tags: 'basic' })
    expect(HASHTAG_SETS.map(([id]) => id)).toEqual(['none', 'basic', 'extended'])
  })
})

describe('makeCaption', () => {
  it('works without any fields', () => {
    const out = makeCaption()
    expect(out).toContain('Telefoni')
    expect(out.length).toBeGreaterThan(0)
  })

  it('contains model, price and offer by default style', () => {
    const out = makeCaption({ model: 'iPhone 16 Pro', price: '899', offer: '10%' })
    expect(out).toContain('iPhone 16 Pro')
    expect(out).toContain('899€')
    expect(out).toContain('10%')
  })

  it('series is prepended to the model', () => {
    expect(makeCaption({ series: 'Galaxy', model: 'S24' })).toContain('Galaxy S24')
  })

  it('price option off hides the price and asks for a DM', () => {
    const out = makeCaption({ model: 'iPhone 16', price: '899' }, 'standard', 0, { price: false, tags: 'none', contact: false })
    expect(out).not.toContain('899')
    expect(out).toMatch(/DM|mesazh/)
  })

  it('missing price also asks for a DM', () => {
    const out = makeCaption({ model: 'iPhone 16' }, 'standard', 0, { tags: 'none', contact: false })
    expect(out).not.toContain('€')
    expect(out).toMatch(/DM|mesazh/)
  })

  it('old price greater than price shows the previous price and the saving (offer style)', () => {
    const out = makeCaption(phone, 'standard', 0, { style: 'offer', tags: 'none', contact: false })
    expect(out).toContain('Më parë: 1000€')
    expect(out).toContain('Tani: 899€')
    expect(out).toContain('Kurseni 101€.')
    expect(out).toContain('Zbritje: 10%')
  })

  it('old price lower than price is ignored', () => {
    const out = makeCaption({ model: 'X', price: '500', oldPrice: '400' }, 'standard', 0, { style: 'offer', tags: 'none', contact: false })
    expect(out).not.toContain('Më parë')
    expect(out).toContain('Çmimi i ofertës: 500€')
  })

  it('price formatting: thousands separator and decimals', () => {
    expect(makeCaption({ model: 'X', price: '1.299' }, 'standard', 0, { tags: 'none', contact: false })).toContain('1299€')
    expect(makeCaption({ model: 'X', price: '818,99' }, 'standard', 0, { tags: 'none', contact: false })).toContain('818,99€')
  })

  it('storage is added to the name unless the model already has it', () => {
    expect(makeCaption({ model: 'iPhone 16', specF: { storage: '256' } }, 'standard', 0, { style: 'short', tags: 'none', contact: false })).toContain('iPhone 16 256GB')
    expect(makeCaption({ model: 'iPhone 16 256GB', specF: { storage: '256' } }, 'standard', 0, { style: 'short', tags: 'none', contact: false })).not.toContain('256GB 256GB')
  })

  it('falls back to f.capacity when there is no storage field', () => {
    expect(makeCaption({ model: 'Pixel 9', capacity: '128GB' }, 'standard', 0, { style: 'short', tags: 'none', contact: false })).toContain('Pixel 9 128GB')
  })

  it('detailed style lists specs, condition and colours', () => {
    const out = makeCaption(phone, 'standard', 0, { style: 'detailed', tags: 'none', contact: false })
    expect(out).toContain('– RAM: 8GB')
    expect(out).toContain('– Kamera: 48MP')
    expect(out).toContain('– 5G')
    expect(out).toContain('Gjendja: I ri në pako')
    expect(out).toContain('Ngjyrat: Titan, Zi (+20€)')
  })

  it('bullets style uses bullet points', () => {
    const out = makeCaption(phone, 'standard', 0, { style: 'bullets', tags: 'none', contact: false })
    expect(out.split('\n').filter((l) => l.startsWith('• ')).length).toBeGreaterThan(4)
  })

  it('unknown style falls back to detailed', () => {
    expect(makeCaption(phone, 'standard', 0, { style: 'nope', tags: 'none' })).toBe(makeCaption(phone, 'standard', 0, { style: 'detailed', tags: 'none' }))
  })

  it('unknown theme falls back to standard', () => {
    expect(() => makeCaption(phone, 'no-such-theme')).not.toThrow()
  })

  it('variant changes phrasing and negative variants work', () => {
    const o = { style: 'short', tags: 'none', contact: false }
    const a = makeCaption({ model: 'X', price: '1' }, 'standard', 0, o)
    const b = makeCaption({ model: 'X', price: '1' }, 'standard', 1, o)
    expect(a).not.toBe(b)
    expect(makeCaption({ model: 'X', price: '1' }, 'standard', -1, o).length).toBeGreaterThan(0)
    expect(makeCaption({ model: 'X', price: '1' }, 'standard', 12, o)).toBe(a) // phrase banks have 4, 3 and 3 variants: wraps every 12
  })

  describe('contact', () => {
    it('is included by default', () => {
      const out = makeCaption(phone, 'standard', 0, { tags: 'none' })
      expect(out).toContain('N Mobile')
      expect(out).toContain('Tel / WhatsApp: 044 111 222')
      expect(out).toContain('Adresa: Prizren')
    })
    it('separate whatsapp and phone', () => {
      const out = makeCaption({ ...phone, contact: { phone: '1', whatsapp: '2' } }, 'standard', 0, { tags: 'none' })
      expect(out).toContain('WhatsApp: 2')
      expect(out).toContain('Tel: 1')
    })
    it('is left out when disabled or empty', () => {
      expect(makeCaption(phone, 'standard', 0, { tags: 'none', contact: false })).not.toContain('Adresa')
      expect(makeCaption({ model: 'X' }, 'standard', 0, { tags: 'none' })).not.toContain('Adresa')
    })
  })

  describe('hashtags', () => {
    it('none -> no tags', () => {
      expect(countTags(makeCaption(phone, 'standard', 0, { tags: 'none' }))).toBe(0)
    })
    it('basic -> brand and shop tags', () => {
      const out = makeCaption(phone, 'standard', 0, { tags: 'basic' })
      expect(out).toContain('#nmobile')
      expect(out).toContain('#iphone')
      expect(out).toContain('#iphone16pro')
      expect(countTags(out)).toBeGreaterThan(3)
    })
    it('extended -> more tags than basic, at most IG_MAX_TAGS, no duplicates', () => {
      const basic = countTags(makeCaption(phone, 'standard', 0, { tags: 'basic' }))
      const out = makeCaption(phone, 'standard', 0, { tags: 'extended' })
      const n = countTags(out)
      expect(n).toBeGreaterThan(basic)
      expect(n).toBeLessThanOrEqual(IG_MAX_TAGS)
      const tags = out.match(/#[\p{L}\p{N}_]+/gu)
      expect(new Set(tags).size).toBe(tags.length)
      expect(out).toContain('#256gb')
    })
    it('brand is detected from the model', () => {
      expect(makeCaption({ model: 'Samsung Galaxy S24' }, 'standard', 0, { tags: 'basic' })).toContain('#samsung')
      expect(makeCaption({ model: 'Redmi Note 13' }, 'standard', 0, { tags: 'basic' })).toContain('#xiaomi')
    })
    it('offers add offer tags', () => {
      expect(makeCaption({ model: 'Pixel 9', offer: '10' }, 'standard', 0, { tags: 'basic' })).toContain('#oferta')
      expect(makeCaption({ model: 'Pixel 9' }, 'standard', 0, { style: 'offer', tags: 'basic' })).toContain('#zbritje')
    })
  })

  describe('Instagram limits', () => {
    const huge = { ...phone, info: 'x'.repeat(2500) }
    it('drops hashtags first, then truncates with an ellipsis', () => {
      for (const style of CAPTION_STYLES.map((s) => s.id)) {
        const out = makeCaption(huge, 'standard', 0, { style, tags: 'extended' })
        expect(out.length).toBeLessThanOrEqual(IG_MAX_CHARS)
        expect(countTags(out)).toBeLessThanOrEqual(IG_MAX_TAGS)
      }
      const out = makeCaption(huge, 'standard', 0, { style: 'detailed', tags: 'extended' })
      expect(out.endsWith('…')).toBe(true)
    })
    it('moderately long text keeps as many hashtags as fit', () => {
      const f = { ...phone, info: 'y'.repeat(2100) }
      const out = makeCaption(f, 'standard', 0, { style: 'detailed', tags: 'extended', contact: false })
      expect(out.length).toBeLessThanOrEqual(IG_MAX_CHARS)
      expect(countTags(out)).toBeLessThan(IG_MAX_TAGS)
    })
    it('normal captions stay well below the limit', () => {
      for (const s of CAPTION_STYLES) {
        for (let v = 0; v < 4; v++) expect(makeCaption(phone, 'standard', v, { style: s.id, tags: 'extended' }).length).toBeLessThan(IG_MAX_CHARS)
      }
    })
  })

  describe('every style produces text', () => {
    it.each(CAPTION_STYLES.map((s) => [s.id]))('%s with full data', (style) => {
      const out = makeCaption(phone, 'standard', 0, { style })
      expect(out.trim().length).toBeGreaterThan(20)
      expect(out).toContain('iPhone 16 Pro')
      expect(out).not.toMatch(/\n{3,}/)
      expect(out).not.toMatch(/undefined|NaN|\[object/)
    })
    it.each(CAPTION_STYLES.map((s) => [s.id]))('%s with no data', (style) => {
      const out = makeCaption({}, 'standard', 0, { style })
      expect(out.trim().length).toBeGreaterThan(10)
      expect(out).not.toMatch(/undefined|NaN|\[object/)
    })
    it.each(CAPTION_STYLES.map((s) => [s.id]))('%s snapshot', (style) => {
      expect(makeCaption(phone, 'standard', 0, { style, tags: 'basic' })).toMatchSnapshot()
    })
  })
})
