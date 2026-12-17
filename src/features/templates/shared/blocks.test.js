import { describe, it, expect } from 'vitest'
import { smartCase, normOffer, priceNum, fmtPrice, specParts, splitSpec, normSpec, specText, hasP, modelText, ink, shade, specKind, badgeFor, ASK } from './blocks.js'

describe('smartCase', () => {
  it('capitalizes known brand words', () => {
    expect(smartCase('iphone 16 pro')).toBe('iPhone 16 Pro')
    expect(smartCase('samsung galaxy s24 ultra')).toBe('Samsung Galaxy S24 Ultra')
    expect(smartCase('poco x6 pro')).toBe('POCO X6 Pro')
    expect(smartCase('oneplus 12')).toBe('OnePlus 12')
  })
  it('formats units', () => {
    expect(smartCase('iphone 18 pro 256gb')).toBe('iPhone 18 Pro 256GB')
    expect(smartCase('1tb')).toBe('1TB')
    expect(smartCase('5000mah')).toBe('5000mAh')
    expect(smartCase('120hz')).toBe('120Hz')
    expect(smartCase('5g')).toBe('5G')
  })
  it('uppercases letter+digit codes and capitalizes plain words', () => {
    expect(smartCase('redmi note 13')).toBe('Redmi Note 13')
    expect(smartCase('a54')).toBe('A54')
    expect(smartCase('16')).toBe('16')
    expect(smartCase('negro')).toBe('Negro')
  })
  it('keeps words that already have mixed case', () => {
    expect(smartCase('iPhone')).toBe('iPhone')
    expect(smartCase('Pro')).toBe('Pro')
    expect(smartCase('AirPods Max')).toBe('AirPods Max')
    expect(smartCase('IPHONE')).toBe('IPHONE')
  })
  it('trims and collapses spaces, handles empty', () => {
    expect(smartCase('  iphone   15  ')).toBe('iPhone 15')
    expect(smartCase('')).toBe('')
    expect(smartCase(null)).toBe('')
    expect(smartCase(undefined)).toBe('')
  })
})

describe('normOffer', () => {
  it('adds minus and percent to bare numbers', () => {
    expect(normOffer('20')).toBe('-20%')
    expect(normOffer('20%')).toBe('-20%')
    expect(normOffer('20 %')).toBe('-20%')
    expect(normOffer(' 15 ')).toBe('-15%')
  })
  it('keeps decimals (comma and dot)', () => {
    expect(normOffer('20,5')).toBe('-20,5%')
    expect(normOffer('12.5%')).toBe('-12.5%')
  })
  it('keeps already formatted and text offers', () => {
    expect(normOffer('-20%')).toBe('-20%')
    expect(normOffer('Black Friday')).toBe('Black Friday')
    expect(normOffer('  Falas dhuratë ')).toBe('Falas dhuratë')
  })
  it('handles empty', () => {
    expect(normOffer('')).toBe('')
    expect(normOffer(null)).toBe('')
  })
})

describe('priceNum', () => {
  it('parses plain and decimal numbers', () => {
    expect(priceNum('899')).toBe(899)
    expect(priceNum('899.5')).toBe(899.5)
    expect(priceNum('818,99')).toBe(818.99)
  })
  it('treats 3 digits after a separator as thousands', () => {
    expect(priceNum('1.299')).toBe(1299)
    expect(priceNum('1,299')).toBe(1299)
    expect(priceNum('1.299,50')).toBe(1299.5)
  })
  it('ignores euro sign, eur and spaces', () => {
    expect(priceNum('899€')).toBe(899)
    expect(priceNum('899 EUR')).toBe(899)
    expect(priceNum(' 1 299 ')).toBe(1299)
  })
  it('returns null for non numbers', () => {
    expect(priceNum('')).toBeNull()
    expect(priceNum(null)).toBeNull()
    expect(priceNum('Pyet')).toBeNull()
    expect(priceNum('-5')).toBeNull()
  })
})

