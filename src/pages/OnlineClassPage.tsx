import { useEffect, useState, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { Calendar, Clock, ExternalLink, Video, CheckCircle2, Radio, Play, X } from 'lucide-react'
import { BUTTON_STYLES } from '../theme/tokens'
import { supabase, recordClassActivity } from '../services/supabaseClient'
import { useDashboard } from '../context/DashboardContext'
import { formatUploadDateTime } from '../services/performanceService'

type ClassRow = {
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
  description: string | null
}
type RecordingRow = {
  id: string
  title: string
  duration: string | null
  video_url: string | null
  created_at?: string | null
}

export function OnlineClassPage() {
  const { role, user, isAuthenticated, isAdminAccount, enrollments } = useDashboard()
  const isAdminView = role === 'admin'
  const [classes, setClasses] = useState<ClassRow[]>([])
  const [recordings, setRecordings] = useState<RecordingRow[]>([])
  const [attendedIds, setAttendedIds] = useState<Set<string>>(new Set())
  const [watchedIds, setWatchedIds] = useState<Set<string>>(new Set())
  const [activeVideo, setActiveVideo] = useState<{ title: string; url: string } | null>(null)
  const [videoError, setVideoError] = useState('')
  const [loading, setLoading] = useState(true)

  const loadActivity = useCallback(async () => {
    if (!supabase || !isAuthenticated) return
    const { data, error } = await supabase
      .from('class_activity')
      .select('activity_type, target_id, attended')
      .eq('student_id', user.id)
    if (error || !data) return
    const live = new Set<string>()
    const rec = new Set<string>()
    for (const row of data as { activity_type: string; target_id: string; attended: boolean }[]) {
      if (row.activity_type === 'live_class' && row.attended) live.add(row.target_id)
      if (row.activity_type === 'recording' && row.attended) rec.add(row.target_id)
    }
    setAttendedIds(live)
    setWatchedIds(rec)
  }, [isAuthenticated, user.id])

  useEffect(() => {
    if (!supabase) { setLoading(false); return }
    let active = true
    void (async () => {
      const [classResult, recordingResult] = await Promise.all([
        supabase.from('online_classes').select('id,course_id,title,subject,subject_code,instructor,class_date,class_time,status,google_meet_url,description').order('class_date', { ascending: false }),
        supabase.from('lectures').select('id,title,duration,video_url,created_at').not('video_url', 'is', null).order('created_at', { ascending: false }),
      ])
      if (!active) return
      setClasses((classResult.data || []) as ClassRow[])
      setRecordings((recordingResult.data || []) as RecordingRow[])
      await loadActivity()
      setLoading(false)
    })()
    return () => { active = false }
  }, [loadActivity])

  const markAttended = async (cls: ClassRow) => {
    if (!isAuthenticated || isAdminAccount) return
    setAttendedIds(prev => new Set(prev).add(cls.id))
    await recordClassActivity({
      studentId: user.id,
      activityType: 'live_class',
      targetId: cls.id,
      targetTitle: cls.title,
      attended: true,
      progressPercent: 100,
    })
  }

  const markWatched = async (rec: RecordingRow) => {
    if (!isAuthenticated || isAdminAccount) return
    setWatchedIds(prev => new Set(prev).add(rec.id))
    await recordClassActivity({
      studentId: user.id,
      activityType: 'recording',
      targetId: rec.id,
      targetTitle: rec.title,
      attended: true,
      progressPercent: 100,
    })
  }

  const openRecording = async (rec: RecordingRow) => {
    if (!rec.video_url) return
    setVideoError('')
    await markWatched(rec)

    if (/^https?:\/\//i.test(rec.video_url)) {
      window.open(rec.video_url, '_blank', 'noopener,noreferrer')
      return
    }

    if (!supabase) {
      setVideoError('Connect Supabase to play recorded lectures.')
      return
    }

    const { data, error } = await supabase.storage
      .from('recorded-lectures')
      .createSignedUrl(rec.video_url, 60 * 60)

    if (error || !data?.signedUrl) {
      setVideoError(error?.message || 'Could not open this recording. Enroll in the course first.')
      return
    }

    setActiveVideo({ title: rec.title, url: data.signedUrl })
  }

  return (
    <div className="mx-auto max-w-5xl space-y-10 px-4 py-10 sm:px-6">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold text-navy dark:text-canvas sm:text-3xl">{isAdminView ? 'History' : 'Live & Recorded Classes'}</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {isAdminView
              ? 'Review live class history and recorded lectures posted to courses.'
              : 'Join active live sessions and watch recorded lectures.'}
          </p>
        </div>
        {isAdminView && (
          <div className="flex flex-wrap gap-2 self-start sm:self-auto">
            <Link to="/go-live" className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700">
              <Radio className="h-3.5 w-3.5" /> Go Live
            </Link>
            <Link to="/record-lecture" className={`${BUTTON_STYLES.primary} px-3.5 py-2 text-xs gap-1.5`}>
              <Video className="h-3.5 w-3.5" /> Record a Lecture
            </Link>
          </div>
        )}
      </header>

      {videoError && (
        <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
          {videoError}
        </div>
      )}

      <section className="space-y-4">
        <h2 className="border-b border-slate-200 pb-2 text-base font-bold text-navy dark:border-navy-light/40 dark:text-canvas">
          Live &amp; Past Sessions
        </h2>
        {classes.length ? (
          <div className="space-y-3">
            {classes.map(cls => {
              const attended = attendedIds.has(cls.id)
              const isLive = cls.status === 'Live Now'
              return (
                <article
                  key={cls.id}
                  className={`flex flex-col justify-between gap-4 rounded-xl border p-5 sm:flex-row sm:items-center ${
                    isLive
                      ? 'border-rose-300 bg-rose-50/40 dark:border-rose-900/50 dark:bg-rose-950/10'
                      : 'border-slate-200 bg-white dark:border-navy-light/60 dark:bg-navy-card'
                  }`}
                >
                  <div className="max-w-2xl space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-teal">{cls.subject_code}</span>
                      <span className="text-slate-400">•</span>
                      <span className="text-xs text-slate-500">{cls.subject}</span>
                      <span
                        className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          isLive
                            ? 'bg-rose-600 text-white'
                            : 'bg-slate-100 text-slate-600 dark:bg-navy-light/40 dark:text-slate-300'
                        }`}
                      >
                        {cls.status}
                      </span>
                      {attended && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-teal/15 px-2 py-0.5 text-[10px] font-bold text-teal">
                          <CheckCircle2 className="h-3 w-3" /> Attended
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-bold text-navy dark:text-canvas">{cls.title}</h3>
                    {cls.description && <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">{cls.description}</p>}
                    <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-500">
                      <span className="flex items-center gap-1"><Calendar className="h-3.5 w-3.5 text-teal" />{cls.class_date}</span>
                      <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5 text-teal" />{cls.class_time}</span>
                      <span>Instructor: {cls.instructor}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                    {cls.google_meet_url && cls.google_meet_url.startsWith('/live/') ? (
                      isAdminView || !cls.course_id || enrollments.some(e => e.courseId === cls.course_id) ? (
                        <Link
                          to={cls.google_meet_url}
                          onClick={() => void markAttended(cls)}
                          className={`${isLive ? 'bg-rose-600 text-white hover:bg-rose-700 rounded-lg' : BUTTON_STYLES.secondary} inline-flex items-center gap-1.5 whitespace-nowrap px-4 py-2.5 text-xs font-semibold`}
                        >
                          <Radio className="h-4 w-4" />{isLive ? 'Join Live on basicS' : 'Open Room'}
                        </Link>
                      ) : (
                        <Link
                          to={`/courses/${cls.course_id}`}
                          className={`${BUTTON_STYLES.secondary} inline-flex items-center gap-1.5 whitespace-nowrap px-4 py-2.5 text-xs font-semibold`}
                        >
                          Enroll in {cls.subject_code} to Join
                        </Link>
                      )
                    ) : cls.google_meet_url && (
                      <a
                        href={cls.google_meet_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => void markAttended(cls)}
                        className={`${isLive ? 'bg-rose-600 text-white hover:bg-rose-700 rounded-lg' : BUTTON_STYLES.secondary} inline-flex items-center gap-1.5 whitespace-nowrap px-4 py-2.5 text-xs font-semibold`}
                      >
                        <Video className="h-4 w-4" />{isLive ? 'Join Live Class' : 'Open Link'}<ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    {isAuthenticated && !isAdminAccount && !attended && (
                      <button
                        type="button"
                        onClick={() => void markAttended(cls)}
                        className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-teal hover:border-teal cursor-pointer"
                      >
                        Mark Attended
                      </button>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        ) : !loading && (
          <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-navy-light">
            No live or past sessions yet.
          </p>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="border-b border-slate-200 pb-2 text-base font-bold text-navy dark:border-navy-light/40 dark:text-canvas">Recorded Lectures</h2>
        {recordings.length ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {recordings.map(recording => {
              const watched = watchedIds.has(recording.id)
              return (
                <article key={recording.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-navy-light/60 dark:bg-navy-card">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-navy dark:text-canvas truncate">{recording.title}</h3>
                      {watched && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-teal/15 px-2 py-0.5 text-[10px] font-bold text-teal">
                          <CheckCircle2 className="h-3 w-3" /> Watched
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {recording.duration || 'Recorded lecture'}
                      {recording.created_at ? ` • Uploaded: ${formatUploadDateTime(recording.created_at)}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {recording.video_url && (
                      <button
                        type="button"
                        onClick={() => void openRecording(recording)}
                        className="inline-flex items-center gap-1 rounded-lg bg-teal px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-dark cursor-pointer"
                      >
                        <Play className="h-3 w-3" /> Watch
                      </button>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        ) : !loading && (
          <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-navy-light">
            No recorded lectures yet.
          </p>
        )}
      </section>

      {/* Inline Recorded Lecture Video Modal */}
      {activeVideo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setActiveVideo(null)}
        >
          <div
            className="w-full max-w-4xl rounded-2xl bg-white dark:bg-navy p-4 space-y-3 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-navy dark:text-canvas truncate">{activeVideo.title}</h3>
              <button
                type="button"
                onClick={() => setActiveVideo(null)}
                className="rounded-lg p-1 text-slate-400 hover:text-navy dark:hover:text-canvas cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <video controls autoPlay src={activeVideo.url} className="aspect-video w-full rounded-xl bg-black" />
          </div>
        </div>
      )}
    </div>
  )
}
