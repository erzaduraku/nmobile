import { useState } from 'react'
import { Sparkles, Loader2, AlertTriangle, RefreshCw, Info } from 'lucide-react'
import { adCandidates, finalizeAdvice } from '../lib/promote.js'
import { postStatus } from '../api/postsApi.js'
import { invokeFn } from '@/lib/supabase/functions.js'
import AIRecommendationCard from './AIRecommendationCard.jsx'

const AI_NOTE = {
  rate_limit: 'Analiza e fotos është e zënë tani, ndaj rekomandimi bazohet vetëm në statistikat.',
  not_configured: 'Analiza e fotos nuk është e aktivizuar, ndaj rekomandimi bazohet vetëm në statistikat.',
}
const DEFAULT_NOTE = 'Fotoja nuk u analizua këtë herë, ndaj rekomandimi bazohet vetëm në statistikat.'

// "Find Best Post to Promote": one button; the result is one card. Statistics are compared in promote.js,
// the picture and caption are judged by the analyze-ad edge function (Groq), the verdict is computed in promote.js.
export default function AIAdsAdvisor({ posts, igUrlFor }) {
  const [s, setS] = useState({ phase: 'idle', advice: null, note: '', error: '' })
  async function run() {
    setS({ phase: 'busy', advice: null, note: '', error: '' })
    try {
      const { candidates, compared } = adCandidates(posts.filter((p) => postStatus(p) === 'posted'))
      if (!candidates.length) {
        setS({ phase: 'done', advice: finalizeAdvice([], {}, compared), note: '', error: '' })
        return
      }
      const r = await invokeFn('analyze-ad', { candidates: candidates.map((c) => c.facts) })
      const ai = {},
        failed = []
      for (const c of candidates) {
        const x = r?.results?.[c.id]
        if (x?.ok) ai[c.id] = x
        else failed.push(x?.code)
      }
      const advice = finalizeAdvice(candidates, ai, compared)
      const note = failed.length ? AI_NOTE[failed[0]] || DEFAULT_NOTE : ''
      setS({ phase: 'done', advice, note, error: '' })
    } catch (e) {
      setS({ phase: 'error', advice: null, note: '', error: e?.message || 'Diçka shkoi keq. Provo sërish.' })
    }
  }
  const post = s.advice?.id && posts.find((p) => p.id === s.advice.id)
  const busy = s.phase === 'busy'
  return (
    <div className="mb-4 rounded-2xl border-2 border-neutral-200 bg-neutral-50 p-3">
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <div className="text-sm font-extrabold flex items-center gap-1">
            <Sparkles size={15} className="text-brand" /> Këshilltari i reklamave
          </div>
          <p className="text-xs text-neutral-600 mt-0.5">Zbulo cili postim ia vlen më shumë të promovohet dhe pse.</p>
        </div>
        <button onClick={run} disabled={busy} className="rounded-xl bg-brand text-white text-xs font-bold px-3 py-2 flex items-center gap-1 shrink-0 disabled:opacity-60">
          {busy ? <Loader2 size={14} className="animate-spin" /> : s.phase === 'done' ? <RefreshCw size={14} /> : <Sparkles size={14} />}
          {busy ? 'Po analizohet…' : s.phase === 'done' ? 'Analizo sërish' : 'Gjej postimin më të mirë'}
        </button>
      </div>
      {busy && <p className="mt-3 text-xs text-neutral-500">Po shqyrtohen postimet, statistikat dhe fotot. Zgjat disa sekonda.</p>}
      {s.phase === 'error' && (
        <div className="mt-3 flex items-center gap-2 text-xs">
          <AlertTriangle size={16} className="text-neutral-500 shrink-0" />
          <div className="flex-1 font-bold">{s.error}</div>
          <button onClick={run} className="rounded-xl bg-neutral-200 font-bold px-3 py-1.5">
            Provo sërish
          </button>
        </div>
      )}
      {s.phase === 'done' && !post && (
        <div className="mt-3 flex gap-2 text-xs text-neutral-600">
          <Info size={16} className="text-neutral-400 shrink-0" />
          <p>
            Ende nuk ka të dhëna të mjaftueshme. Duhen postime të postuara të paktën para 24 orësh, me statistika dhe disa dhjetëra persona të arritur. Rifresko statistikat pasi të kalojnë disa ditë.
          </p>
        </div>
      )}
      {s.phase === 'done' && post && <AIRecommendationCard advice={s.advice} post={post} igUrl={igUrlFor(post)} />}
      {s.phase === 'done' && s.note && (
        <p className="mt-2 text-[11px] text-neutral-500 flex gap-1">
          <Info size={13} className="shrink-0" />
          {s.note}
        </p>
      )}
    </div>
  )
}
