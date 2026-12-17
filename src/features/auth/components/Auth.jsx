import { useState } from 'react'
import { LogIn, KeyRound, Loader2 } from 'lucide-react'
import Logo from '@/components/ui/Logo.jsx'
import { supabase } from '@/lib/supabase/client.js'

const PASS_MSG = 'Fjalëkalimi duhet të ketë të paktën 8 shkronja, me shkronja dhe numra'
const TITLES = { in: 'Hyr', reset: 'Harrova fjalëkalimin' }

export default function Auth() {
  const [mode, setMode] = useState('in')
  const [email, setEmail] = useState('')
  const [pass, setPass] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    try {
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email, password: pass })
        if (error) throw error
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin })
        if (error) throw error
        setMsg({ ok: true, t: 'Të dërguam një email me linkun për fjalëkalim të ri.' })
      }
    } catch (err) {
      const m = err.message || ''
      setMsg({ ok: false, t: /invalid login/i.test(m) ? 'Email ose fjalëkalim i gabuar.' : /password/i.test(m) ? PASS_MSG + '.' : 'Diçka shkoi keq: ' + m })
    }
    setBusy(false)
  }

  const Icon = { in: LogIn, reset: KeyRound }[mode]
  return (
    <div className="min-h-full max-w-sm mx-auto flex flex-col justify-center p-6">
      <div className="flex justify-center mb-8">
        <Logo size={56} />
      </div>
      <h1 className="text-2xl font-extrabold text-center mb-6">{TITLES[mode]}</h1>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="label">Email</label>
          <input className="field" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        {mode !== 'reset' && (
          <div>
            <label className="label">Fjalëkalimi</label>
            <input className="field" type="password" required minLength={8} autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} />
          </div>
        )}
        {msg && <p className={`text-sm rounded-xl p-3 ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>{msg.t}</p>}
        <button className="btn-red flex items-center justify-center gap-2" disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Icon size={22} />}
          {mode === 'reset' ? 'Dërgo linkun' : TITLES[mode]}
        </button>
      </form>
      <div className="mt-6 space-y-2 text-center text-sm">
        {mode !== 'in' && (
          <button className="text-brand font-semibold" onClick={() => setMode('in')}>
            Ke llogari? Hyr
          </button>
        )}
        {mode === 'in' && (
          <div>
            <button className="text-neutral-500" onClick={() => setMode('reset')}>
              Harrova fjalëkalimin
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
