import { describe, it, expect } from 'vitest'
import {
  MIN_AGE_H,
  MAX_AGE_D,
  MIN_REACH,
  LIFT,
  GOOD_RATE,
  AD_MAX_CANDIDATES,
  CONFIDENT_REACH,
  SCORE_RECOMMEND,
  WEIGHTS,
  interactions,
  engagement,
  pickPromote,
  adCandidates,
  finalizeAdvice,
} from './promote.js'

const NOW = Date.parse('2026-06-10T12:00:00Z')
const H = 36e5
// a published post `ageH` hours old with the given Instagram stats
const post = (id, ageH, stats = {}) => ({ id, status: 'posted', created_at: new Date(NOW - ageH * H).toISOString(), ig_stats: { timestamp: new Date(NOW - ageH * H).toISOString(), ...stats } })

describe('constants', () => {
  it('thresholds', () => {
    expect([MIN_AGE_H, MAX_AGE_D, MIN_REACH, LIFT, GOOD_RATE]).toEqual([24, 30, 50, 1.2, 0.05])
    expect([AD_MAX_CANDIDATES, CONFIDENT_REACH, SCORE_RECOMMEND]).toEqual([3, 200, 65])
    expect(Object.values(WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1)
  })
})

describe('interactions / engagement', () => {
  it('sums likes, comments, saved and shares', () => {
    expect(interactions({ likes: 10, comments: 2, saved: 3, shares: 1 })).toBe(16)
    expect(interactions({ likes: 5 })).toBe(5)
  })
  it('prefers total_interactions when it is a number (even 0)', () => {
    expect(interactions({ total_interactions: 40, likes: 1 })).toBe(40)
    expect(interactions({ total_interactions: 0, likes: 9 })).toBe(0)
  })
  it('is 0 without stats', () => {
    expect(interactions(null)).toBe(0)
    expect(interactions(undefined)).toBe(0)
  })
  it('engagement = interactions / reach, null without reach', () => {
    expect(engagement({ reach: 200, likes: 10 })).toBe(0.05)
    expect(engagement({ reach: 0, likes: 10 })).toBeNull()
    expect(engagement({ likes: 10 })).toBeNull()
    expect(engagement(null)).toBeNull()
  })
})

describe('pickPromote', () => {
  it('no posts -> null', () => {
    expect(pickPromote([], NOW)).toBeNull()
    expect(pickPromote(null, NOW)).toBeNull()
  })

  describe('one comparable post', () => {
    it('needs a good absolute rate', () => {
      const r = pickPromote([post('a', 48, { reach: 100, likes: 10 })], NOW)
      expect(r).toMatchObject({ id: 'a', rate: 0.1, avg: 0.1 })
      expect(r.reason).toBe('Angazhim 10% nga 100 persona të arritur, shumë mirë.')
    })
    it('rate below GOOD_RATE -> null', () => {
      expect(pickPromote([post('a', 48, { reach: 100, likes: 4 })], NOW)).toBeNull()
    })
    it('rate exactly GOOD_RATE passes', () => {
      expect(pickPromote([post('a', 48, { reach: 100, likes: 5 })], NOW)?.id).toBe('a')
    })
    it('mentions saves and shares when they are a big share', () => {
      const r = pickPromote([post('a', 48, { reach: 100, likes: 4, saved: 3, shares: 1 })], NOW)
      expect(r.reason).toMatch(/Shumë e ruajnë dhe e ndajnë\.$/)
    })
    it('does not mention saves when they are few', () => {
      const r = pickPromote([post('a', 48, { reach: 100, likes: 8, saved: 2 })], NOW)
      expect(r.reason).not.toMatch(/ruajnë/)
    })
  })

  describe('filters', () => {
    it('too young (< MIN_AGE_H) is ignored', () => {
      expect(pickPromote([post('a', 23, { reach: 100, likes: 50 })], NOW)).toBeNull()
      expect(pickPromote([post('a', 24, { reach: 100, likes: 50 })], NOW)?.id).toBe('a')
    })
    it('too little reach (< MIN_REACH) is ignored', () => {
      expect(pickPromote([post('a', 48, { reach: 49, likes: 40 })], NOW)).toBeNull()
      expect(pickPromote([post('a', 48, { reach: 50, likes: 40 })], NOW)?.id).toBe('a')
    })
    it('posts without stats or reach are ignored', () => {
      expect(pickPromote([{ id: 'x', created_at: new Date(NOW - 48 * H).toISOString() }, post('b', 48, { likes: 10 })], NOW)).toBeNull()
    })
    it('older than MAX_AGE_D can not be suggested', () => {
      expect(pickPromote([post('old', 31 * 24, { reach: 100, likes: 50 })], NOW)).toBeNull()
    })
    it('older posts still count in the account average', () => {
      const old = post('old', 40 * 24, { reach: 1000, likes: 500 }) // 50%
      const fresh = post('new', 48, { reach: 100, likes: 10 }) // 10%
      expect(pickPromote([old, fresh], NOW)).toBeNull() // 10% is below 1.2 x (510/1100)
    })
    it('falls back to created_at when stats have no timestamp', () => {
      const p = { id: 'a', created_at: new Date(NOW - 48 * H).toISOString(), ig_stats: { reach: 100, likes: 10 } }
      expect(pickPromote([p], NOW)?.id).toBe('a')
    })
  })

  describe('two or more posts: must beat the average by 20%', () => {
    it('picks the clear winner', () => {
      const r = pickPromote([post('a', 48, { reach: 100, likes: 10 }), post('b', 72, { reach: 100, likes: 2 })], NOW)
      expect(r.id).toBe('a')
      expect(r.avg).toBeCloseTo(0.06)
      expect(r.reason).toBe('Angazhim 10%, 1,7× mbi mesataren tënde (6,0%).')
    })
    it('returns null when nobody stands out', () => {
      expect(pickPromote([post('a', 48, { reach: 100, likes: 5 }), post('b', 72, { reach: 100, likes: 5 })], NOW)).toBeNull()
    })
    it('returns null when the best is only ~10% above average', () => {
      expect(pickPromote([post('a', 48, { reach: 1000, likes: 55 }), post('b', 72, { reach: 1000, likes: 45 })], NOW)).toBeNull()
    })
    it('passes when the best is clearly > 20% above', () => {
      expect(pickPromote([post('a', 48, { reach: 1000, likes: 70 }), post('b', 72, { reach: 1000, likes: 30 })], NOW)?.id).toBe('a')
    })
    it('the average is weighted by reach', () => {
      const r = pickPromote([post('a', 48, { reach: 100, likes: 20 }), post('b', 72, { reach: 900, likes: 18 })], NOW)
      expect(r.avg).toBeCloseTo(38 / 1000)
      expect(r.id).toBe('a')
    })
  })
})

describe('adCandidates', () => {
  it('nothing usable -> empty', () => {
    expect(adCandidates([], NOW)).toEqual({ candidates: [], compared: 0 })
    expect(adCandidates([post('a', 48, { reach: 10, likes: 5 })], NOW)).toEqual({ candidates: [], compared: 0 })
  })

  it('returns at most AD_MAX_CANDIDATES but compares all usable posts', () => {
    const posts = Array.from({ length: 6 }, (_, i) => post('p' + i, 48 + i, { reach: 300, likes: 10 + i }))
    const { candidates, compared } = adCandidates(posts, NOW)
    expect(candidates).toHaveLength(AD_MAX_CANDIDATES)
    expect(compared).toBe(6)
    expect(candidates[0].id).toBe('p5') // best performance first
  })

  it('skips stories, too young posts and posts without reach', () => {
    const posts = [
      post('story', 48, { reach: 300, likes: 100, media_product_type: 'STORY' }),
      post('young', 10, { reach: 300, likes: 100 }),
      post('noreach', 48, { likes: 100 }),
      post('ok', 48, { reach: 300, likes: 10 }),
    ]
    const { candidates, compared } = adCandidates(posts, NOW)
    expect(candidates.map((c) => c.id)).toEqual(['ok'])
    expect(compared).toBe(1)
  })

  it('posts older than MAX_AGE_D are compared but not shortlisted', () => {
    const { candidates, compared } = adCandidates([post('old', 40 * 24, { reach: 300, likes: 10 }), post('new', 48, { reach: 300, likes: 10 })], NOW)
    expect(candidates.map((c) => c.id)).toEqual(['new'])
    expect(compared).toBe(2)
  })

  it('well measured posts (reach >= CONFIDENT_REACH) come before thin ones', () => {
    const posts = [post('thin', 48, { reach: 60, likes: 30 }), post('solid', 48, { reach: 400, likes: 20 })]
    const { candidates } = adCandidates(posts, NOW)
    expect(candidates.map((c) => c.id)).toEqual(['solid', 'thin'])
    expect(candidates[0].confident).toBe(true)
    expect(candidates[1].confident).toBe(false)
  })

  it('single post: compared to the reference rate, no peers', () => {
    const [c] = adCandidates([post('a', 48, { reach: 100, likes: 10 })], NOW).candidates
    expect(c.many).toBe(false)
    expect(c.peers).toBe(1)
    expect(c.lift).toBeNull()
    expect(c.facts.vs_peers).toBeNull()
    expect(c.parts.reach).toBeNull()
    expect(c.parts.engagement).toBeCloseTo(75) // (10 + 100*0.05) / 200 = 0.075 -> 1.5x ref -> 75
    expect(c.parts.saves).toBeCloseTo(25)
    expect(c.perf).toBeCloseTo((0.3 * 75 + 0.15 * 25) / 0.45)
  })

  it('with peers: lift and vs_peers are filled', () => {
    const { candidates } = adCandidates([post('a', 48, { reach: 500, likes: 50 }), post('b', 72, { reach: 500, likes: 10 })], NOW)
    const a = candidates.find((c) => c.id === 'a')
    expect(a.many).toBe(true)
    expect(a.avgRate).toBeCloseTo(0.06)
    expect(a.lift).toBeCloseTo(0.1 / 0.06)
    expect(a.facts.vs_peers).toEqual({ compared_posts: 2, avg_engagement_rate_pct: 6, engagement_vs_avg: 1.67 })
  })

  it('compares feed posts with feed posts and reels with reels when there are 2+ of a kind', () => {
    const posts = [post('f1', 48, { reach: 300, likes: 30 }), post('f2', 48, { reach: 300, likes: 30 }), post('r1', 48, { reach: 300, likes: 90, media_product_type: 'REELS' })]
    const { candidates } = adCandidates(posts, NOW)
    expect(candidates.find((c) => c.id === 'f1').peers).toBe(2)
    expect(candidates.find((c) => c.id === 'r1').peers).toBe(3) // only one reel -> everyone is a peer
  })

  it('perf scores are clamped to 0..100', () => {
    const { candidates } = adCandidates([post('a', 48, { reach: 1000, likes: 900, saved: 500 }), post('b', 48, { reach: 1000, likes: 1 })], NOW)
    for (const c of candidates) {
      for (const v of [c.perf, c.parts.engagement, c.parts.saves, c.parts.reach]) (expect(v).toBeGreaterThanOrEqual(0), expect(v).toBeLessThanOrEqual(100))
    }
  })

  it('facts: real data only, unknown stays null', () => {
    const p = {
      ...post('a', 49, { reach: 300, likes: 10, comments: 2, saved: 1, media_product_type: 'REELS' }),
      model: 'iPhone 16',
      price: '899',
      offer: null,
      caption: 'x'.repeat(900),
      ig_media_id: 'm1',
    }
    const [c] = adCandidates([p], NOW).candidates
    expect(c.facts).toMatchObject({ id: 'a', media_id: 'm1', app_row: true, name: 'iPhone 16', price: '899', offer: null, format: 'reel', days_old: 2 })
    expect(c.facts.caption).toHaveLength(700)
    expect(c.facts.stats).toEqual({ reach: 300, views: null, likes: 10, comments: 2, saves: 1, shares: null, interactions: 13, engagement_rate_pct: 4.33 })
  })

  it('facts: IG-only rows have no name; empty caption is null', () => {
    const p = { ...post('ig:1', 48, { reach: 300, likes: 10 }), igOnly: true, model: 'from caption', caption: '' }
    const [c] = adCandidates([p], NOW).candidates
    expect(c.facts.name).toBeNull()
    expect(c.facts.app_row).toBe(false)
    expect(c.facts.caption).toBeNull()
    expect(c.facts.format).toBe('post')
  })
})

describe('finalizeAdvice', () => {
  const cand = (over = {}) => ({ id: 'a', parts: { engagement: 100, saves: 100, reach: 100 }, many: false, rate: 0.1, avgRate: 0.05, confident: true, reach: 500, saveShare: 0, lift: null, ...over })
  const full = (n = 10) => ({
    visual: { product_visibility: n, image_quality: n, layout: n, distractions: n, price_visibility: n },
    caption: { offer_clarity: n, call_to_action: n, product_info: n },
    reasons: ['r1'],
    improvements: ['i1'],
  })

  it('no candidates -> not_enough', () => {
    expect(finalizeAdvice([])).toEqual({ status: 'not_enough', id: null, score: null, reasons: [], improvements: [], aiUsed: false, compared: 0 })
  })

  it('compared defaults to the number of candidates', () => {
    expect(finalizeAdvice([cand()]).compared).toBe(1)
    expect(finalizeAdvice([cand()], {}, 7).compared).toBe(7)
  })

  it('recommended: high score, confident and strong rate', () => {
    const r = finalizeAdvice([cand()])
    expect(r).toMatchObject({ status: 'recommended', id: 'a', score: 100, aiUsed: false })
  })

  it('test: score is high but the rate is not above the average by LIFT', () => {
    const r = finalizeAdvice([cand({ many: true, rate: 0.055, avgRate: 0.05 })])
    expect(r.status).toBe('test')
    expect(r.score).toBe(100)
  })

  it('test: strong rate but score below SCORE_RECOMMEND', () => {
    const r = finalizeAdvice([cand({ parts: { engagement: 50, saves: 50, reach: 50 } })])
    expect(r).toMatchObject({ status: 'test', score: 50 })
  })

  it('not_enough: reach below CONFIDENT_REACH, no score, explanatory reason first', () => {
    const r = finalizeAdvice([cand({ confident: false, reach: 120 })])
    expect(r.status).toBe('not_enough')
    expect(r.score).toBeNull()
    expect(r.reasons[0]).toBe('Postimi është parë nga vetëm 120 persona, ende shumë pak për ta quajtur fitues.')
  })

  it('a confident post always beats a thin one, even with a lower score', () => {
    const thin = cand({ id: 'thin', confident: false, reach: 80 })
    const solid = cand({ id: 'solid', parts: { engagement: 30, saves: 30, reach: 30 } })
    expect(finalizeAdvice([thin, solid]).id).toBe('solid')
  })

  it('ties on score go to the bigger reach', () => {
    expect(finalizeAdvice([cand({ id: 'small', reach: 300 }), cand({ id: 'big', reach: 900 })]).id).toBe('big')
  })

  it('stat reasons when there is no AI answer', () => {
    const r = finalizeAdvice([cand({ many: true, lift: 2, rate: 0.1, avgRate: 0.05, saveShare: 0.4, parts: { engagement: 100, saves: 100, reach: 80 } })])
    expect(r.reasons).toEqual([
      'Angazhimi është 10%, 2,0× krahasuar me mesataren e postimeve të tua (5,0%).',
      'Shumë njerëz e ruajnë dhe e ndajnë këtë postim.',
      'Ka arritur më shumë persona se postimet e tjera.',
    ])
  })

  it('stat reason without peers mentions the reach', () => {
    expect(finalizeAdvice([cand()]).reasons[0]).toBe('Angazhimi është 10% nga 500 persona të arritur.')
  })

  describe('with the AI answer', () => {
    it('used only when every shortlisted post was analysed', () => {
      const a = cand({ id: 'a' }),
        b = cand({ id: 'b' })
      expect(finalizeAdvice([a, b], { a: full() }).aiUsed).toBe(false)
      expect(finalizeAdvice([a, b], { a: full(), b: full() }).aiUsed).toBe(true)
    })
    it('blends visual, offer and caption scores (all 10 -> 100)', () => {
      const r = finalizeAdvice([cand()], { a: full(10) })
      expect(r.aiUsed).toBe(true)
      expect(r.score).toBe(100)
    })
    it('a weak picture pulls the score down', () => {
      const strong = finalizeAdvice([cand()], { a: full(10) }).score
      const weak = finalizeAdvice([cand()], { a: full(2) }).score
      expect(weak).toBeLessThan(strong)
      // engagement 100 (.30) + saves 100 (.15) + reach 100 (.15) + visual/offer/caption 20 (.40)
      expect(weak).toBe(Math.round((0.6 * 100 + 0.4 * 20) / 1))
    })
    it('uses the AI reasons instead of stat reasons', () => {
      expect(finalizeAdvice([cand()], { a: full() }).reasons).toEqual(['r1'])
    })
    it('clamps reasons to 4 and improvements to 3', () => {
      const ai = full()
      ai.reasons = ['1', '2', '3', '4', '5', '6']
      ai.improvements = ['a', 'b', 'c', 'd', 'e']
      const r = finalizeAdvice([cand()], { a: ai })
      expect(r.reasons).toHaveLength(4)
      expect(r.improvements).toEqual(['a', 'b', 'c'])
    })
    it('an unknown offer score (no price/offer numbers) is left out, not NaN', () => {
      const ai = full()
      ai.visual.price_visibility = null
      delete ai.caption.offer_clarity
      const r = finalizeAdvice([cand()], { a: ai })
      expect(Number.isNaN(r.score)).toBe(false)
      expect(r.score).toBe(100)
    })
  })
})
