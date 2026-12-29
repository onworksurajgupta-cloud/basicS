import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  Radio,
  Video,
  Monitor,
  MonitorOff,
  VideoOff,
  ExternalLink,
  CheckCircle2,
  Trash2,
  Sparkles,
  StopCircle,
  Square,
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
  const [embeddedRoomId, setEmbeddedRoomId] = useState<string | null>(null)

  // Live Studio (Share Screen + Camera preview)
  const [studioMode, setStudioMode] = useState<'none' | 'screen' | 'camera'>('none')
  const [studioError, setStudioError] = useState('')
  const studioVideoRef = useRef<HTMLVideoElement>(null)
  const studioStreamRef = useRef<MediaStream | null>(null)

  const stopStudio = useCallback(() => {
    if (studioStreamRef.current) {
      studioStreamRef.current.getTracks().forEach(t => t.stop())
      studioStreamRef.current = null
    }
    if (studioVideoRef.current) {
      studioVideoRef.current.srcObject = null
    }
    setStudioMode('none')
  }, [])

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

  useEffect(() => {
    return () => stopStudio()
  }, [stopStudio])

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

  const startStudioSource = async (mode: 'screen' | 'camera') => {
    setStudioError('')
    stopStudio()
    if (!navigator.mediaDevices) {
      setStudioError('Media devices are not supported in this browser.')
      return
    }
    try {
      let stream: MediaStream
      if (mode === 'screen') {
        if (typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
          setStudioError('Screen sharing is not supported in this browser.')
          return
        }
        stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      } else {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
      }
      studioStreamRef.current = stream
      if (studioVideoRef.current) {
        studioVideoRef.current.srcObject = stream
        void studioVideoRef.current.play()
      }
      setStudioMode(mode)

      const track = stream.getVideoTracks()[0]
      if (track) {
        track.onended = () => stopStudio()
      }
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Could not start screen/camera share.')
    }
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
    const newId = `live-${crypto.randomUUID()}`
    const { error } = await supabase.from('online_classes').insert({
      id: newId,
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
    setEmbeddedRoomId(newId)
    setMessage('You are LIVE now! Open the room below to share your screen & camera with students.')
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
    if (embeddedRoomId === id) setEmbeddedRoomId(null)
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
    if (embeddedRoomId === id) setEmbeddedRoomId(null)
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
          Start a live class, share your screen or camera, and let enrolled students join immediately.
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
              Live Video Room Link (auto-created if blank)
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
            placeholder="https://meet.google.com/... or leave blank for Instant Room"
            value={meetUrl}
            onChange={e => setMeetUrl(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-navy focus:border-teal focus:outline-none dark:border-navy-light dark:bg-navy dark:text-canvas"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
          >
            <Radio className="h-4 w-4" />
            <span>{busy ? 'Starting…' : 'Go Live Now'}</span>
          </button>

          <Link
            to="/record-lecture"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-navy hover:border-teal dark:border-navy-light dark:text-canvas"
          >
            <Video className="h-4 w-4 text-teal" />
            <span>Record &amp; Post Lecture</span>
          </Link>
        </div>
      </form>

      {/* Studio: Share Screen / Camera Preview */}
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-navy-light dark:bg-navy-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-navy dark:text-canvas">Screen Share &amp; Camera Preview</h2>
            <p className="text-xs text-slate-500">Test your screen share or camera before/during class.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {studioMode !== 'screen' ? (
              <button
                type="button"
                onClick={() => void startStudioSource('screen')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-dark cursor-pointer"
              >
                <Monitor className="h-3.5 w-3.5" /> Share Screen
              </button>
            ) : (
              <button
                type="button"
                onClick={stopStudio}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <MonitorOff className="h-3.5 w-3.5" /> Stop Screen Share
              </button>
            )}

            {studioMode !== 'camera' ? (
              <button
                type="button"
                onClick={() => void startStudioSource('camera')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-navy hover:border-teal dark:border-navy-light dark:text-canvas cursor-pointer"
              >
                <Video className="h-3.5 w-3.5 text-teal" /> Test Camera
              </button>
            ) : (
              <button
                type="button"
                onClick={stopStudio}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <VideoOff className="h-3.5 w-3.5" /> Stop Camera
              </button>
            )}
          </div>
        </div>

        {studioError && (
          <p className="text-xs text-rose-600">{studioError}</p>
        )}

        {studioMode !== 'none' && (
          <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black">
            <video ref={studioVideoRef} muted playsInline className="h-full w-full object-contain" />
            <span className="absolute top-3 left-3 rounded-full bg-teal px-2.5 py-0.5 text-[11px] font-bold text-white">
              {studioMode === 'screen' ? 'Sharing Screen Preview' : 'Camera Preview'}
            </span>
          </div>
        )}
      </section>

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
          <div className="space-y-4">
            {activeLive.map(session => (
              <div
                key={session.id}
                className="space-y-3 rounded-xl border border-rose-200 bg-rose-50/40 p-4 dark:border-rose-900/40 dark:bg-rose-950/10"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
                      <>
                        <a
                          href={session.google_meet_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`${BUTTON_STYLES.primary} px-3.5 py-2 text-xs gap-1.5`}
                        >
                          <Monitor className="h-3.5 w-3.5" />
                          <span>Open Live Room</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                        <button
                          type="button"
                          onClick={() => setEmbeddedRoomId(prev => (prev === session.id ? null : session.id))}
                          className="inline-flex items-center gap-1 rounded-lg border border-teal/40 bg-white px-3 py-2 text-xs font-bold text-teal hover:bg-teal/5 cursor-pointer"
                        >
                          {embeddedRoomId === session.id ? <Square className="h-3 w-3" /> : <Video className="h-3.5 w-3.5" />}
                          <span>{embeddedRoomId === session.id ? 'Hide Room' : 'Embed Here'}</span>
                        </button>
                      </>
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

                {embeddedRoomId === session.id && session.google_meet_url && (
                  <div className="space-y-1.5">
                    <iframe
                      src={session.google_meet_url}
                      title={session.title}
                      allow="camera; microphone; display-capture; fullscreen; clipboard-write"
                      className="h-[460px] w-full rounded-xl border border-slate-200 bg-black"
                    />
                    <p className="text-[11px] text-slate-500">
                      Use the room&apos;s toolbar to share your screen &amp; camera. If the host site blocks embedding, use <strong>Open Live Room</strong>.
                    </p>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  )
}
