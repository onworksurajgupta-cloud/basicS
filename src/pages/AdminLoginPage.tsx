import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { LockKeyhole, Mail } from 'lucide-react'
import { useDashboard } from '../context/DashboardContext'
import { signInWithEmail, signOutUser } from '../services/supabaseClient'

/** Separate email/password entry point for an already provisioned admin account. */
export function AdminLoginPage() {
  const { applyAuthenticatedProfile } = useDashboard()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const result = await signInWithEmail({ email, password })
      if (result.error || !result.profile) {
        setError(result.error || 'Could not verify this account. Try again.')
        return
      }
      if (result.profile.role !== 'admin') {
        await signOutUser()
        setError('This account is not approved for admin access. Use the student sign-in page instead.')
        return
      }
      await applyAuthenticatedProfile(result.profile)
      navigate('/admin', { replace: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-[70vh] max-w-lg items-center px-4 py-10">
      <section className="w-full rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-navy-light dark:bg-navy-card sm:p-8">
        <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-xl bg-teal/10 text-teal">
          <LockKeyhole className="h-6 w-6" />
        </div>
        <p className="text-xs font-bold uppercase tracking-widest text-teal">Restricted area</p>
        <h1 className="mt-2 text-2xl font-bold text-navy dark:text-canvas">Admin sign in</h1>
        <p className="mt-2 text-sm text-slate-500">Use the separate admin email and password issued for this site. Student and Google accounts cannot create admin access.</p>

        <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
          <label className="block text-sm font-semibold text-navy dark:text-canvas">
            Admin email
            <span className="relative mt-1 block">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input required type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-10 pr-3 text-sm text-navy outline-none focus:border-teal dark:border-navy-light dark:bg-navy dark:text-canvas" />
            </span>
          </label>
          <label className="block text-sm font-semibold text-navy dark:text-canvas">
            Password
            <input required type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-navy outline-none focus:border-teal dark:border-navy-light dark:bg-navy dark:text-canvas" />
          </label>
          {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
          <button type="submit" disabled={busy} className="w-full rounded-lg bg-teal px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-60">
            {busy ? 'Checking access…' : 'Sign in to admin panel'}
          </button>
        </form>
        <p className="mt-5 text-center text-sm text-slate-500">Student account? <Link className="font-semibold text-teal hover:underline" to="/login">Student sign in</Link></p>
      </section>
    </main>
  )
}
