import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Radio, Calendar, Clock, StopCircle, Trash2, Plus, ArrowRight, CheckCircle2 } from 'lucide-react'
import { useDashboard } from '../context/DashboardContext'
import { supabase } from '../services/supabaseClient'
import { BUTTON_STYLES } from '../theme/tokens'

type ClassRow = {
  id: string
  course_id: string | null
  title: string
  subject: string
  subject_code: string
  class_date: string
  class_time: string
  status: 'Live Now' | 'Scheduled' | 'Completed'
  google_meet_url: string | null
}

function getTodayIso(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function formatTime12(time24: string): string {
  const [hStr, mStr] = time24.split(':')
  const h = Number(hStr)
  if (!Number.isFinite(h)) return time24
  const suffix = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${mStr || '00'} ${suffix}`
}

export function GoLivePage() {
  const { isAuthenticated, role, authLoading, user, catalogCourses, refreshLiveClasses } = useDashboard()
  const navigate = useNavigate()

  const [mode, setMode] = useState<'instant' | 'scheduled'>('instant')
  const [courseId, setCourseId] = useState('')
  const [title, setTitle] = useState('')
  const [scheduleDate, setScheduleDate] = useState(getTodayIso)
  const [scheduleTime, setScheduleTime] = useState('17:00')
  const [sessions, setSessions] = useState<ClassRow[]>([])
  const [busy, setBusy] = useState(false)
  const [statusMsg, setStatusMsg] = useState('')
  const [errorMsg, setErrorMsg] = useState('')

  const loadSessions = useCallback(async () => {
    if (!supabase) return
    const { data, error } = await supabase
      .from('online_classes')
      .select('id,course_id,title,subject,subject_code,class_date,class_time,status,google_meet_url')
      .in('status', ['Live Now', 'Scheduled'])
      .order('class_date', { ascending: true })
    if (error) setErrorMsg(error.message)
    if (data) setSessions(data as ClassRow[])
  }, [])

  useEffect(() => {
    void loadSessions()
  }, [loadSessions])

  if (authLoading) return <div className="p-8 text-slate-500">Loading…</div>
  if (!isAuthenticated || role !== 'admin') {
    return (
      <section className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-navy-light dark:bg-navy-card">
        <h1 className="text-xl font-bold text-navy dark:text-canvas">Admin access required</h1>
        <p className="mt-2 text-sm text-slate-500">Sign in as administrator to start or schedule a live class.</p>
        <Link className="mt-4 inline-block rounded-lg bg-teal px-4 py-2 text-sm font-bold text-white" to="/admin/login">
          Admin sign in
        </Link>
      </section>
    )
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!supabase) {
      setErrorMsg('Connect Supabase before going live.')
      return
    }
    const selectedCourse = catalogCourses.find(c => c.id === courseId)
    if (!selectedCourse || !title.trim()) {
      setErrorMsg('Choose a course and enter a live lecture title.')
      return
    }

    const now = new Date()
    const isInstant = mode === 'instant'
    const newId = `${isInstant ? 'live' : 'sched'}-${crypto.randomUUID()}`
    const roomPath = `/live/${newId}`

    setBusy(true)
    setErrorMsg('')
    setStatusMsg('')

    const { error } = await supabase.from('online_classes').insert({
      id: newId,
      course_id: selectedCourse.id,
      title: title.trim(),
      subject: selectedCourse.name,
      subject_code: selectedCourse.code,
      instructor: user.name || 'Instructor',
      class_date: isInstant ? getTodayIso() : scheduleDate,
      class_time: isInstant
        ? `Started ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
        : formatTime12(scheduleTime),
      status: isInstant ? 'Live Now' : 'Scheduled',
      google_meet_url: roomPath,
    })

    setBusy(false)
    if (error) {
      setErrorMsg(error.message)
      return
    }

    await refreshLiveClasses()

    if (isInstant) {
      navigate(roomPath)
      return
    }

    setTitle('')
    setStatusMsg(
      `Scheduled "${title.trim()}" for ${selectedCourse.code} on ${scheduleDate} at ${formatTime12(scheduleTime)}. Enrolled students see it on their Calendar & Course page.`,
    )
    await loadSessions()
  }

  const startScheduledNow = async (session: ClassRow) => {
    if (!supabase) return
    const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    const roomPath = session.google_meet_url?.startsWith('/live/') ? session.google_meet_url : `/live/${session.id}`
    const { error } = await supabase
      .from('online_classes')
      .update({
        status: 'Live Now',
        class_date: getTodayIso(),
        class_time: `Started ${nowLabel}`,
        google_meet_url: roomPath,
      })
      .eq('id', session.id)

    if (error) {
      setErrorMsg(error.message)
      return
    }
    await refreshLiveClasses()
    navigate(roomPath)
  }

  const endLiveSession = async (id: string) => {
    if (!supabase) return
    const { error } = await supabase.from('online_classes').update({ status: 'Completed' }).eq('id', id)
    if (error) {
      setErrorMsg(error.message)
      return
    }
    await refreshLiveClasses()
    await loadSessions()
  }

  const deleteSession = async (id: string) => {
    if (!supabase) return
    const { error } = await supabase.from('online_classes').delete().eq('id', id)
    if (error) {
      setErrorMsg(error.message)
      return
    }
    await refreshLiveClasses()
    await loadSessions()
  }

  const todayIso = getTodayIso()
  const activeSessions = sessions.filter(s => s.status === 'Live Now')
  const scheduledSessions = sessions.filter(s => s.status === 'Scheduled')

  return (
    <main className="mx-auto max-w-xl space-y-6 px-4 py-10 sm:px-6">
      <header className="space-y-1">
        <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-rose-500">
          <Radio className="h-3.5 w-3.5" /> Live on basicS
        </p>
        <h1 className="text-2xl font-bold text-navy dark:text-canvas sm:text-3xl">Go Live</h1>
        <p className="text-sm text-slate-500">
          Start an instant live class right now, or schedule one for your course calendar.
        </p>
      </header>

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800">
          {errorMsg}
        </div>
      )}

      {statusMsg && (
        <div role="status" className="flex items-start gap-2 rounded-xl border border-teal/30 bg-teal/10 p-3.5 text-xs font-semibold text-navy dark:text-canvas">
          <CheckCircle2 className="h-4 w-4 text-teal shrink-0 mt-0.5" />
          <span>{statusMsg}</span>
        </div>
      )}

      {catalogCourses.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-amber-300 bg-amber-50 p-6 text-center space-y-3">
          <p className="text-sm font-semibold text-amber-900">
            Create a course first so you can go live inside it.
          </p>
          <Link to="/admin?tab=courses" className={`${BUTTON_STYLES.primary} px-4 py-2 text-xs gap-1.5`}>
            <Plus className="h-3.5 w-3.5" /> Add a Course
          </Link>
        </section>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-navy-light dark:bg-navy-card">
          {/* Instant vs Scheduled Mode Switcher */}
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 dark:bg-navy">
            <button
              type="button"
              onClick={() => setMode('instant')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-colors cursor-pointer ${
                mode === 'instant'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-navy dark:text-slate-300'
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              <span>Instant Go Live</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('scheduled')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-colors cursor-pointer ${
                mode === 'scheduled'
                  ? 'bg-teal text-white shadow-xs'
                  : 'text-slate-600 hover:text-navy dark:text-slate-300'
              }`}
            >
              <Calendar className="h-3.5 w-3.5" />
              <span>Schedule for Later</span>
            </button>
          </div>

          <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
            Course *
            <select
              required
              value={courseId}
              onChange={e => setCourseId(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-navy focus:border-teal focus:outline-none dark:border-navy-light dark:bg-navy dark:text-canvas"
            >
              <option value="">Select course…</option>
              {catalogCourses.map(c => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
            Live Lecture Title *
            <input
              type="text"
              required
              placeholder="e.g. Unit 1 Live Class & Doubts"
              value={title}
              onChange={e => setTitle(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-navy focus:border-teal focus:outline-none dark:border-navy-light dark:bg-navy dark:text-canvas"
            />
          </label>

          {mode === 'scheduled' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                Date *
                <input
                  type="date"
                  required
                  min={todayIso}
                  value={scheduleDate}
                  onChange={e => setScheduleDate(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-navy focus:border-teal focus:outline-none dark:border-navy-light dark:bg-navy dark:text-canvas"
                />
              </label>

              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                Start Time *
                <input
                  type="time"
                  required
                  value={scheduleTime}
                  onChange={e => setScheduleTime(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-navy focus:border-teal focus:outline-none dark:border-navy-light dark:bg-navy dark:text-canvas"
                />
              </label>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className={`w-full inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-bold text-white disabled:opacity-50 cursor-pointer ${
              mode === 'instant' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-teal hover:bg-teal-dark'
            }`}
          >
            {mode === 'instant' ? <Radio className="h-4 w-4" /> : <Calendar className="h-4 w-4" />}
            <span>
              {busy
                ? mode === 'instant'
                  ? 'Starting Live Classroom…'
                  : 'Scheduling Class…'
                : mode === 'instant'
                  ? 'Go Live Now'
                  : 'Schedule Live Class'}
            </span>
          </button>
        </form>
      )}

      {activeSessions.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-navy-light dark:bg-navy-card">
          <h2 className="text-xs font-bold uppercase tracking-wider text-rose-500">
            Currently Live ({activeSessions.length})
          </h2>
          <div className="space-y-2.5">
            {activeSessions.map(session => (
              <div
                key={session.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/40 p-3.5 dark:border-rose-900/40 dark:bg-rose-950/10"
              >
                <div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">LIVE</span>
                    <span className="font-bold text-teal">{session.subject_code}</span>
                    <span className="text-slate-400">{session.class_time}</span>
                  </div>
                  <div className="mt-1 text-sm font-bold text-navy dark:text-canvas">{session.title}</div>
                </div>

                <div className="flex items-center gap-2">
                  <Link
                    to={session.google_meet_url?.startsWith('/live/') ? session.google_meet_url : `/live/${session.id}`}
                    className={`${BUTTON_STYLES.primary} px-3 py-1.5 text-xs gap-1`}
                  >
                    <span>Open Room</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => void endLiveSession(session.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-navy hover:border-rose-400 cursor-pointer"
                  >
                    <StopCircle className="h-3.5 w-3.5 text-rose-500" />
                    <span>End</span>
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
        </section>
      )}

      {scheduledSessions.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-navy-light dark:bg-navy-card">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Scheduled Classes ({scheduledSessions.length})
            </h2>
            <Link to="/calendar" className="text-xs font-semibold text-teal hover:underline">
              Open Calendar &rarr;
            </Link>
          </div>
          <div className="space-y-2.5">
            {scheduledSessions.map(session => {
              const isToday = session.class_date === todayIso
              return (
                <div
                  key={session.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 dark:border-navy-light/50 dark:bg-navy"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-bold text-teal">{session.subject_code}</span>
                      {isToday && (
                        <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-300">
                          Today
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 text-slate-400">
                        <Calendar className="h-3 w-3" /> {session.class_date}
                      </span>
                      <span className="inline-flex items-center gap-1 text-slate-400">
                        <Clock className="h-3 w-3" /> {session.class_time}
                      </span>
                    </div>
                    <div className="mt-1 text-sm font-bold text-navy dark:text-canvas">{session.title}</div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void startScheduledNow(session)}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700 cursor-pointer"
                    >
                      <Radio className="h-3.5 w-3.5" />
                      <span>Go Live Now</span>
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
              )
            })}
          </div>
        </section>
      )}
    </main>
  )
}
