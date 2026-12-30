import { useEffect, useState } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Eye,
  PlayCircle,
  ChevronRight,
  CheckCircle2,
  Sparkles,
  AlertCircle,
  Plus,
  X,
  Radio,
} from 'lucide-react'
import { useDashboard } from '../context/DashboardContext'
import { BUTTON_STYLES } from '../theme/tokens'
import { PdfStudyViewer } from '../components/PdfStudyViewer'
import { MaterialLearningOutcomeBox } from '../components/MaterialLearningOutcomeBox'
import { supabase, recordClassActivity } from '../services/supabaseClient'
import { formatUploadDateTime } from '../services/performanceService'

export function SubjectDetailPage() {
  const { subjectId } = useParams<{ subjectId: string }>()
  const {
    role,
    catalogCourses,
    enrollments,
    isAuthenticated,
    isAdminAccount,
    enrollInCourseAction,
    user,
    liveClasses,
  } = useDashboard()
  const isAdminView = role === 'admin'
  const navigate = useNavigate()

  const subject = catalogCourses.find((s) => s.id === subjectId)

  const [activeTab, setActiveTab] = useState<'units' | 'materials' | 'practice' | 'tests'>('units')
  const [expandedState, setExpandedState] = useState<{
    courseId: string
    unitId: string | null
  } | null>(null)
  const [enrolling, setEnrolling] = useState(false)
  const [enrollMessage, setEnrollMessage] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)
  const [activeMaterial, setActiveMaterial] = useState<{ id: string; title: string; url: string } | null>(null)
  const [activeLectureVideo, setActiveLectureVideo] = useState<{ title: string; url: string } | null>(null)
  const [lectureVideoError, setLectureVideoError] = useState('')
  const [materialProgress, setMaterialProgress] = useState<
    Record<
      string,
      {
        open_count: number
        total_seconds: number
        progress_percent: number
        learning_outcome?: string | null
        learning_outcome_updated_at?: string | null
      }
    >
  >({})

  const refreshMaterialProgress = async () => {
    if (!supabase || !isAuthenticated) return
    let res = await supabase
      .from('material_reading_progress')
      .select('material_id,open_count,total_seconds,progress_percent,learning_outcome,learning_outcome_updated_at')
      .eq('student_id', user.id)

    if (res.error && res.error.message.includes('learning_outcome')) {
      const fallback = await supabase
        .from('material_reading_progress')
        .select('material_id,open_count,total_seconds,progress_percent')
        .eq('student_id', user.id)
      res = fallback as typeof res
    }

    setMaterialProgress(
      Object.fromEntries(
        (res.data || []).map(row => [
          row.material_id,
          {
            open_count: row.open_count,
            total_seconds: row.total_seconds,
            progress_percent: row.progress_percent,
            learning_outcome: (row as { learning_outcome?: string | null }).learning_outcome ?? null,
            learning_outcome_updated_at: (row as { learning_outcome_updated_at?: string | null }).learning_outcome_updated_at ?? null,
          },
        ])
      )
    )
  }
  useEffect(()=>{void refreshMaterialProgress()},[user.id,isAuthenticated])

  const handleOutcomeSaved = (materialId: string, outcome: string) => {
    setMaterialProgress(prev => ({
      ...prev,
      [materialId]: {
        open_count: prev[materialId]?.open_count ?? 0,
        total_seconds: prev[materialId]?.total_seconds ?? 0,
        progress_percent: prev[materialId]?.progress_percent ?? 0,
        learning_outcome: outcome || null,
        learning_outcome_updated_at: outcome ? new Date().toISOString() : null,
      },
    }))
  }

  const expandedUnitId =
    expandedState && expandedState.courseId === subject?.id
      ? expandedState.unitId
      : (subject?.units[0]?.id ?? null)

  if (!subject) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-4">
        <h2 className="text-2xl font-bold text-navy dark:text-canvas">Subject Not Found</h2>
        <Link to="/courses" className={`${BUTTON_STYLES.primary} px-5 py-2 text-xs`}>
          Back to Courses
        </Link>
      </div>
    )
  }

  const enrollment = enrollments.find((e) => e.courseId === subject.id)
  const isEnrolled = Boolean(enrollment)
  const totalLectures = subject.units.reduce((acc, u) => acc + u.lectures.length, 0)
  const nowObj = new Date()
  const todayIso = `${nowObj.getFullYear()}-${String(nowObj.getMonth() + 1).padStart(2, '0')}-${String(nowObj.getDate()).padStart(2, '0')}`
  const courseClasses = liveClasses.filter((c) => c.courseId === subject.id)
  const liveNowClass = courseClasses.find((c) => c.status === 'Live Now') || null
  const upcomingScheduledClass = courseClasses.find((c) => c.status === 'Scheduled') || null

  const handleEnroll = async () => {
    if (isAdminAccount) return
    setEnrollMessage(null)

    if (!isAuthenticated) {
      navigate('/login', { state: { from: `/courses/${subject.id}` } })
      return
    }

    setEnrolling(true)
    const res = await enrollInCourseAction(subject.id)
    setEnrolling(false)

    if (!res.ok) {
      setEnrollMessage({
        type: 'error',
        text: res.error || 'Could not enroll in this course.',
      })
      return
    }

    setEnrollMessage({
      type: 'success',
      text: res.alreadyEnrolled
        ? `You are already enrolled in ${subject.name}.`
        : `Successfully enrolled in ${subject.name}!`,
    })
  }

  const openLectureVideo = async (lec: { id: string; title: string; videoUrl?: string }) => {
    if (!lec.videoUrl) return
    setLectureVideoError('')
    if (isAuthenticated && !isAdminAccount) {
      await recordClassActivity({
        studentId: user.id,
        activityType: 'recording',
        targetId: lec.id,
        targetTitle: lec.title,
        attended: true,
        progressPercent: 100,
      })
    }

    if (/^https?:\/\//i.test(lec.videoUrl)) {
      window.open(lec.videoUrl, '_blank', 'noopener,noreferrer')
      return
    }
    if (!supabase) return
    const { data, error } = await supabase.storage
      .from('recorded-lectures')
      .createSignedUrl(lec.videoUrl, 60 * 60)
    if (error || !data?.signedUrl) {
      setLectureVideoError(error?.message || 'Could not play this recording. Enroll in the course first.')
      return
    }
    setActiveLectureVideo({ title: lec.title, url: data.signedUrl })
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      {/* Back Link */}
      <Link
        to="/courses"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-teal cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to All Courses</span>
      </Link>

      {/* Sober Subject Header */}
      <div className="p-6 bg-white dark:bg-navy-card rounded-xl border border-slate-200 dark:border-navy-light/60 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-teal">{subject.code}</span>
              <span className="text-slate-400">&bull;</span>
              <span className="text-slate-500">{subject.level}</span>
              <span className="text-slate-400">&bull;</span>
              <span className="text-slate-500">Instructor: {subject.instructor}</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-bold text-navy dark:text-canvas">
              {subject.name}
            </h1>

            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl">
              {subject.description}
            </p>
          </div>

          <div className="shrink-0">
            {isEnrolled ? (
              <div className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal/15 text-teal border border-teal/30 text-xs font-bold">
                <CheckCircle2 className="w-4 h-4" />
                <span>Enrolled ({enrollment?.progressPercentage ?? 0}%)</span>
              </div>
            ) : !isAdminAccount ? (
              <button
                type="button"
                disabled={enrolling}
                onClick={() => void handleEnroll()}
                className={`${BUTTON_STYLES.primary} px-4 py-2.5 text-xs gap-1.5 disabled:opacity-60`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {enrolling
                    ? 'Enrolling...'
                    : isAuthenticated
                    ? 'Enroll in Course'
                    : 'Sign in to Enroll'}
                </span>
              </button>
            ) : <span className="rounded-lg bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700">Admin preview · enrollment disabled</span>}
          </div>
        </div>

        {enrollMessage && (
          <div
            className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
              enrollMessage.type === 'success'
                ? 'bg-teal/10 border-teal/30 text-teal-dark dark:text-teal-light'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300'
            }`}
          >
            {enrollMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{enrollMessage.text}</span>
          </div>
        )}

        {liveNowClass && (
          <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50/70 p-4 dark:border-rose-900/50 dark:bg-rose-950/20">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-xs font-bold text-rose-600">
                <span className="h-2 w-2 rounded-full bg-rose-600 animate-pulse" />
                <span>LIVE ON basicS NOW</span>
                <span className="text-slate-400">&bull; {liveNowClass.classTime}</span>
              </div>
              <p className="text-sm font-bold text-navy dark:text-canvas">{liveNowClass.title}</p>
            </div>
            {isAdminView || isEnrolled ? (
              <Link
                to={liveNowClass.roomUrl?.startsWith('/live/') ? liveNowClass.roomUrl : `/live/${liveNowClass.id}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 shrink-0"
              >
                <Radio className="h-3.5 w-3.5" />
                <span>Join Live Class</span>
              </Link>
            ) : (
              <span className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                Enroll above to join this live class
              </span>
            )}
          </div>
        )}

        {!liveNowClass && upcomingScheduledClass && (
          <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-teal/30 bg-teal/10 p-4">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-teal">
                <Radio className="h-3.5 w-3.5" />
                <span>{upcomingScheduledClass.classDate === todayIso ? 'LIVE CLASS TODAY' : 'SCHEDULED LIVE CLASS'}</span>
                <span className="text-slate-500 font-medium">&bull; {upcomingScheduledClass.classDate} at {upcomingScheduledClass.classTime}</span>
              </div>
              <p className="text-sm font-bold text-navy dark:text-canvas">{upcomingScheduledClass.title}</p>
            </div>
            {isAdminView && (
              <Link
                to={`/live/${upcomingScheduledClass.id}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal px-4 py-2 text-xs font-bold text-white hover:bg-teal-dark shrink-0"
              >
                <Radio className="h-3.5 w-3.5" />
                <span>Start Room</span>
              </Link>
            )}
          </div>
        )}

        {/* Tab Controls */}
        <div className="pt-4 flex flex-wrap gap-1.5 border-t border-slate-100 dark:border-navy-light/30">
          <button
            type="button"
            onClick={() => setActiveTab('units')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'units'
                ? 'bg-teal text-white'
                : 'bg-slate-100 dark:bg-navy text-slate-600 dark:text-slate-300 hover:text-teal'
            }`}
          >
            Units &amp; Lectures ({totalLectures})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('materials')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'materials'
                ? 'bg-teal text-white'
                : 'bg-slate-100 dark:bg-navy text-slate-600 dark:text-slate-300 hover:text-teal'
            }`}
          >
            Study Materials ({subject.studyMaterials.length} PDFs)
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('practice')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'practice'
                ? 'bg-teal text-white'
                : 'bg-slate-100 dark:bg-navy text-slate-600 dark:text-slate-300 hover:text-teal'
            }`}
          >
            Practice Sets ({subject.practiceWork.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('tests')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'tests'
                ? 'bg-gold text-navy font-bold'
                : 'bg-slate-100 dark:bg-navy text-slate-600 dark:text-slate-300 hover:text-gold'
            }`}
          >
            Tests ({subject.tests.length})
          </button>
        </div>
      </div>

      {/* Content Area */}
      <div className="bg-white dark:bg-navy-card rounded-xl border border-slate-200 dark:border-navy-light/60 p-6">
        {/* ================= TAB 1: UNITS & LECTURES ================= */}
        {activeTab === 'units' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-navy dark:text-canvas">
                Course Units &amp; Recorded Lectures
              </h3>
              {isAdminView && (
                <Link
                  to="/record-lecture"
                  className={`${BUTTON_STYLES.primary} px-3.5 py-1.5 text-xs gap-1.5`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Record Lecture</span>
                </Link>
              )}
            </div>

            {lectureVideoError && (
              <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                {lectureVideoError}
              </div>
            )}

            <div className="space-y-3">
              {subject.units.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 dark:border-navy-light/50 p-6 text-center space-y-2">
                  <p className="text-sm font-semibold text-navy dark:text-canvas">
                    {isAdminView ? 'No recorded lectures or units yet' : 'Course content will be added soon'}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {isAdminView
                      ? 'Record a lecture and post it to this course from Record a Lecture.'
                      : 'Units and lectures will appear here once the instructor adds them.'}
                  </p>
                  {isAdminView && (
                    <Link
                      to="/record-lecture"
                      className={`${BUTTON_STYLES.primary} mt-2 px-4 py-2 text-xs gap-1.5`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Record a Lecture</span>
                    </Link>
                  )}
                </div>
              ) : subject.units.map((unit) => {
                const isExpanded = expandedUnitId === unit.id

                return (
                  <div
                    key={unit.id}
                    className="rounded-lg border border-slate-200 dark:border-navy-light/40 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedState({
                          courseId: subject.id,
                          unitId: isExpanded ? null : unit.id,
                        })
                      }
                      className="w-full p-4 bg-slate-50 dark:bg-navy/60 flex items-center justify-between text-left hover:bg-slate-100 dark:hover:bg-navy transition-colors cursor-pointer"
                    >
                      <div>
                        <div className="text-xs font-bold text-teal">Unit {unit.unitNumber}</div>
                        <h4 className="text-sm font-semibold text-navy dark:text-canvas mt-0.5">
                          {unit.title}
                        </h4>
                      </div>

                      <span className="text-xs text-slate-500 flex items-center gap-1">
                        <span>{unit.lectures.length} Lectures</span>
                        <ChevronRight
                          className={`w-3.5 h-3.5 transform transition-transform ${isExpanded ? 'rotate-90' : ''}`}
                        />
                      </span>
                    </button>

                    {isExpanded && (
                      <div className="p-4 space-y-2 bg-white dark:bg-navy-card border-t border-slate-200 dark:border-navy-light/40">
                        {unit.lectures.map((lec) => (
                          <div
                            key={lec.id}
                            className="p-3 rounded-lg bg-slate-50 dark:bg-navy/40 flex items-center justify-between gap-2 text-xs hover:border-teal transition-all"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <PlayCircle className="w-4 h-4 text-teal shrink-0" />
                              <span className="font-medium text-navy dark:text-canvas truncate">
                                {lec.lectureNumber}. {lec.title}
                              </span>
                            </div>

                            <div className="flex items-center gap-3 shrink-0">
                              <span className="text-slate-400">{lec.duration}</span>
                              {lec.videoUrl && (
                                <button
                                  type="button"
                                  onClick={() => void openLectureVideo(lec)}
                                  className="rounded-lg bg-teal px-2.5 py-1 text-[11px] font-bold text-white hover:bg-teal-dark cursor-pointer"
                                >
                                  Watch
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* ================= TAB 2: STUDY MATERIALS ================= */}
        {activeTab === 'materials' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-navy dark:text-canvas">
                Study Materials &amp; PDFs
              </h3>
              {isAdminView && (
                <Link
                  to={`/admin?tab=materials&courseId=${subject.id}`}
                  className={`${BUTTON_STYLES.primary} px-3.5 py-1.5 text-xs gap-1.5`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Material</span>
                </Link>
              )}
            </div>

            <div className="space-y-3">
              {subject.studyMaterials.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 dark:border-navy-light/50 p-6 text-center space-y-2">
                  <p className="text-sm font-semibold text-navy dark:text-canvas">
                    {isAdminView ? 'No study materials in this course yet' : 'Study materials will be added soon'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isAdminView
                      ? 'This course starts empty. Add PDFs or notes specifically to this course.'
                      : 'PDFs and notes will appear here when the instructor uploads them.'}
                  </p>
                  {isAdminView && (
                    <Link
                      to={`/admin?tab=materials&courseId=${subject.id}`}
                      className={`${BUTTON_STYLES.primary} mt-2 px-4 py-2 text-xs gap-1.5`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Material to {subject.code}</span>
                    </Link>
                  )}
                </div>
              ) : subject.studyMaterials.map((mat) => (
                <div
                  key={mat.id}
                  className="p-4 rounded-lg bg-slate-50 dark:bg-navy/40 border border-slate-200 dark:border-navy-light/40 space-y-3 text-xs"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-teal">{mat.type}</span>
                        {mat.createdAt && (
                          <span className="text-[11px] text-slate-400">
                            &bull; Uploaded: {formatUploadDateTime(mat.createdAt)}
                          </span>
                        )}
                      </div>
                      <h4 className="text-sm font-bold text-navy dark:text-canvas">{mat.title}</h4>
                      <p className="text-slate-500">{mat.description}</p>
                      {(mat.fileSize || mat.pages > 0) && (
                        <span className="text-slate-400">
                          {mat.fileSize ? `${mat.fileSize} • ` : ''}{mat.pages ? `${mat.pages} Pages` : ''}
                        </span>
                      )}
                      {isAuthenticated && (
                        <p className="pt-1 text-[11px] text-slate-500">
                          {materialProgress[mat.id]
                            ? `Opened ${materialProgress[mat.id].open_count}× · Viewed ${Math.floor(materialProgress[mat.id].total_seconds / 60)}m ${materialProgress[mat.id].total_seconds % 60}s · Read ${materialProgress[mat.id].progress_percent}% · Remaining ${100 - materialProgress[mat.id].progress_percent}%`
                            : 'Not opened yet · Read 0% · Remaining 100%'}
                        </p>
                      )}
                    </div>

                    {mat.downloadUrl ? (
                      <button
                        type="button"
                        className={`${BUTTON_STYLES.primary} px-4 py-2 text-xs shrink-0 self-start sm:self-auto gap-1.5`}
                        onClick={() => setActiveMaterial({ id: mat.id, title: mat.title, url: mat.downloadUrl! })}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View PDF</span>
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">PDF will be added soon</span>
                    )}
                  </div>

                  {!isAdminAccount && (
                    <MaterialLearningOutcomeBox
                      materialId={mat.id}
                      initialOutcome={materialProgress[mat.id]?.learning_outcome}
                      updatedAt={materialProgress[mat.id]?.learning_outcome_updated_at}
                      canEdit={isAuthenticated && !isAdminAccount}
                      onSaved={handleOutcomeSaved}
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ================= TAB 3: PRACTICE WORK ================= */}
        {activeTab === 'practice' && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-navy dark:text-canvas">
              Practice Worksheets
            </h3>

            <div className="space-y-3">
              {subject.practiceWork.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 dark:border-navy-light/50 p-6 text-center">
                  <p className="text-sm font-semibold text-navy dark:text-canvas">Practice sets will be added soon</p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">You can return here when practice material is available.</p>
                </div>
              ) : subject.practiceWork.map((prac, i) => (
                <div
                  key={prac.id}
                  className="p-4 rounded-lg bg-slate-50 dark:bg-navy/40 border border-slate-200 dark:border-navy-light/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-teal">Set {i + 1}</span>
                      <span className="text-slate-400">&bull;</span>
                      <span className="text-slate-500">{prac.difficulty}</span>
                    </div>
                    <h4 className="text-sm font-bold text-navy dark:text-canvas">{prac.title}</h4>
                    <p className="text-slate-500">{prac.description}</p>
                    <span className="text-slate-400">{prac.problemsCount} Problems &bull; Est. {prac.estimatedTime}</span>
                  </div>

                  <button
                    type="button"
                    className={`${BUTTON_STYLES.secondary} px-4 py-2 text-xs shrink-0 self-start sm:self-auto`}
                    onClick={() => alert(`Opening worksheet: ${prac.title}`)}
                  >
                    Solve Problems
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ================= TAB 4: TESTS ================= */}
        {activeTab === 'tests' && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-navy dark:text-canvas">
              Tests &amp; Exams
            </h3>

            <div className="space-y-3">
              {subject.tests.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 dark:border-navy-light/50 p-6 text-center">
                  <p className="text-sm font-semibold text-navy dark:text-canvas">Tests will be added soon</p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Published tests for this course will appear here.</p>
                </div>
              ) : subject.tests.map((test) => (
                <div
                  key={test.id}
                  className="p-4 rounded-lg bg-slate-50 dark:bg-navy/40 border border-slate-200 dark:border-navy-light/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <span className="font-semibold text-gold">{test.type}</span>
                    <h4 className="text-sm font-bold text-navy dark:text-canvas">{test.title}</h4>
                    <span className="text-slate-400">
                      {test.questionsCount} Questions &bull; {test.duration} &bull; Pass Mark: {test.passingScore}%
                    </span>
                  </div>

                  <Link
                    to="/take-tests"
                    className={`${BUTTON_STYLES.gold} px-5 py-2 text-xs font-semibold shrink-0 self-start sm:self-auto`}
                  >
                    Start Test
                  </Link>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      {activeMaterial && <PdfStudyViewer key={`${activeMaterial.id}-${activeMaterial.url}`} materialId={activeMaterial.id} title={activeMaterial.title} fileUrl={activeMaterial.url} onClose={()=>{setActiveMaterial(null);void refreshMaterialProgress()}} />}
      {activeLectureVideo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setActiveLectureVideo(null)}
        >
          <div
            className="w-full max-w-4xl rounded-2xl bg-white dark:bg-navy p-4 space-y-3 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-navy dark:text-canvas truncate">{activeLectureVideo.title}</h3>
              <button
                type="button"
                onClick={() => setActiveLectureVideo(null)}
                className="rounded-lg p-1 text-slate-400 hover:text-navy dark:hover:text-canvas cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <video controls autoPlay src={activeLectureVideo.url} className="aspect-video w-full rounded-xl bg-black" />
          </div>
        </div>
      )}
    </div>
  )
}
