import { Megaphone, CheckCircle2, Lightbulb, ExternalLink, FlaskConical, Hourglass } from 'lucide-react'
import { postedAt } from '../lib/limits.js'

const STATUS = {
  recommended: ['Rekomandohet për promovim', 'bg-green-600 text-white', Megaphone],
  test: ['Ia vlen ta provosh', 'bg-amber-400 text-neutral-900', FlaskConical],
  not_enough: ['Ende pak të dhëna', 'bg-neutral-200 text-neutral-700', Hourglass],
}

// Result of "Gjej postimin më të mirë": one post, why, what to improve, simple verdict.
export default function AIRecommendationCard({ advice, post, igUrl }) {
  const [label, cls, Icon] = STATUS[advice.status] || STATUS.not_enough
  const name =
    post.model ||
    String(post.caption || '')
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean) ||
    'Postim në Instagram'
  const when = postedAt(post)
  return (
    <div className="mt-3 rounded-2xl bg-white border-2 border-neutral-200 p-3">
      <div className="flex gap-3 items-center">
        {post.url ? (
          <img src={post.url} alt="" referrerPolicy="no-referrer" className="w-20 h-20 rounded-xl object-cover shrink-0" />
        ) : (
          <div className="w-20 h-20 rounded-xl bg-neutral-100 shrink-0" />
        )}
        <div className="flex-1 min-w-0">
          <div className="text-sm font-bold line-clamp-2">{name}</div>
          {when && <div className="text-xs text-neutral-500">{new Date(when).toLocaleDateString('sq-AL')}</div>}
          <span className={`mt-1 inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full ${cls}`}>
            <Icon size={12} /> {label}
          </span>
        </div>
        {advice.score != null && (
          <div className="text-center shrink-0" title="Potenciali për promovim (0–100)">
            <div className="text-2xl font-extrabold text-brand leading-none">{advice.score}</div>
            <div className="text-[10px] text-neutral-500 leading-tight mt-0.5">nga 100</div>
          </div>
        )}
      </div>
      {advice.reasons.length > 0 && (
        <div className="mt-3">
          <div className="text-xs font-extrabold mb-1">Pse ta promovoj këtë postim?</div>
          <ul className="space-y-1">
            {advice.reasons.map((r, i) => (
              <li key={i} className="text-xs text-neutral-700 flex gap-1.5">
                <CheckCircle2 size={14} className="text-green-600 shrink-0 mt-px" />
                <span>{r}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {advice.improvements.length > 0 && (
        <div className="mt-3">
          <div className="text-xs font-extrabold mb-1">Çfarë mund të përmirësohet?</div>
          <ul className="space-y-1">
            {advice.improvements.map((r, i) => (
              <li key={i} className="text-xs text-neutral-700 flex gap-1.5">
                <Lightbulb size={14} className="text-amber-500 shrink-0 mt-px" />
                <span>{r}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {igUrl && advice.status !== 'not_enough' && (
        <a href={igUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex rounded-xl bg-brand text-white text-xs font-bold px-3 py-1.5 items-center gap-1">
          <ExternalLink size={14} /> Hape në Instagram për ta promovuar
        </a>
      )}
      <p className="mt-2 text-[11px] text-neutral-400">Bazohet në statistikat organike të postimeve të tua; nuk garanton rezultat në reklamë.</p>
    </div>
  )
}
