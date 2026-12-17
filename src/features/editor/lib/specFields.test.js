import { describe, it, expect } from 'vitest'
import { SPEC_FIELDS, EMPTY_SPECS, normField, composeSpec, parseSpec, captionSpecs } from './specFields.js'

describe('EMPTY_SPECS / SPEC_FIELDS', () => {
  it('has an empty string for every field plus extra', () => {
    expect(Object.keys(EMPTY_SPECS)).toEqual(['ram', 'storage', 'camera', 'battery', 'screen', 'extra'])
    expect(Object.values(EMPTY_SPECS).every((v) => v === '')).toBe(true)
    expect(SPEC_FIELDS.map((f) => f.id)).toEqual(['ram', 'storage', 'camera', 'battery', 'screen'])
  })
})

describe('normField', () => {
  it('returns empty for blank input', () => {
    expect(normField('ram', '')).toBe('')
    expect(normField('ram', '  ')).toBe('')
    expect(normField('ram', null)).toBe('')
  })
  it('ram adds GB to numbers and fixes casing', () => {
    expect(normField('ram', '8')).toBe('8GB')
    expect(normField('ram', '8gb')).toBe('8GB')
    expect(normField('ram', '12GB')).toBe('12GB')
  })
  it('storage uses TB for small numbers and GB otherwise', () => {
    expect(normField('storage', '256')).toBe('256GB')
    expect(normField('storage', '1')).toBe('1TB')
    expect(normField('storage', '4')).toBe('4TB')
    expect(normField('storage', '5')).toBe('5GB')
    expect(normField('storage', '512gb')).toBe('512GB')
    expect(normField('storage', '1tb')).toBe('1TB')
  })
  it('camera adds MP', () => {
    expect(normField('camera', '48')).toBe('48MP')
    expect(normField('camera', '108mp')).toBe('108MP')
  })
  it('battery adds mAh', () => {
    expect(normField('battery', '5000')).toBe('5000mAh')
    expect(normField('battery', '5000MAH')).toBe('5000mAh')
  })
  it('screen adds inch mark and normalizes comma and words', () => {
    expect(normField('screen', '6.9')).toBe('6.9"')
    expect(normField('screen', '6,9')).toBe('6.9"')
    expect(normField('screen', '6.7 inch')).toBe('6.7"')
    expect(normField('screen', '6.1”')).toBe('6.1"')
    expect(normField('screen', '6.9"')).toBe('6.9"')
  })
  it('unknown field id returns the trimmed value', () => {
    expect(normField('foo', ' bar ')).toBe('bar')
  })
  it('ram strips the RAM word before adding the unit', () => {
    expect(normField('ram', '12 RAM')).toBe('12GB')
    expect(normField('ram', '12gb ram')).toBe('12GB')
    expect(normField('ram', '8 ram')).toBe('8GB')
  })
})

describe('composeSpec', () => {
  it('joins fields in fixed order', () => {
    expect(composeSpec({ ram: '12', storage: '256', camera: '50', battery: '5000', screen: '6.9', extra: '5G' }))
      .toBe('12GB RAM | 256GB | 50MP | 5000mAh | 6.9" | 5G')
  })
  it('skips empty fields', () => {
    expect(composeSpec({ ram: '8', screen: '6.1' })).toBe('8GB RAM | 6.1"')
    expect(composeSpec({})).toBe('')
    expect(composeSpec(EMPTY_SPECS)).toBe('')
  })
  it('trims extra', () => {
    expect(composeSpec({ extra: '  Dual SIM ' })).toBe('Dual SIM')
  })
})

