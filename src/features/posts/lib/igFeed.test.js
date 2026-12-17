import { describe, it, expect } from 'vitest'
import { mergeIgFeed, igRowId } from './igFeed.js'
import { adCandidates, pickPromote } from './promote.js'

const media = (id, over = {}) => ({
  id,
  timestamp: '2026-05-01T10:00:00Z',
  permalink: `https://instagram.com/p/${id}`,
  media_type: 'IMAGE',
  media_product_type: 'FEED',
  media_url: `img-${id}`,
  caption: `caption ${id}`,
  like_count: 5,
  comments_count: 1,
  ...over,
})

describe('igRowId', () => {
  it('prefixes the media id', () => {
    expect(igRowId('123')).toBe('ig:123')
  })
})

describe('mergeIgFeed without media', () => {
  it('returns a copy of the posts', () => {
    const posts = [{ id: 1 }]
    const out = mergeIgFeed(posts, [])
    expect(out).toEqual(posts)
    expect(out).not.toBe(posts)
  })
  it('handles null input', () => {
    expect(mergeIgFeed(null, null)).toEqual([])
    expect(mergeIgFeed(undefined, undefined)).toEqual([])
  })
  it('adds known stats to rows with an ig_media_id', () => {
    const out = mergeIgFeed([{ id: 1, ig_media_id: 'm1' }, { id: 2, ig_media_id: 'm2' }, { id: 3 }], null, { m1: { reach: 100 } })
    expect(out[0].ig_stats).toEqual({ reach: 100 })
    expect(out[1].ig_stats).toBeUndefined()
    expect(out[2]).toEqual({ id: 3 })
  })
})

describe('matched rows', () => {
  const app = { id: 7, model: 'iPhone 16', caption: 'app caption', status: 'posted', ig_media_id: 'm1', updated_at: '2026-05-02T00:00:00Z' }

  it('keep app data and gain the Instagram data', () => {
    const [row] = mergeIgFeed([app], [media('m1')])
    expect(row).toMatchObject({ id: 7, model: 'iPhone 16', caption: 'app caption', status: 'posted' })
    expect(row.igOnly).toBeUndefined()
    expect(row.ig.id).toBe('m1')
    expect(row.ig_permalink).toBe('https://instagram.com/p/m1')
    expect(row.ig_stats).toEqual({ likes: 5, comments: 1, media_product_type: 'FEED', timestamp: '2026-05-01T10:00:00Z' })
  })
  it('do not create an extra row', () => {
    expect(mergeIgFeed([app], [media('m1')])).toHaveLength(1)
  })
  it('keep their own permalink', () => {
    const [row] = mergeIgFeed([{ ...app, ig_permalink: 'own' }], [media('m1')])
    expect(row.ig_permalink).toBe('own')
  })
  it('known insights are merged over the basic counters, keeping timestamp and media_product_type', () => {
    const [row] = mergeIgFeed([app], [media('m1')], { m1: { reach: 300, likes: 9 } })
    expect(row.ig_stats).toEqual({ likes: 9, comments: 1, media_product_type: 'FEED', timestamp: '2026-05-01T10:00:00Z', reach: 300 })
  })
  it('a matched STORY keeps its media_product_type and is not a feed candidate', () => {
    const NOW = Date.parse('2026-06-10T12:00:00Z')
    const posts = [app, { id: 8, status: 'posted', ig_media_id: 'm2', created_at: '2026-06-10T11:00:00Z' }]
    const rows = mergeIgFeed(posts, [media('m1', { timestamp: '2026-06-08T10:00:00Z' }), media('m2', { timestamp: '2026-06-08T10:00:00Z', media_product_type: 'STORY' })], {
      m1: { reach: 300, likes: 9 },
      m2: { reach: 300, likes: 50 },
    })
    expect(rows.find((r) => r.id === 8).ig_stats.media_product_type).toBe('STORY')
    const { candidates } = adCandidates(rows, NOW)
    expect(candidates.map((c) => c.id)).toEqual([7])
  })
  it('promote age uses the Instagram timestamp, not the app row date', () => {
    const NOW = Date.parse('2026-06-10T12:00:00Z')
    const row = { id: 9, status: 'posted', ig_media_id: 'm3', created_at: '2026-06-10T11:00:00Z' } // app row looks 1h old
    const rows = mergeIgFeed([row], [media('m3', { timestamp: '2026-06-01T10:00:00Z' })], { m3: { reach: 300, likes: 30 } })
    expect(pickPromote(rows, NOW)?.id).toBe(9)
  })
  it('stats can also come from the media item', () => {
    const [row] = mergeIgFeed([app], [media('m1', { stats: { reach: 50 } })])
    expect(row.ig_stats.reach).toBe(50)
  })
  it('keep their old ig_stats when the feed has no counters or insights', () => {
    const [row] = mergeIgFeed([{ ...app, ig_stats: { reach: 1 } }], [media('m1', { like_count: undefined, comments_count: undefined })])
    expect(row.ig_stats).toMatchObject({ reach: 1, media_product_type: 'FEED', timestamp: '2026-05-01T10:00:00Z' })
  })
  it('match numeric and string ids', () => {
    const out = mergeIgFeed([{ ...app, ig_media_id: 123 }], [media('123')])
    expect(out).toHaveLength(1)
    expect(out[0].id).toBe(7)
  })
  it('media_product_type falls back to FEED', () => {
    const [row] = mergeIgFeed([app], [media('m1', { media_product_type: undefined })])
    expect(row.ig_stats.media_product_type).toBe('FEED')
  })
})

