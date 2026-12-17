import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { parts, addDays, isoAt, okAt, dayOk, pad, cap, WD, WD_SHORT, MONTHS, QUICK_TIMES } from './scheduleCalendar.js'

describe('scheduleCalendar', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-06-10T10:00:00Z'))
  }) // 12:00 in Budapest
  afterEach(() => {
    vi.useRealTimers()
  })

  it('lists have the right sizes', () => {
    expect(WD).toHaveLength(7)
    expect(WD_SHORT).toHaveLength(7)
    expect(MONTHS).toHaveLength(12)
    expect(QUICK_TIMES.every((t) => /^\d{2}:\d{2}$/.test(t))).toBe(true)
  })

  it('pad and cap', () => {
    expect(pad(5)).toBe('05')
    expect(pad(12)).toBe('12')
    expect(cap('janar')).toBe('Janar')
  })

  it('parts: month is 0 based, wd is weekday (0 = Sunday)', () => {
    expect(parts('2026-03-29')).toEqual({ y: 2026, m: 2, d: 29, wd: 0 })
    expect(parts('2026-06-10')).toEqual({ y: 2026, m: 5, d: 10, wd: 3 })
  })

  describe('addDays', () => {
    it('crosses month and year ends', () => {
      expect(addDays('2026-01-31', 1)).toBe('2026-02-01')
      expect(addDays('2026-04-30', 1)).toBe('2026-05-01')
      expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    })
    it('handles leap years and negative steps', () => {
      expect(addDays('2024-02-28', 1)).toBe('2024-02-29')
      expect(addDays('2026-02-28', 1)).toBe('2026-03-01')
      expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
      expect(addDays('2026-01-01', -1)).toBe('2025-12-31')
    })
    it('is not affected by the DST days', () => {
      expect(addDays('2026-03-28', 1)).toBe('2026-03-29')
      expect(addDays('2026-03-29', 1)).toBe('2026-03-30')
      expect(addDays('2026-10-24', 2)).toBe('2026-10-26')
    })
    it('0 and large steps', () => {
      expect(addDays('2026-06-10', 0)).toBe('2026-06-10')
      expect(addDays('2026-06-10', 365)).toBe('2027-06-10')
    })
  })

  it('isoAt converts a shop local time to UTC ISO', () => {
    expect(isoAt('2026-01-15', 9, 5)).toBe('2026-01-15T08:05:00.000Z')
    expect(isoAt('2026-07-15', 9, 5)).toBe('2026-07-15T07:05:00.000Z')
  })

  describe('okAt / dayOk', () => {
    it('rejects the past', () => {
      expect(okAt('2026-06-09', 23, 0)).toBe(false)
      expect(okAt('2026-06-10', 9, 0)).toBe(false)
      expect(dayOk('2026-06-09')).toBe(false)
      expect(dayOk('2025-01-01')).toBe(false)
    })
    it('requires MIN_AHEAD_MIN minutes of lead time (now is 12:00 local)', () => {
      expect(okAt('2026-06-10', 12, 5)).toBe(false)
      expect(okAt('2026-06-10', 12, 9)).toBe(false)
      expect(okAt('2026-06-10', 12, 10)).toBe(true)
      expect(okAt('2026-06-10', 18, 0)).toBe(true)
    })
    it('accepts the future', () => {
      expect(dayOk('2026-06-10')).toBe(true)
      expect(dayOk('2026-06-11')).toBe(true)
      expect(dayOk('2027-01-01')).toBe(true)
    })
    it('today is no longer ok after 23:45 local (23:55 slot is < 10 min ahead)', () => {
      vi.setSystemTime(new Date('2026-06-10T21:50:00Z')) // 23:50 local
      expect(dayOk('2026-06-10')).toBe(false)
      expect(dayOk('2026-06-11')).toBe(true)
    })
    it('works across the March DST change', () => {
      vi.setSystemTime(new Date('2026-03-28T22:00:00Z')) // 23:00 local
      expect(okAt('2026-03-29', 3, 0)).toBe(true)
      expect(okAt('2026-03-28', 23, 5)).toBe(false)
    })
  })
})
