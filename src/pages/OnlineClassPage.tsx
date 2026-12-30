import { useEffect, useState, useCallback, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Calendar, Clock, ExternalLink, Video, CheckCircle2, Radio, Play, X, BookOpen } from 'lucide-react'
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

type LectureTimestampMap = Record<string, string | null>

export function OnlineClassPage() {
  const { role, user, isAuthenticated, isAdminAccount, enrollments, catalogCourses } = useDashboard()
  const isAdminView = role === 'admin'

  const [activeTab, setActiveTab] = useState<'history' | 'recordings'>('history')
  const [courseFilter, setCourseFilter] = useState<string>('all')

  const [classes, setClasses] = useState<ClassRow[]>([])
  const [lectureCreatedMap, setLectureCreatedMap] = useState<LectureTimestampMap>({})
  const [attendedIds, setAttendedIds] = useState<Set<string>>(new Set())
  const [watchedIds, setWatchedIds] = useState<Set<string>>(new Set())
  const [activeVideo, setActiveVideo] = useState<{ title: string; subtitle: string; url: string } | null>(null)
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
      const [classResult, lectureResult] = await Promise.all([
        supabase.from('online_classes').select('id,course_id,title,subject,subject_code,instructor,class_date,class_time,status,google_meet_url,description').order('created_at', { ascending: false }),
        supabase.from('lectures').select('id,created_at').not('video_url', 'is', null),
      ])
      if (!active) return
      setClasses((classResult.data || []) as ClassRow[])
      const tsMap: LectureTimestampMap = {}
      for (const row of (lectureResult.data || []) as { id: string; created_at?: string | null }[]) {
        tsMap[row.id] = row.created_at || null
      }
      setLectureCreatedMap(tsMap)
      await loadActivity()
      setLoading(false)
    })()
    return () => { active = false }
  }, [loadActivity])

  const enrolledCourseSet = useMemo(() => new Set(enrollments.map(e => e.courseId)), [enrollments])

  // Build clearly structured Recorded Lectures list: Course -> Unit / Chapter -> Lecture
  const recordedItems = useMemo(() => {
    const items: {
      id: string
      courseId: string
      courseCode: string
      courseName: string
      unitNumber: number
      unitTitle: string
      lectureNumber: number
      title: string
      duration: string
      videoUrl: string
      createdAt: string | null
    }[] = []

    for (const course of catalogCourses) {
      if (!isAdminView && !enrolledCourseSet.has(course.id)) continue
      if (courseFilter !== 'all' && course.id !== courseFilter) continue
      for (const unit of course.units) {
        for (const lec of unit.lectures) {
          if (!lec.videoUrl) continue
          items.push({
            id: lec.id,
            courseId: course.id,
            courseCode: course.code,
            courseName: course.name,
            unitNumber: unit.unitNumber,
            unitTitle: unit.title,
            lectureNumber: lec.lectureNumber,
            title: lec.title,
            duration: lec.duration || 'Recorded',
            videoUrl: lec.videoUrl,
            createdAt: lectureCreatedMap[lec.id] || null,
          })
        }
      }
    }
    return items
  }, [catalogCourses, courseFilter, enrolledCourseSet, isAdminView, lectureCreatedMap])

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

  const openRecording = async (item: (typeof recordedItems)[number]) => {
    setVideoError('')
    if (isAuthenticated && !isAdminAccount) {
      setWatchedIds(prev => new Set(prev).add(item.id))
      await recordClassActivity({
        studentId: user.id,
        activityType: 'recording',
        targetId: item.id,
        targetTitle: item.title,
        attended: true,
        progressPercent: 100,
      })
    }

    if (/^https?:\/\//i.test(item.videoUrl)) {
      window.open(item.videoUrl, '_blank', 'noopener,noreferrer')
      return
    }

    if (!supabase) {
      setVideoError('Connect Supabase to play recorded lectures.')
      return
    }

    const { data, error } = await supabase.storage
      .from('recorded-lectures')
      .createSignedUrl(item.videoUrl, 60 * 60)

    if (error || !data?.signedUrl) {
      setVideoError(error?.message || 'Could not open this recording. Enroll in the course first.')
      return
    }

    setActiveVideo({
      title: `Lecture ${item.lectureNumber}: ${item.title}`,
      subtitle: `${item.courseCode} · Unit ${item.unitNumber}: ${item.unitTitle}`,
      url: data.signedUrl,
    })
  }

  const visibleCoursesForFilter = useMemo(
    () => (isAdminView ? catalogCourses : catalogCourses.filter(c => enrolledCourseSet.has(c.id))),
    [catalogCourses, enrolledCourseSet, isAdminView],
  )

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-10 sm:px-6">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold text-navy dark:text-canvas sm:text-3xl">
            {isAdminView ? 'Class History & Recordings' : 'Live Classes & Recordings'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            View live &amp; past class history separately from course-wise recorded lectures.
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

      {/* Clean Tabs: Class History vs Recorded Lectures */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3 dark:border-navy-light/40">
        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold cursor-pointer ${
            activeTab === 'history'
              ? 'bg-teal text-white'
              : 'bg-slate-100 text-slate-600 hover:text-navy dark:bg-navy-card dark:text-slate-300'
          }`}
        >
          <Clock className="h-3.5 w-3.5" />
          <span>Class History ({classes.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('recordings')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold cursor-pointer ${
            activeTab === 'recordings'
              ? 'bg-teal text-white'
              : 'bg-slate-100 text-slate-600 hover:text-navy dark:bg-navy-card dark:text-slate-300'
          }`}
        >
          <Video className="h-3.5 w-3.5" />
          <span>Recorded Lectures ({recordedItems.length})</span>
        </button>
      </div>

      {videoError && (
        <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
          {videoError}
        </div>
      )}

      {/* TAB 1: PURE CLASS HISTORY (NO RECORDINGS MIXED IN) */}
      {activeTab === 'history' && (
        <section className="space-y-3">
          {classes.length ? (
            classes.map(cls => {
              const attended = attendedIds.has(cls.id)
              const isLive = cls.status === 'Live Now'
              const isEnrolled = !cls.course_id || enrolledCourseSet.has(cls.course_id)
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
                      <span className="text-slate-400">&bull;</span>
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
                    <h2 className="text-base font-bold text-navy dark:text-canvas">{cls.title}</h2>
                    {cls.description && <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">{cls.description}</p>}
                    <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-500">
                      <span className="flex items-center gap-1"><Calendar className="h-3.5 w-3.5 text-teal" />{cls.class_date}</span>
                      <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5 text-teal" />{cls.class_time}</span>
                      <span>Instructor: {cls.instructor}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                    {isLive && cls.google_meet_url && (
                      cls.google_meet_url.startsWith('/live/') ? (
                        isAdminView || isEnrolled ? (
                          <Link
                            to={cls.google_meet_url}
                            onClick={() => void markAttended(cls)}
                            className="bg-rose-600 text-white hover:bg-rose-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap px-4 py-2.5 text-xs font-semibold"
                          >
                            <Radio className="h-4 w-4" />Join Live on basicS
                          </Link>
                        ) : (
                          <Link
                            to={`/courses/${cls.course_id}`}
                            className={`${BUTTON_STYLES.secondary} inline-flex items-center gap-1.5 whitespace-nowrap px-4 py-2.5 text-xs font-semibold`}
                          >
                            Enroll in {cls.subject_code} to Join
                          </Link>
                        )
                      ) : (
                        <a
                          href={cls.google_meet_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => void markAttended(cls)}
                          className="bg-rose-600 text-white hover:bg-rose-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap px-4 py-2.5 text-xs font-semibold"
                        >
                          <Video className="h-4 w-4" />Join Live Class<ExternalLink className="h-3 w-3" />
                        </a>
                      )
                    )}
                    {isLive && isAuthenticated && !isAdminAccount && !attended && (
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
            })
          ) : !loading && (
            <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-navy-light">
              No live or past class sessions yet.
            </p>
          )}
        </section>
      )}

      {/* TAB 2: RECORDED LECTURES LABELED BY COURSE -> UNIT / CHAPTER -> LECTURE */}
      {activeTab === 'recordings' && (
        <section className="space-y-4">
          {visibleCoursesForFilter.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                Organized by Course, Unit / Chapter, and Lecture number.
              </p>
              <select
                value={courseFilter}
                onChange={e => setCourseFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-navy dark:border-navy-light dark:bg-navy-card dark:text-canvas"
              >
                <option value="all">All Courses</option>
                {visibleCoursesForFilter.map(c => (
                  <option key={c.id} value={c.id}>{c.code} · {c.name}</option>
                ))}
              </select>
            </div>
          )}

          {recordedItems.length ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {recordedItems.map(item => {
                const watched = watchedIds.has(item.id)
                return (
                  <article key={item.id} className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-navy-light/60 dark:bg-navy-card">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="rounded-md bg-teal/15 px-2 py-0.5 font-bold text-teal">
                          {item.courseCode}
                        </span>
                        <span className="font-semibold text-slate-500 truncate">
                          Unit {item.unitNumber}: {item.unitTitle}
                        </span>
                        {watched && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="h-3 w-3" /> Watched
                          </span>
                        )}
                      </div>

                      <h2 className="text-sm font-bold text-navy dark:text-canvas">
                        Lecture {item.lectureNumber}: {item.title}
                      </h2>

                      <p className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2">
                        <span className="inline-flex items-center gap-1">
                          <BookOpen className="h-3 w-3 text-teal" /> {item.courseName}
                        </span>
                        <span>&bull; {item.duration}</span>
                        {item.createdAt && <span>&bull; {formatUploadDateTime(item.createdAt)}</span>}
                      </p>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-navy-light/30">
                      <Link to={`/courses/${item.courseId}`} className="text-xs font-semibold text-teal hover:underline">
                        Open Course &rarr;
                      </Link>
                      <button
                        type="button"
                        onClick={() => void openRecording(item)}
                        className={`${BUTTON_STYLES.primary} px-3.5 py-2 text-xs gap-1.5`}
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>Watch</span>
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          ) : !loading && (
            <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-navy-light">
              {isAdminView
                ? 'No recorded lectures posted yet. Record inside a Live class or from Record a Lecture.'
                : 'No recorded lectures available in your enrolled courses yet.'}
            </p>
          )}
        </section>
      )}

      {activeVideo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-4xl rounded-2xl bg-navy-dark p-4 text-white shadow-2xl space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-teal">{activeVideo.subtitle}</p>
                <h2 className="text-sm font-bold truncate">{activeVideo.title}</h2>
              </div>
              <button
                type="button"
                aria-label="Close video"
                onClick={() => setActiveVideo(null)}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <video controls autoPlay src={activeVideo.url} className="aspect-video w-full rounded-xl bg-black" />
          </div>
        </div>
      )}
    </div>
  )
}
