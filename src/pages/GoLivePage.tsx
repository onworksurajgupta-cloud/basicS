import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Radio, StopCircle, Trash2, Plus, ArrowRight } from 'lucide-react'
import { useDashboard } from '../context/DashboardContext'
import { supabase } from '../services/supabaseClient'
import { BUTTON_STYLES } from '../theme/tokens'

type ActiveClassRow = {
  id: string
  course_id: string | null
  title: string
  subject: string
  subject_code: string
  class_time: string
  status: 'Live Now' | 'Scheduled' | 'Completed'
  google_meet_url: string | null
}

export function GoLivePage() {
  const { isAuthenticated, role, authLoading, user, catalogCourses } = useDashboard()
  const navigate = useNavigate()

  const [courseId, setCourseId] = useState('')
  const [title, setTitle] = useState('')
  const [activeSessions, setActiveSessions] = useState<ActiveClassRow[]>([])
  const [busy, setBusy] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const loadActiveSessions = useCallback(async () => {
    if (!supabase) return
    const { data, error } = await supabase
      .from('online_classes')
      .select('id,course_id,title,subject,subject_code,class_time,status,google_meet_url')
      .eq('status', 'Live Now')
      .order('created_at', { ascending: false })
    if (error) setErrorMsg(error.message)
    if (data) setActiveSessions(data as ActiveClassRow[])
  }, [])

  useEffect(() => {
    void loadActiveSessions()
  }, [loadActiveSessions])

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

  const handleGoLive = async (e: FormEvent) => {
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
    const newId = `live-${crypto.randomUUID()}`
    const roomPath = `/live/${newId}`

    setBusy(true)
    setErrorMsg('')

    const { error } = await supabase.from('online_classes').insert({
      id: newId,
      course_id: selectedCourse.id,
      title: title.trim(),
      subject: selectedCourse.name,
      subject_code: selectedCourse.code,
      instructor: user.name || 'Instructor',
      class_date: now.toISOString().slice(0, 10),
      class_time: `Started ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
      status: 'Live Now',
      google_meet_url: roomPath,
    })

    setBusy(false)
    if (error) {
      setErrorMsg(error.message)
      return
    }

    navigate(roomPath)
  }

  const endLiveSession = async (id: string) => {
    if (!supabase) return
    const { error } = await supabase.from('online_classes').update({ status: 'Completed' }).eq('id', id)
    if (error) {
      setErrorMsg(error.message)
      return
    }
    await loadActiveSessions()
  }

  const deleteSession = async (id: string) => {
    if (!supabase) return
    const { error } = await supabase.from('online_classes').delete().eq('id', id)
    if (error) {
      setErrorMsg(error.message)
      return
    }
    await loadActiveSessions()
  }

  return (
    <main className="mx-auto max-w-xl space-y-6 px-4 py-10 sm:px-6">
      <header className="space-y-1">
        <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-rose-500">
          <Radio className="h-3.5 w-3.5" /> Live on basicS
        </p>
        <h1 className="text-2xl font-bold text-navy dark:text-canvas sm:text-3xl">Go Live</h1>
        <p className="text-sm text-slate-500">
          Pick the course and live lecture title. Only students enrolled in that course can join.
        </p>
      </header>

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800">
          {errorMsg}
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
        <form onSubmit={(e) => void handleGoLive(e)} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-navy-light dark:bg-navy-card">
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

          <button
            type="submit"
            disabled={busy}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 py-3 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
          >
            <Radio className="h-4 w-4" />
            <span>{busy ? 'Starting Live Classroom…' : 'Go Live'}</span>
          </button>
        </form>
      )}

      {activeSessions.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-navy-light dark:bg-navy-card">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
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
    </main>
  )
}
