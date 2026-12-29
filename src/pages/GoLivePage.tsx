import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  Radio,
  Video,
  ExternalLink,
  CheckCircle2,
  Trash2,
  Sparkles,
  StopCircle,
} from 'lucide-react'
import { useDashboard } from '../context/DashboardContext'
import { supabase } from '../services/supabaseClient'
import { BUTTON_STYLES } from '../theme/tokens'

type OnlineClassRow = {
  id: string
  course_id: string | null
  title: string
  subject: string
  subject_code: string
  instructor: string
  class_date: string
  class_time: string
  status: 'Live Now' | 'Scheduled' | 'Completed'
  google_meet_url: string | null
}

export function GoLivePage() {
  const { isAuthenticated, role, authLoading, user, catalogCourses } = useDashboard()
  const [courseId, setCourseId] = useState('')
  const [title, setTitle] = useState('')
  const [meetUrl, setMeetUrl] = useState('')
  const [sessions, setSessions] = useState<OnlineClassRow[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const loadSessions = useCallback(async () => {
    if (!supabase) return
    const { data, error } = await supabase
      .from('online_classes')
      .select('id,course_id,title,subject,subject_code,instructor,class_date,class_time,status,google_meet_url')
      .order('created_at', { ascending: false })
    if (error) setMessage(error.message)
    if (data) setSessions(data as OnlineClassRow[])
  }, [])

  useEffect(() => {
    void loadSessions()
  }, [loadSessions])

  if (authLoading) return <div className="p-8 text-slate-500">Loading…</div>
  if (!isAuthenticated || role !== 'admin') {
    return (
      <section className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-navy-light dark:bg-navy-card">
        <h1 className="text-xl font-bold text-navy dark:text-canvas">Admin access required</h1>
        <p className="mt-2 text-sm text-slate-500">Sign in as administrator to start a live class.</p>
        <Link className="mt-4 inline-block rounded-lg bg-teal px-4 py-2 text-sm font-bold text-white" to="/admin/login">
          Admin sign in
        </Link>
      </section>
    )
  }

  const generateInstantRoom = () => {
    const slug = `basicS-${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36).slice(-4)}`
    setMeetUrl(`https://meet.jit.si/${slug}`)
  }

  const handleGoLive = async (e: FormEvent) => {
    e.preventDefault()
    if (!supabase) {
      setMessage('Connect Supabase before going live.')
      return
    }
    if (!title.trim()) return

    const finalUrl = meetUrl.trim() || `https://meet.jit.si/basicS-${Date.now().toString(36)}`
    const selectedCourse = catalogCourses.find(c => c.id === courseId)
    const now = new Date()
    const todayIso = now.toISOString().slice(0, 10)
    const timeLabel = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

    setBusy(true)
    setMessage('')
    const { error } = await supabase.from('online_classes').insert({
      id: `live-${crypto.randomUUID()}`,
      course_id: selectedCourse?.id || null,
      title: title.trim(),
      subject: selectedCourse?.name || 'General Session',
      subject_code: selectedCourse?.code || 'LIVE',
      instructor: user.name || 'Instructor',
      class_date: todayIso,
      class_time: `Started ${timeLabel}`,
      status: 'Live Now',
      google_meet_url: finalUrl,
    })
    setBusy(false)

    if (error) {
      setMessage(error.message)
      return
    }

    setTitle('')
    setMeetUrl(finalUrl)
    setMessage('You are LIVE now! Students can join immediately from Online Classes / History.')
    await loadSessions()
  }

  const endLiveSession = async (id: string) => {
    if (!supabase) return
    const { error } = await supabase
      .from('online_classes')
      .update({ status: 'Completed' })
      .eq('id', id)
    if (error) {
      setMessage(error.message)
      return
    }
    setMessage('Live session marked as completed and moved to History.')
    await loadSessions()
  }

  const deleteSession = async (id: string) => {
    if (!supabase) return
    const { error } = await supabase.from('online_classes').delete().eq('id', id)
    if (error) {
      setMessage(error.message)
      return
    }
    await loadSessions()
  }

  const activeLive = sessions.filter(s => s.status === 'Live Now')

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
      <header className="border-b border-slate-200 pb-4 dark:border-navy-light/40">
        <p className="text-xs font-bold uppercase tracking-widest text-rose-500 flex items-center gap-1.5">
          <Radio className="h-3.5 w-3.5" /> Direct Go Live
        </p>
        <h1 className="mt-1 text-2xl font-bold text-navy dark:text-canvas sm:text-3xl">
          Go Live in 1 Click
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Start a live class right now. Students immediately see a Join Live button.
        </p>
      </header>

      {message && (
        <div role="status" className="flex items-center justify-between gap-2 rounded-xl border border-teal/30 bg-teal/10 p-3 text-sm text-navy dark:text-canvas">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-teal shrink-0" />
            {message}
          </span>
        </div>
      )}

      {/* Simple 3-field Go Live Form */}
      <form onSubmit={(e) => void handleGoLive(e)} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-navy-light dark:bg-navy-card">
        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
          Course (optional)
          <select
            value={courseId}
            onChange={e => setCourseId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-navy focus:border-teal focus:outline-none dark:border-navy-light dark:bg-navy dark:text-canvas"
          >
            <option value="">General Live Session (all students)</option>
            {catalogCourses.map(c => (
              <option key={c.id} value={c.id}>
                {c.code} · {c.name}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
          Class Title *
          <input
            type="text"
            required
            placeholder="e.g. Unit 1 Live Class & Doubts"
            value={title}
            onChange={e => setTitle(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-navy focus:border-teal focus:outline-none dark:border-navy-light dark:bg-navy dark:text-canvas"
          />
        </label>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Live Video Link (or auto-create instant room)
            </label>
            <button
              type="button"
              onClick={generateInstantRoom}
              className="inline-flex items-center gap-1 text-xs font-bold text-teal hover:underline cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" /> Create Instant Room
            </button>
          </div>
          <input
            type="url"
            placeholder="https://meet.google.com/... or click Create Instant Room"
            value={meetUrl}
            onChange={e => setMeetUrl(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-navy focus:border-teal focus:outline-none dark:border-navy-light dark:bg-navy dark:text-canvas"
          />
        </div>

        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
        >
          <Radio className="h-4 w-4" />
          <span>{busy ? 'Starting…' : 'Go Live Now'}</span>
        </button>
      </form>

      {/* Active Live Sessions */}
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-navy-light dark:bg-navy-card">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-navy dark:text-canvas">
            Active Live Sessions ({activeLive.length})
          </h2>
          <Link to="/online-class" className="text-xs font-semibold text-teal hover:underline">
            View History &rarr;
          </Link>
        </div>

        {activeLive.length === 0 ? (
          <p className="text-xs text-slate-500">No active live class right now.</p>
        ) : (
          <div className="space-y-3">
            {activeLive.map(session => (
              <div
                key={session.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/40 p-4 dark:border-rose-900/40 dark:bg-rose-950/10"
              >
                <div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                      LIVE NOW
                    </span>
                    <span className="font-bold text-teal">{session.subject_code}</span>
                    <span className="text-slate-400">{session.class_time}</span>
                  </div>
                  <div className="mt-1 text-sm font-bold text-navy dark:text-canvas">{session.title}</div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {session.google_meet_url && (
                    <a
                      href={session.google_meet_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${BUTTON_STYLES.primary} px-3.5 py-2 text-xs gap-1.5`}
                    >
                      <Video className="h-3.5 w-3.5" />
                      <span>Open Room</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => void endLiveSession(session.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-navy hover:border-rose-400 cursor-pointer"
                  >
                    <StopCircle className="h-3.5 w-3.5 text-rose-500" />
                    <span>End Class</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${session.title}`}
                    onClick={() => void deleteSession(session.id)}
                    className="rounded p-1.5 text-rose-500 hover:bg-rose-100 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  )
}
