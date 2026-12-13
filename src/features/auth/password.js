// Client-side password check (Supabase Auth enforces its own minimum on the server).
// bcrypt, used by Supabase Auth, ignores bytes after 72, so longer passwords are rejected here.
export function passwordProblem(p) {
  const s = String(p ?? '')
  if (s.length < 6) return 'Fjalëkalimi duhet të ketë të paktën 6 shkronja.'
  if (new TextEncoder().encode(s).length > 72) return 'Fjalëkalimi është shumë i gjatë.'
  if (!s.trim()) return 'Fjalëkalimi nuk mund të jetë vetëm hapësira.'
  return ''
}