describe('parseSpec', () => {
  it('parses a composed text into fields', () => {
    expect(parseSpec('12GB RAM | 256GB | 48MP | 5000mAh | 6.9"')).toEqual({ ram: '12GB', storage: '256GB', camera: '48MP', battery: '5000mAh', screen: '6.9"', extra: '' })
  })
  it('roundtrips with composeSpec', () => {
    const t = '12GB RAM | 256GB | 48MP | 5000mAh | 6.9" | Dual SIM'
    expect(composeSpec(parseSpec(t))).toBe(t)
  })
  it('accepts old free text with other separators', () => {
    const f = parseSpec('8GB RAM, 128GB; 50MP • 4500mAh')
    expect(f).toMatchObject({ ram: '8GB', storage: '128GB', camera: '50MP', battery: '4500mAh' })
  })
  it('does not split a comma between digits', () => {
    expect(parseSpec('6,9" | 8GB RAM').screen).toBe('6,9"')
    expect(parseSpec('8GB RAM, 256GB')).toMatchObject({ ram: '8GB', storage: '256GB' })
    expect(parseSpec('8GB RAM,256GB')).toMatchObject({ ram: '8GB', storage: '256GB' })
  })
  it('detects RAM only as a word next to a number', () => {
    expect(parseSpec('12GB RAM').ram).toBe('12GB')
    expect(parseSpec('12 ram').ram).toBe('12')
    expect(parseSpec('Ramadan edition')).toMatchObject({ ram: '', extra: 'Ramadan edition' })
  })
  it('keeps unknown parts in extra', () => {
    const f = parseSpec('Dual SIM | 8GB RAM | NFC')
    expect(f.ram).toBe('8GB')
    expect(f.extra).toBe('Dual SIM | NFC')
  })
  it('a second value for the same field goes to extra', () => {
    const f = parseSpec('8GB RAM | 12GB RAM')
    expect(f.ram).toBe('8GB')
    expect(f.extra).toBe('12GB RAM')
  })
  it('handles empty and does not mutate EMPTY_SPECS', () => {
    expect(parseSpec('')).toEqual(EMPTY_SPECS)
    expect(parseSpec(null)).toEqual(EMPTY_SPECS)
    parseSpec('8GB RAM')
    expect(EMPTY_SPECS.ram).toBe('')
  })
  it('screen with inch word', () => {
    expect(composeSpec(parseSpec('6.1 inch'))).toBe('6.1"')
  })
  it('removes a leading label before the value', () => {
    expect(parseSpec('Kamera 48MP').camera).toBe('48MP')
    expect(parseSpec('Camera: 50MP').camera).toBe('50MP')
    expect(parseSpec('Bateria 5000mAh').battery).toBe('5000mAh')
    expect(parseSpec('Battery 4500 mAh').battery).toBe('4500mAh')
    expect(parseSpec('RAM 12GB').ram).toBe('12GB')
    expect(parseSpec('Memoria 256GB').storage).toBe('256GB')
    expect(parseSpec('Storage: 512GB').storage).toBe('512GB')
  })
  it('recognises labelled screen sizes', () => {
    expect(parseSpec('Ekrani 6.7"').screen).toBe('6.7"')
    expect(parseSpec('Screen 6.1 inch').screen).toBe('6.1inch')
    expect(parseSpec('Display: 6.9"').screen).toBe('6.9"')
    expect(composeSpec(parseSpec('Ekrani 6.7"'))).toBe('6.7"')
  })
  it('labelled text roundtrips to the composed form', () => {
    expect(composeSpec(parseSpec('Kamera 48 | Bateria 5000 | Ekrani 6.7 | Memoria 256 | RAM 8'))).toBe('8GB RAM | 256GB | 48MP | 5000mAh | 6.7"')
  })
  it('a label without a value is not a label', () => {
    expect(parseSpec('Memoria').extra).toBe('Memoria')
  })
})

describe('captionSpecs', () => {
  it('builds labelled lines and appends extra', () => {
    expect(captionSpecs({ ram: '8', storage: '128', extra: '5G' })).toEqual(['RAM: 8GB', 'Memoria: 128GB', '5G'])
  })
  it('is empty without data', () => {
    expect(captionSpecs({})).toEqual([])
  })
})
