import { useState } from 'react'
import { supabase } from '../../lib/supabase.js'
import { passwordProblem } from './password.js'

// Shown after a PASSWORD_RECOVERY event (the recovery link signed the user in for this purpose).
// An expired or used link never reaches this screen: Supabase reports it in the URL and no event fires.
export default function NewPassword({ done }) {
  const [p, setP] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <div className="fixed inset-0 z-50 bg-white grid place-items-center p-6">
      <form
        className="w-full max-w-sm space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy) return
          const problem = passwordProblem(p)
          if (problem) return setErr(problem)
          setBusy(true)
          setErr('')
          try {
            const { error } = await supabase.auth.updateUser({ password: p })
            if (error) setErr(error.message)
            else done()
          } catch {
            setErr('Lidhja dështoi. Provo sërish.')
          } finally {
            setBusy(false)
          }
        }}
      >
        <h1 className="text-2xl font-extrabold text-center">Fjalëkalim i ri</h1>
        <input
          className="field"
          type="password"
          autoComplete="new-password"
          minLength={6}
          maxLength={72}
          required
          value={p}
          onChange={(e) => setP(e.target.value)}
          placeholder="Të paktën 6 shkronja"
        />
        {err && <p className="text-sm text-red-700">{err}</p>}
        <button className="btn-red" disabled={busy}>
          {busy ? 'Duke ruajtur…' : 'Ruaj fjalëkalimin'}
        </button>
      </form>
    </div>
  )
}
