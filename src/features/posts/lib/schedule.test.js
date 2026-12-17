import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { TZ, MIN_AHEAD_MIN, toLocalInput, fromLocalInput, earliest, fmtWhen } from './schedule.js'

const utc = (s) => Date.parse(s)

describe('schedule (Europe/Budapest)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-06-10T10:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('constants', () => {
    expect(TZ).toBe('Europe/Budapest')
    expect(MIN_AHEAD_MIN).toBe(10)
  })

  it('toLocalInput: winter is UTC+1, summer is UTC+2', () => {
    expect(toLocalInput(utc('2026-01-15T10:00:00Z'))).toBe('2026-01-15T11:00')
    expect(toLocalInput(utc('2026-07-15T10:00:00Z'))).toBe('2026-07-15T12:00')
  })
  it('toLocalInput crosses midnight', () => {
    expect(toLocalInput(utc('2026-01-15T23:30:00Z'))).toBe('2026-01-16T00:30')
  })
  it('fromLocalInput: winter and summer', () => {
    expect(fromLocalInput('2026-01-15T11:00')).toBe('2026-01-15T10:00:00.000Z')
    expect(fromLocalInput('2026-07-15T12:00')).toBe('2026-07-15T10:00:00.000Z')
  })
  it('roundtrips ordinary times', () => {
    for (const v of ['2026-02-03T09:00', '2026-06-30T23:55', '2026-12-31T00:00', '2027-01-01T12:34']) {
      expect(toLocalInput(Date.parse(fromLocalInput(v)))).toBe(v)
    }
  })

  describe('DST change in March (last Sunday: 2026-03-29, 02:00 -> 03:00)', () => {
    it('offset flips at 01:00 UTC', () => {
      expect(toLocalInput(utc('2026-03-29T00:59:00Z'))).toBe('2026-03-29T01:59')
      expect(toLocalInput(utc('2026-03-29T01:00:00Z'))).toBe('2026-03-29T03:00')
    })
    it('fromLocalInput before and after the change', () => {
      expect(fromLocalInput('2026-03-29T01:30')).toBe('2026-03-29T00:30:00.000Z')
      expect(fromLocalInput('2026-03-29T03:30')).toBe('2026-03-29T01:30:00.000Z')
    })
    it('every existing local hour roundtrips', () => {
      for (let h = 0; h < 24; h++) {
        if (h === 2) continue // does not exist on this day
        const v = `2026-03-29T${String(h).padStart(2, '0')}:15`
        expect(toLocalInput(Date.parse(fromLocalInput(v)))).toBe(v)
      }
    })
    it('a time in the skipped hour lands in the hour after the gap', () => {
      expect(toLocalInput(Date.parse(fromLocalInput('2026-03-29T02:30')))).toBe('2026-03-29T03:30')
    })
    it('the day before and after keep their normal offsets', () => {
      expect(fromLocalInput('2026-03-28T12:00')).toBe('2026-03-28T11:00:00.000Z')
      expect(fromLocalInput('2026-03-30T12:00')).toBe('2026-03-30T10:00:00.000Z')
    })
  })

  describe('DST change in October (last Sunday: 2026-10-25, 03:00 -> 02:00)', () => {
    it('offset flips at 01:00 UTC', () => {
      expect(toLocalInput(utc('2026-10-25T00:59:00Z'))).toBe('2026-10-25T02:59')
      expect(toLocalInput(utc('2026-10-25T01:00:00Z'))).toBe('2026-10-25T02:00')
    })
    it('fromLocalInput before and after the change', () => {
      expect(fromLocalInput('2026-10-25T01:30')).toBe('2026-10-24T23:30:00.000Z')
      expect(fromLocalInput('2026-10-25T03:30')).toBe('2026-10-25T02:30:00.000Z')
    })
    it('every unambiguous local hour roundtrips', () => {
      for (let h = 0; h < 24; h++) {
        if (h === 2) continue // happens twice on this day
        const v = `2026-10-25T${String(h).padStart(2, '0')}:15`
        expect(toLocalInput(Date.parse(fromLocalInput(v)))).toBe(v)
      }
    })
    it('the repeated hour resolves to one of the two instants', () => {
      const iso = fromLocalInput('2026-10-25T02:30')
      expect(['2026-10-25T00:30:00.000Z', '2026-10-25T01:30:00.000Z']).toContain(iso)
      expect(toLocalInput(Date.parse(iso))).toBe('2026-10-25T02:30')
    })
  })

  it('earliest() is now + MIN_AHEAD_MIN minutes', () => {
    expect(earliest()).toBe(Date.parse('2026-06-10T10:10:00Z'))
    vi.setSystemTime(new Date('2026-06-10T10:30:00Z'))
    expect(earliest()).toBe(Date.parse('2026-06-10T10:40:00Z'))
  })

  it('fmtWhen returns a non empty string in the shop time zone', () => {
    const s = fmtWhen('2026-07-15T10:00:00Z')
    expect(typeof s).toBe('string')
    expect(s).toContain('12:00')
  })
})
