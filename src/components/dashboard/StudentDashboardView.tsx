import { Link } from 'react-router-dom'
import {
  BookOpen,
  ArrowRight,
  PlayCircle,
  Calendar,
  Video,
  CheckSquare,
  Square,
  Plus,
  FileCheck2,
  Download,
  Sparkles,
} from 'lucide-react'
import { type Subject } from '../../data/curriculum'
import { useDashboard } from '../../context/DashboardContext'
import { UserAvatar } from '../UserAvatar'
import { UserPerformanceStrip } from '../UserPerformanceStrip'

export function StudentDashboardView() {
  const {
    user,
    isAuthenticated,
    catalogCourses,
    enrollments,
    enrollmentsLoading,
    events,
    toggleTaskComplete,
  } = useDashboard()

  // Guests see a public landing state; student content only comes from saved records.
  if (!isAuthenticated) {
    return (
      <section className="mx-auto max-w-4xl space-y-6 py-6">
        <div className="rounded-3xl border border-blue-100 bg-white p-8 text-center shadow-sm sm:p-12">
          <span className="text-xs font-bold uppercase tracking-[0.18em] text-blue-600">basicS · for Curious Minds</span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">Welcome to basicS</h1>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-slate-600 sm:text-base">
            You are browsing as a guest. Sign in or create an account to see your courses, test results, and learning progress.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link to="/login" className="rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white hover:bg-blue-700">Sign In / Sign Up</Link>
            <Link to="/courses" className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-800 hover:bg-slate-50">Browse Courses</Link>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {[
            { title: 'Courses', body: 'Browse the course catalog.', icon: BookOpen, href: '/courses' },
            { title: 'Tests', body: 'Sign in to take and save tests.', icon: FileCheck2, href: '/take-tests' },
            { title: 'Online Classes', body: 'See available class information.', icon: Video, href: '/online-class' },
          ].map(({ title, body, icon: Icon, href }) => (
            <Link key={title} to={href} className="rounded-2xl border border-slate-200 bg-white p-5 hover:border-blue-300">
              <Icon className="h-5 w-5 text-blue-600" />
              <h2 className="mt-3 font-bold text-slate-900">{title}</h2>
              <p className="mt-1 text-sm text-slate-500">{body}</p>
            </Link>
          ))}
        </div>
      </section>
    )
  }

  const realEnrolled = enrollments
    .map((enr) => {
      const course = catalogCourses.find((c) => c.id === enr.courseId)
      return course ? { course, progress: enr.progressPercentage } : null
    })
    .filter((entry): entry is { course: Subject; progress: number } => entry !== null)

  const enrolledEntries = realEnrolled
  const overallProgress = enrolledEntries.length > 0
    ? Math.round(enrolledEntries.reduce((sum, item) => sum + item.progress, 0) / enrolledEntries.length)
    : 0
  const activeTrackSummary = enrolledEntries.length > 0
    ? enrolledEntries.map((e) => e.course.code).join(', ')
    : 'No enrollments yet'
  const nextClass = events.find((event) => event.type === 'class')

  const nowDate = new Date()
  const todayIso = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(nowDate.getDate()).padStart(2, '0')}`
  const todaysEvents = events.filter((event) => event.date === todayIso)
  const todayEvents = (todaysEvents.length > 0 ? todaysEvents : events).slice(0, 4)

  return (
    <div className="space-y-8">
      {/* Calm & Clean Header with Profile Picture & Clickable Report Strip */}
      <div className="space-y-4 pb-6 border-b border-slate-200/60 dark:border-navy-light/40">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <UserAvatar
              name={user.name}
              avatar={user.avatar}
              avatarUrl={user.avatarUrl}
              size="lg"
            />
            <div>
              <span className="text-xs font-semibold text-teal tracking-wide uppercase">
                Student Dashboard
              </span>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-navy dark:text-canvas tracking-tight mt-0.5">
                {user.name}
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                {user.email}
                {user.studentId ? (
                  <>
                    {' '}&bull; Roll No: <span className="font-mono font-semibold">{user.studentId}</span>
                  </>
                ) : null}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <Link
              to="/settings"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-navy-light bg-white dark:bg-navy text-navy dark:text-canvas hover:border-teal font-semibold text-xs transition-colors"
            >
              <span>Profile &amp; Photo</span>
            </Link>
            <Link
              to="/calendar"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal/10 hover:bg-teal text-teal hover:text-white font-semibold text-xs transition-colors"
            >
              <Calendar className="w-4 h-4" />
              <span>Open Calendar</span>
            </Link>
          </div>
        </div>

        {/* Clickable Performance Summary Strip right below Name & Profile */}
        <UserPerformanceStrip studentId={user.id} />
      </div>

      {/* 3 Simple, Spacious Metric Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="p-5 rounded-2xl bg-white dark:bg-navy border border-slate-200/80 dark:border-navy-light/40 shadow-xs">
          <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">
            Enrolled Subjects
          </span>
          <div className="text-2xl font-black text-navy dark:text-canvas mt-2">
            {enrolledEntries.length} Active {enrolledEntries.length === 1 ? 'Track' : 'Tracks'}
          </div>
          <p className="text-xs text-slate-500 mt-1 truncate">{activeTrackSummary}</p>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-navy border border-slate-200/80 dark:border-navy-light/40 shadow-xs">
          <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">
            Overall Progress
          </span>
          <div className="text-2xl font-black text-teal mt-2">
            {overallProgress}%
          </div>
          <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-navy-dark mt-2 overflow-hidden">
            <div className="h-full rounded-full bg-teal" style={{ width: `${overallProgress}%` }} />
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-navy border border-slate-200/80 dark:border-navy-light/40 shadow-xs">
          <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">
            Next Live Session
          </span>
          <div className="text-lg font-bold text-navy dark:text-canvas mt-2 truncate">
            {nextClass ? `${nextClass.date} at ${nextClass.time}` : 'None scheduled'}
          </div>
          <p className="text-xs text-teal font-medium mt-1">{nextClass?.title || 'No live sessions yet'}</p>
        </div>
      </div>

      {/* 2-Column Balanced Main Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left Column (2 cols): Active Courses */}
        <div className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200/60 dark:border-navy-light/30">
            <h2 className="text-base font-bold text-navy dark:text-canvas flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-teal" />
              <span>{isAuthenticated ? 'My Enrolled Courses' : 'In-Progress Subjects'}</span>
            </h2>
            <Link to="/courses" className="text-xs font-semibold text-teal hover:underline flex items-center gap-1">
              All Courses <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {isAuthenticated && enrollmentsLoading ? (
            <div className="p-6 rounded-2xl bg-white dark:bg-navy border border-slate-200/80 dark:border-navy-light/40 text-xs text-slate-500">
              Loading your enrollments...
            </div>
          ) : enrolledEntries.length === 0 ? (
            <div className="p-6 rounded-2xl bg-white dark:bg-navy border border-dashed border-slate-300 dark:border-navy-light/60 text-center space-y-3">
              <p className="text-sm font-semibold text-navy dark:text-canvas">
                You haven&apos;t enrolled in any courses yet.
              </p>
              <p className="text-xs text-slate-500">
                Explore the public engineering course catalog to enroll and track your progress.
              </p>
              <Link
                to="/courses"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal text-white hover:bg-teal-dark font-semibold text-xs transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Browse Course Catalog</span>
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {enrolledEntries.map(({ course, progress }) => (
                <div
                  key={course.id}
                  className="p-5 rounded-2xl bg-white dark:bg-navy border border-slate-200/80 dark:border-navy-light/40 hover:border-teal/60 transition-all shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4 group"
                >
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-teal/10 text-teal border border-teal/20">
                        {course.code}
                      </span>
                      <span className="text-xs text-slate-400">{course.level} Level</span>
                    </div>

                    <h3 className="text-sm font-bold text-navy dark:text-canvas group-hover:text-teal transition-colors">
                      {course.name}
                    </h3>

                    {/* Progress Bar */}
                    <div className="flex items-center gap-3 pt-1 max-w-md">
                      <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-navy-dark overflow-hidden">
                        <div
                          className="h-full rounded-full bg-teal"
                          style={{ width: `${progress}%` }}
                        />
                      </div>
                      <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                        {progress}%
                      </span>
                    </div>
                  </div>

                  <Link
                    to={`/courses/${course.id}`}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-teal text-white hover:bg-teal-dark font-semibold text-xs shrink-0 transition-colors cursor-pointer"
                  >
                    <span>Resume</span>
                    <PlayCircle className="w-3.5 h-3.5" />
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right Column (1 col): Today's Schedule & Tasks */}
        <div className="space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200/60 dark:border-navy-light/30">
            <h2 className="text-base font-bold text-navy dark:text-canvas flex items-center gap-2">
              <Calendar className="w-4 h-4 text-teal" />
              <span>Today&apos;s Schedule</span>
            </h2>
            <Link to="/calendar" className="text-xs font-semibold text-teal hover:underline">
              Full Agenda &rarr;
            </Link>
          </div>

          <div className="p-4 rounded-2xl bg-white dark:bg-navy border border-slate-200/80 dark:border-navy-light/40 shadow-xs space-y-3">
            {todayEvents.map((evt) => (
              <div
                key={evt.id}
                className={`p-3 rounded-xl border border-slate-100 dark:border-navy-light/30 bg-slate-50/60 dark:bg-navy-card/40 space-y-1.5 transition-all ${
                  evt.completed ? 'opacity-50 line-through' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => toggleTaskComplete(evt.id)}
                      className="text-slate-400 hover:text-teal cursor-pointer shrink-0"
                    >
                      {evt.completed ? (
                        <CheckSquare className="w-4 h-4 text-teal" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                    <span className="text-xs font-bold text-navy dark:text-canvas truncate">
                      {evt.title}
                    </span>
                  </div>

                  {evt.subjectCode && (
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-navy text-slate-500 shrink-0">
                      {evt.subjectCode}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-400 pl-6">
                  <span>{evt.time}</span>
                  {evt.locationOrUrl && (
                    evt.locationOrUrl.startsWith('/') ? (
                      <Link
                        to={evt.locationOrUrl}
                        className={`font-bold hover:underline inline-flex items-center gap-1 ${evt.classStatus === 'Live Now' ? 'text-rose-500' : 'text-teal'}`}
                      >
                        <Video className="w-3 h-3" /> {evt.classStatus === 'Live Now' ? 'Join Live Now' : 'Open Room'}
                      </Link>
                    ) : (
                      <a
                        href={evt.locationOrUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-bold text-teal hover:underline inline-flex items-center gap-1"
                      >
                        <Video className="w-3 h-3" /> Join Class
                      </a>
                    )
                  )}
                </div>
              </div>
            ))}

            <Link
              to="/calendar"
              className="w-full py-2 rounded-xl border border-dashed border-teal/50 hover:bg-teal/5 text-teal text-xs font-bold flex items-center justify-center gap-1.5 transition-colors block text-center"
            >
              <Plus className="w-3.5 h-3.5" /> + Add Task or Event
            </Link>
          </div>
        </div>
      </div>

      {/* Clean Quick Action Bar */}
      <div className="pt-2 flex flex-wrap items-center justify-center gap-3 text-xs">
        <Link
          to="/take-tests"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white dark:bg-navy border border-slate-200/80 dark:border-navy-light/40 text-navy dark:text-canvas hover:border-teal font-semibold transition-colors shadow-xs"
        >
          <FileCheck2 className="w-3.5 h-3.5 text-gold" />
          <span>Take Tests</span>
        </Link>
        <Link
          to="/study-materials"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white dark:bg-navy border border-slate-200/80 dark:border-navy-light/40 text-navy dark:text-canvas hover:border-teal font-semibold transition-colors shadow-xs"
        >
          <Download className="w-3.5 h-3.5 text-teal" />
          <span>My Study Materials</span>
        </Link>
        <Link
          to="/online-class"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white dark:bg-navy border border-slate-200/80 dark:border-navy-light/40 text-navy dark:text-canvas hover:border-teal font-semibold transition-colors shadow-xs"
        >
          <Video className="w-3.5 h-3.5 text-blue-500" />
          <span>Live &amp; Recorded Classes</span>
        </Link>
      </div>
    </div>
  )
}
