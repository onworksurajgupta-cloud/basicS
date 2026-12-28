import { useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import {
  Eye,
  EyeOff,
  Lock,
  Mail,
  User,
  AlertCircle,
  CheckCircle2,
  LogOut,
  BookOpen,
} from 'lucide-react'
import { BUTTON_STYLES } from '../theme/tokens'
import { useDashboard } from '../context/DashboardContext'
import { signInWithEmail, signInWithGoogle, signUpStudent } from '../services/supabaseClient'

export function LoginPage() {
  const {
    user,
    isAuthenticated,
    authLoading,
    authError,
    supabaseConfigured,
    applyAuthenticatedProfile,
    signOut,
  } = useDashboard()
  const navigate = useNavigate()
  const location = useLocation()
  const redirectTo =
    (location.state as { from?: string } | null)?.from || '/courses'

  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [infoMsg, setInfoMsg] = useState<string | null>(null)

  const handleGoogleAuth = async () => {
    setErrorMsg(null)
    setInfoMsg(null)
    if (!supabaseConfigured) {
      setErrorMsg('Google sign-in is not configured yet. Please try again later.')
      return
    }

    setSubmitting(true)
    const destination = new URL(redirectTo, window.location.origin)
    const result = await signInWithGoogle(
      destination.origin === window.location.origin ? destination.toString() : `${window.location.origin}/courses`
    )
    if (result.error) {
      setErrorMsg(result.error)
      setSubmitting(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    setInfoMsg(null)

    if (!supabaseConfigured) {
      setErrorMsg(
        'Supabase is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file to sign up or sign in.'
      )
      return
    }

    setSubmitting(true)

    try {
      if (mode === 'signup') {
        if (!fullName.trim()) {
          setErrorMsg('Please enter your full name.')
          return
        }
        if (password.length < 6) {
          setErrorMsg('Password must be at least 6 characters.')
          return
        }

        const result = await signUpStudent({
          name: fullName,
          email,
          password,
        })

        if (result.error) {
          setErrorMsg(result.error)
          return
        }

        if (result.needsEmailConfirmation) {
          setInfoMsg(
            'Account created! Check your email inbox to confirm your address, then sign in here.'
          )
          setMode('signin')
          setPassword('')
          return
        }

        if (result.profile) {
          await applyAuthenticatedProfile(result.profile)
          navigate(redirectTo)
        }
      } else {
        const result = await signInWithEmail({ email, password })
        if (result.error) {
          setErrorMsg(result.error)
          return
        }
        if (result.profile) {
          await applyAuthenticatedProfile(result.profile)
          navigate(redirectTo)
        }
      }
    } finally {
      setSubmitting(false)
    }
  }

  const handleSignOut = async () => {
    setSubmitting(true)
    await signOut()
    setSubmitting(false)
  }

  if (authLoading) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center text-xs text-slate-500">
        Checking your Supabase session...
      </div>
    )
  }

  if (isAuthenticated) {
    return (
      <div className="max-w-md mx-auto px-4 py-12 space-y-6">
        <div className="p-6 bg-white dark:bg-navy-card rounded-xl border border-slate-200 dark:border-navy-light/60 space-y-5 text-center">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-teal text-white flex items-center justify-center font-extrabold text-lg">
            {user.avatar}
          </div>

          <div className="space-y-1">
            <h1 className="text-xl font-bold text-navy dark:text-canvas">
              Signed in as {user.name}
            </h1>
            <p className="text-xs text-slate-500">{user.email}</p>
            <div className="pt-1 flex items-center justify-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-teal/10 text-teal border border-teal/20 capitalize">
                {user.role} account
              </span>
              {user.studentId && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono bg-slate-100 dark:bg-navy text-slate-600 dark:text-slate-300">
                  {user.studentId}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <Link
              to="/courses"
              className={`${BUTTON_STYLES.primary} flex-1 py-2.5 text-xs gap-1.5`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Browse Courses</span>
            </Link>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSignOut()}
              className={`${BUTTON_STYLES.secondary} flex-1 py-2.5 text-xs gap-1.5 text-rose-500 border-rose-200 dark:border-rose-900/50`}
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        <div className="text-center">
          <Link to="/" className="text-xs text-teal hover:underline">
            &larr; Back to Dashboard
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-md mx-auto px-4 py-12 space-y-6">
      <div className="text-center space-y-1">
        <h1 className="text-2xl font-bold text-navy dark:text-canvas">
          {mode === 'signin' ? 'Student Sign In' : 'Create Student Account'}
        </h1>
        <p className="text-xs text-slate-500">
          {mode === 'signin'
            ? 'Sign in with your email and password to access your courses and enrollments.'
            : 'Register as a student to enroll in engineering courses and save progress.'}
        </p>
      </div>

      {authError && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{authError}</span>
        </div>
      )}

      {!supabaseConfigured && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-gold/40 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-gold shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Demo Mode Active:</span> Configure{' '}
            <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
            <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> in your local{' '}
            <code className="font-mono">.env</code> file to enable live Supabase sign-up and sign-in.
          </div>
        </div>
      )}

      <div className="p-6 bg-white dark:bg-navy-card rounded-xl border border-slate-200 dark:border-navy-light/60 space-y-4">
        {/* Mode Switcher */}
        <div className="grid grid-cols-2 p-1 rounded-lg bg-slate-100 dark:bg-navy border border-slate-200 dark:border-navy-light/50">
          <button
            type="button"
            onClick={() => {
              setMode('signin')
              setErrorMsg(null)
            }}
            className={`py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
              mode === 'signin'
                ? 'bg-teal text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-navy dark:hover:text-canvas'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup')
              setErrorMsg(null)
            }}
            className={`py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
              mode === 'signup'
                ? 'bg-teal text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-navy dark:hover:text-canvas'
            }`}
          >
            Sign Up
          </button>
        </div>

        <button
          type="button"
          onClick={() => void handleGoogleAuth()}
          disabled={submitting || !supabaseConfigured}
          className="flex w-full items-center justify-center gap-3 rounded-lg border border-slate-300 bg-white py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-navy-light dark:bg-navy dark:text-slate-100 dark:hover:bg-navy-light/30"
        >
          <svg aria-hidden="true" viewBox="0 0 48 48" className="h-4 w-4">
            <path fill="#FFC107" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.9 6.1-15Z" />
            <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.6-5.1c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44Z" />
            <path fill="#4A90E2" d="M12.6 27.7a12 12 0 0 1 0-7.4V15H5.8a20 20 0 0 0 0 18l6.8-5.3Z" />
            <path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 6 29.5 4 24 4A20 20 0 0 0 5.8 15l6.8 5.3C14.2 15.6 18.7 12 24 12Z" />
          </svg>
          {submitting ? 'Connecting to Google…' : 'Continue with Google'}
        </button>
        <div className="flex items-center gap-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          <span className="h-px flex-1 bg-slate-200 dark:bg-navy-light" />
          or use email and password
          <span className="h-px flex-1 bg-slate-200 dark:bg-navy-light" />
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {mode === 'signup' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Full Name
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  required
                  placeholder="Alex Mercer"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-slate-50 dark:bg-navy border border-slate-300 dark:border-navy-light text-xs sm:text-sm text-navy dark:text-canvas focus:outline-none focus:border-teal"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="email"
                required
                placeholder="student@basics.edu"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-slate-50 dark:bg-navy border border-slate-300 dark:border-navy-light text-xs sm:text-sm text-navy dark:text-canvas focus:outline-none focus:border-teal"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-9 pr-9 py-2.5 rounded-lg bg-slate-50 dark:bg-navy border border-slate-300 dark:border-navy-light text-xs sm:text-sm text-navy dark:text-canvas focus:outline-none focus:border-teal font-mono"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {mode === 'signup' && (
              <p className="text-[11px] text-slate-400 mt-1">
                New accounts are provisioned with a default <span className="font-semibold">student</span> profile.
              </p>
            )}
          </div>

          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div className="p-3 rounded-lg bg-teal/10 border border-teal/30 text-xs text-teal-dark dark:text-teal-light flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className={`${BUTTON_STYLES.primary} w-full py-2.5 text-xs font-semibold disabled:opacity-60`}
          >
            {submitting
              ? mode === 'signin'
                ? 'Signing In...'
                : 'Creating Account...'
              : mode === 'signin'
              ? 'Sign In'
              : 'Create Student Account'}
          </button>
        </form>
      </div>

      <div className="text-center">
        <Link to="/" className="text-xs text-teal hover:underline">
          &larr; Back to Dashboard
        </Link>
      </div>
    </div>
  )
}
