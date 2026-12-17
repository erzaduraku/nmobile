import { describe, it, expect } from 'vitest'
import { MAX_DRAFTS, MAX_POSTED, postedAt, latestPosted } from './limits.js'

describe('limits', () => {
  it('has the agreed values', () => {
    expect(MAX_DRAFTS).toBe(5)
    expect(MAX_POSTED).toBe(20)
  })
})

describe('postedAt', () => {
  it('prefers ig_stats.timestamp, then ig.timestamp, updated_at, created_at', () => {
    expect(postedAt({ ig_stats: { timestamp: 'A' }, ig: { timestamp: 'B' }, updated_at: 'C', created_at: 'D' })).toBe('A')
    expect(postedAt({ ig: { timestamp: 'B' }, updated_at: 'C', created_at: 'D' })).toBe('B')
    expect(postedAt({ updated_at: 'C', created_at: 'D' })).toBe('C')
    expect(postedAt({ created_at: 'D' })).toBe('D')
  })
  it('returns empty string when nothing is known', () => {
    expect(postedAt({})).toBe('')
  })
})

describe('latestPosted', () => {
  const mk = (n) => ({ id: n, updated_at: `2026-01-${String(n).padStart(2, '0')}T10:00:00Z` })
  it('sorts newest first', () => {
    expect(latestPosted([mk(2), mk(9), mk(5)]).map((p) => p.id)).toEqual([9, 5, 2])
  })
  it('keeps only the MAX_POSTED newest', () => {
    const rows = Array.from({ length: 25 }, (_, i) => mk(i + 1))
    const out = latestPosted(rows)
    expect(out).toHaveLength(MAX_POSTED)
    expect(out[0].id).toBe(25)
    expect(out.at(-1).id).toBe(6)
  })
  it('does not mutate the input', () => {
    const rows = [mk(1), mk(3), mk(2)]
    latestPosted(rows)
    expect(rows.map((p) => p.id)).toEqual([1, 3, 2])
  })
  it('handles null and empty', () => {
    expect(latestPosted(null)).toEqual([])
    expect(latestPosted([])).toEqual([])
  })
  it('uses the Instagram timestamp over updated_at', () => {
    const a = { id: 'a', updated_at: '2026-05-01T00:00:00Z', ig_stats: { timestamp: '2026-01-01T00:00:00Z' } }
    const b = { id: 'b', updated_at: '2026-02-01T00:00:00Z' }
    expect(latestPosted([a, b]).map((p) => p.id)).toEqual(['b', 'a'])
  })
})