describe('fmtPrice', () => {
  it('formats integers and decimals with euro', () => {
    expect(fmtPrice('899')).toBe('899€')
    expect(fmtPrice('899.5')).toBe('899,50€')
    expect(fmtPrice('818.99')).toBe('818,99€')
    expect(fmtPrice('1.299')).toBe('1299€')
    expect(fmtPrice('899€')).toBe('899€')
  })
  it('keeps text and empty as they are', () => {
    expect(fmtPrice('')).toBe('')
    expect(fmtPrice(undefined)).toBe('')
    expect(fmtPrice('  Me marrëveshje ')).toBe('Me marrëveshje')
  })
})

describe('specParts / specText', () => {
  it('splits on | , ; and bullet', () => {
    expect(specParts('12GB RAM | 256GB, 48MP; 5000mAh • 6.9"')).toEqual(['12GB RAM', '256GB', '48MP', '5000mAh', '6.9"'])
  })
  it('does not split a comma between digits', () => {
    expect(specParts('6,9", 8GB')).toEqual(['6,9"', '8GB'])
    expect(specParts('8GB, 256GB')).toEqual(['8GB', '256GB'])
    expect(specParts('8GB,256GB')).toEqual(['8GB', '256GB'])
  })
  it('drops empty parts', () => {
    expect(specParts(' | a ,, b ; ')).toEqual(['a', 'b'])
    expect(specParts('')).toEqual([])
    expect(specParts(null)).toEqual([])
  })
  it('specText joins with a spaced pipe', () => {
    expect(specText('8GB, 128GB;50MP')).toBe('8GB  |  128GB  |  50MP')
    expect(specText('')).toBe('')
  })
})

describe('splitSpec / normSpec (used by renderTo)', () => {
  it('keeps a comma between digits', () => {
    expect(splitSpec('6,9", 8GB,256GB')).toEqual(['6,9"', '8GB', '256GB'])
  })
  it('normSpec keeps "6,9 inch" whole and smart-cases the parts', () => {
    expect(normSpec('6,9", 8gb ram;256gb')).toBe('6,9" | 8GB Ram | 256GB')
    expect(normSpec('')).toBe('')
  })
})

describe('hasP / modelText', () => {
  it('hasP is true only for a non blank price', () => {
    expect(hasP({ price: '899' })).toBe(true)
    expect(hasP({ price: '  ' })).toBe(false)
    expect(hasP({})).toBe(false)
  })
  it('modelText trims and falls back', () => {
    expect(modelText({ model: ' iPhone 16 ' })).toBe('iPhone 16')
    expect(modelText({ model: '' })).toBe('Modeli i telefonit')
    expect(modelText({})).toBe('Modeli i telefonit')
  })
})

describe('small helpers', () => {
  it('ink picks dark text on light colors and white otherwise', () => {
    expect(ink('#ffffff')).toBe('#111')
    expect(ink('#000000')).toBe('#fff')
    expect(ink('red')).toBe('#fff')
    expect(ink()).toBe('#fff')
  })
  it('shade lightens and darkens', () => {
    expect(shade('#808080', -0.5)).toBe('rgb(64,64,64)')
    expect(shade('#000000', 1)).toBe('rgb(255,255,255)')
  })
  it('specKind maps keywords to icons', () => {
    expect(specKind('12GB RAM')).toBe('cpu')
    expect(specKind('48MP')).toBe('cam')
    expect(specKind('5000mAh')).toBe('bat')
    expect(specKind('256GB')).toBe('disk')
    expect(specKind('6.9"')).toBe('scr')
    expect(specKind('Dual SIM')).toBe('ok')
  })
  it('badgeFor on the standard theme depends on the offer', () => {
    const t = { id: 'standard', badge: 'OFERTË' }
    expect(badgeFor(t, { offer: '20' })).toBe('OFERTË')
    expect(badgeFor(t, {})).toBe('E re në N Mobile')
    expect(badgeFor({ id: 'x', badge: 'B' }, {})).toBe('B')
  })
  it('ASK constant', () => {
    expect(ASK).toBe('Pyet për çmimin')
  })
})
