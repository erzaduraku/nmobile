import { useState } from 'react'
import { supabase } from '@/lib/supabase/client.js'
const PASS_MSG = 'Fjalëkalimi duhet të ketë të paktën 8 shkronja, me shkronja dhe numra'
export default function NewPassword({ done }) {
  const [p, setP] = useState('')
  const [err, setErr] = useState('')
  return (
    <div className="fixed inset-0 z-50 bg-white grid place-items-center p-6">
      <form
        className="w-full max-w-sm space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          const { error } = await supabase.auth.updateUser({ password: p })
          if (error) {
            const m = error.message || ''
            setErr(
              /same/i.test(m)
                ? 'Fjalëkalimi i ri duhet të jetë i ndryshëm nga ai i vjetri.'
                : /password/i.test(m)
                  ? PASS_MSG + '.'
                  : /session|jwt|auth/i.test(m)
                    ? 'Linku ka skaduar. Kërko një link të ri.'
                    : 'Diçka shkoi keq: ' + m
            )
          } else done()
        }}
      >
        <h1 className="text-2xl font-extrabold text-center">Fjalëkalim i ri</h1>
        <input className="field" type="password" minLength={8} required value={p} onChange={(e) => setP(e.target.value)} placeholder="Të paktën 8 shkronja" />
        {err && <p className="text-sm text-red-700">{err}</p>}
        <button className="btn-red">Ruaj fjalëkalimin</button>
      </form>
    </div>
  )
}
