import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Search, CheckCircle2, Database, Sparkles, AlertCircle, Plus } from 'lucide-react'
import { useDashboard } from '../context/DashboardContext'
import { BUTTON_STYLES } from '../theme/tokens'

export function CoursesPage() {
  const {
    role,
    catalogCourses,
    catalogSource,
    catalogLoading,
    catalogError,
    enrollments,
    isAuthenticated,
    isAdminAccount,
    enrollInCourseAction,
  } = useDashboard()
  const isAdminView = role === 'admin'
  const navigate = useNavigate()

  const [searchQuery, setSearchQuery] = useState('')
  const [selectedLevel, setSelectedLevel] = useState('All')
  const [enrollingId, setEnrollingId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const enrolledCourseIds = new Set(enrollments.map((e) => e.courseId))
  const categories = [...new Set(catalogCourses.map((course) => course.level).filter(Boolean))].sort()

  const filteredSubjects = catalogCourses.filter((sub) => {
    const matchesSearch =
      sub.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      sub.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
      sub.tagline.toLowerCase().includes(searchQuery.toLowerCase())

    const matchesLevel = selectedLevel === 'All' || sub.level === selectedLevel

    return matchesSearch && matchesLevel
  })

  const handleEnroll = async (courseId: string, courseName: string) => {
    if (isAdminAccount) return
    setFeedback(null)

    if (!isAuthenticated) {
      navigate('/login', { state: { from: '/courses' } })
      return
    }

    setEnrollingId(courseId)
    const res = await enrollInCourseAction(courseId)
    setEnrollingId(null)

    if (!res.ok) {
      setFeedback({
        type: 'error',
        message: res.error || 'Could not complete enrollment.',
      })
      return
    }

    setFeedback({
      type: 'success',
      message: res.alreadyEnrolled
        ? `You are already enrolled in ${courseName}.`
        : `Successfully enrolled in ${courseName}!`,
    })
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-bold text-navy dark:text-canvas">
            {isAdminView ? 'Courses Offered' : 'My Courses'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {isAdminView
              ? 'Courses currently offered to students. Add, edit, or remove courses from Add / Remove Content.'
              : 'Browse available courses, enroll, and continue your lessons.'}
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          {isAdminView && (
            <Link
              to="/admin?tab=courses"
              className={`${BUTTON_STYLES.primary} px-4 py-2 text-xs gap-1.5 whitespace-nowrap`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add / Remove Courses</span>
            </Link>
          )}
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold border ${
              catalogSource === 'supabase'
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                : 'bg-slate-100 dark:bg-navy-card text-slate-500 border-slate-200 dark:border-navy-light/50'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            {catalogLoading
              ? 'Loading Catalog...'
              : catalogSource === 'supabase'
              ? 'Live Supabase Catalog'
              : 'Empty Catalog'}
          </span>
        </div>
      </div>

      {catalogError && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-gold/40 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-gold shrink-0" />
          <span>{catalogError}</span>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-teal/10 border-teal/30 text-teal-dark dark:text-teal-light'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Search & Level Filters */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            placeholder="Search subjects by name or code (e.g. ME-201)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 bg-white dark:bg-navy-card rounded-lg border border-slate-200 dark:border-navy-light text-xs sm:text-sm text-navy dark:text-canvas placeholder-slate-400 focus:outline-none focus:border-teal"
          />
        </div>

        <div className="flex gap-1.5">
          {['All', ...categories].map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setSelectedLevel(lvl)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                selectedLevel === lvl
                  ? 'bg-teal text-white'
                  : 'bg-white dark:bg-navy-card text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-navy-light hover:border-teal'
              }`}
            >
              {lvl}
            </button>
          ))}
        </div>
      </div>

      {/* Courses List */}
      <div className="space-y-4">
        {filteredSubjects.length === 0 && !catalogLoading && (
          <div className="rounded-xl border border-slate-200 dark:border-navy-light/50 bg-white dark:bg-navy-card p-8 text-center">
            <h2 className="text-base font-bold text-navy dark:text-canvas">
              {searchQuery
                ? 'No matching courses'
                : isAdminView
                ? 'No courses offered yet'
                : 'Courses are being prepared'}
            </h2>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
              {searchQuery
                ? 'Try another course name or code.'
                : isAdminView
                ? 'Add your first course or remove old ones from Add / Remove Content.'
                : 'New courses will appear here when the academic team adds them.'}
            </p>
            {isAdminView && !searchQuery && (
              <Link
                to="/admin?tab=courses"
                className={`${BUTTON_STYLES.primary} mt-4 px-4 py-2 text-xs gap-1.5`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add a Course</span>
              </Link>
            )}
          </div>
        )}
        {filteredSubjects.map((sub) => {
          const totalLectures = sub.units.reduce((acc, u) => acc + u.lectures.length, 0)
          const isEnrolled = enrolledCourseIds.has(sub.id)
          const isEnrolling = enrollingId === sub.id

          return (
            <div
              key={sub.id}
              className="p-5 bg-white dark:bg-navy-card rounded-xl border border-slate-200 dark:border-navy-light/60 hover:border-teal transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 max-w-2xl">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-teal">{sub.code}</span>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-navy-light/40 text-slate-600 dark:text-slate-300">
                    {sub.level}
                  </span>
                  {isEnrolled && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded bg-teal/15 text-teal border border-teal/30">
                      <CheckCircle2 className="w-3 h-3" /> Enrolled
                    </span>
                  )}
                  <span className="text-xs text-slate-400">&bull; Instructor: {sub.instructor}</span>
                </div>

                <h3 className="text-base font-bold text-navy dark:text-canvas">
                  {sub.name}
                </h3>

                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {sub.tagline}
                </p>

                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 pt-1">
                  <span>{sub.units.length} Units</span>
                  <span>&bull;</span>
                  <span>{totalLectures} Lectures</span>
                  <span>&bull;</span>
                  <span>{sub.practiceWork.length} Practice Sets</span>
                  <span>&bull;</span>
                  <span>{sub.studyMaterials.length} Study PDFs</span>
                </div>
              </div>

              <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                {!isAdminAccount && !isEnrolled && (
                  <button
                    type="button"
                    disabled={isEnrolling}
                    onClick={() => void handleEnroll(sub.id, sub.name)}
                    className={`${BUTTON_STYLES.secondary} px-4 py-2.5 text-xs whitespace-nowrap gap-1.5 disabled:opacity-60`}
                  >
                    <Sparkles className="w-3.5 h-3.5 text-teal" />
                    <span>
                      {isEnrolling
                        ? 'Enrolling...'
                        : isAuthenticated
                        ? 'Enroll Now'
                        : 'Sign in to Enroll'}
                    </span>
                  </button>
                )}

                <Link
                  to={`/courses/${sub.id}`}
                  className={`${BUTTON_STYLES.primary} px-5 py-2.5 text-xs whitespace-nowrap`}
                >
                  {isEnrolled ? 'Continue Course' : 'View Course'} &rarr;
                </Link>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