describe('Instagram-only rows', () => {
  it('become read-only rows with id ig:<id>', () => {
    const [row] = mergeIgFeed([], [media('m9', { caption: '\n  First line\nsecond' })])
    expect(row).toMatchObject({
      id: 'ig:m9',
      igOnly: true,
      status: 'posted',
      ig_media_id: 'm9',
      ig_permalink: 'https://instagram.com/p/m9',
      url: 'img-m9',
      model: 'First line',
      caption: '\n  First line\nsecond',
      created_at: '2026-05-01T10:00:00Z',
      updated_at: '2026-05-01T10:00:00Z',
    })
    expect(row.ig_stats).toMatchObject({ likes: 5, comments: 1 })
  })
  it('use the thumbnail for reels and videos', () => {
    const out = mergeIgFeed(
      [],
      [media('r', { media_product_type: 'REELS', thumbnail_url: 'thumb-r' }), media('v', { media_type: 'VIDEO', thumbnail_url: 'thumb-v' }), media('i', { thumbnail_url: 'thumb-i' })]
    )
    const by = Object.fromEntries(out.map((r) => [r.ig_media_id, r.url]))
    expect(by).toEqual({ r: 'thumb-r', v: 'thumb-v', i: 'img-i' })
  })
  it('url is null when nothing is available', () => {
    const [row] = mergeIgFeed([], [media('x', { media_url: undefined, thumbnail_url: undefined })])
    expect(row.url).toBeNull()
    const [reel] = mergeIgFeed([], [media('y', { media_product_type: 'REELS' })])
    expect(reel.url).toBeNull()
  })
  it('missing caption gives empty model and caption', () => {
    const [row] = mergeIgFeed([], [media('x', { caption: undefined })])
    expect(row.model).toBe('')
    expect(row.caption).toBe('')
  })
  it('ig_stats is null when there are no counters and no insights', () => {
    const [row] = mergeIgFeed([], [media('x', { like_count: undefined, comments_count: undefined })])
    expect(row.ig_stats).toBeNull()
  })
  it('use insights when known, merged over the basic counters', () => {
    const [row] = mergeIgFeed([], [media('x')], { x: { reach: 12 } })
    expect(row.ig_stats).toEqual({ likes: 5, comments: 1, media_product_type: 'FEED', timestamp: '2026-05-01T10:00:00Z', reach: 12 })
  })
})

describe('rows missing from the feed', () => {
  it('posted app rows are kept', () => {
    const posted = { id: 1, status: 'posted', ig_media_id: 'gone', updated_at: '2026-01-01T00:00:00Z' }
    const out = mergeIgFeed([posted], [media('m1')])
    expect(out.map((r) => r.id)).toContain(1)
    expect(out.find((r) => r.id === 1)).toEqual(posted)
  })
  it('drafts are kept as well', () => {
    const draft = { id: 2, status: 'draft', created_at: '2026-01-01T00:00:00Z' }
    expect(mergeIgFeed([draft], [media('m1')])).toContainEqual(draft)
  })
})

describe('order', () => {
  it('newest first by updated_at, falling back to created_at', () => {
    const posts = [
      { id: 'old', updated_at: '2026-01-01T00:00:00Z' },
      { id: 'new', updated_at: '2026-06-01T00:00:00Z' },
      { id: 'created', created_at: '2026-03-01T00:00:00Z' },
    ]
    const out = mergeIgFeed(posts, [media('m1', { timestamp: '2026-04-01T00:00:00Z' })])
    expect(out.map((r) => r.id)).toEqual(['new', 'ig:m1', 'created', 'old'])
  })
})
