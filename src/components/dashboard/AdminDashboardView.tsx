import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  BookOpen,
  Calendar,
  FileCheck2,
  Plus,
  Users,
  BookMarked,
  FileText,
  History,
  ArrowRight,
  Radio,
  Video,
} from 'lucide-react'
import { useDashboard } from '../../context/DashboardContext'
import { supabase } from '../../services/supabaseClient'

type RecentResult = {
  id: string
  student_name: string
  test_title: string
  subject_code: string | null
  score: number
  total_score: number
  percentage: number
}

export function AdminDashboardView() {
  const { catalogCourses } = useDashboard()
  const [studentCount, setStudentCount] = useState(0)
  const [enrollmentCount, setEnrollmentCount] = useState(0)
  const [publishedTestCount, setPublishedTestCount] = useState(0)
  const [recentResults, setRecentResults] = useState<RecentResult[]>([])

  useEffect(() => {
    if (!supabase) return
    let active = true
    void (async () => {
      const [students, enrollments, tests, results] = await Promise.all([
        supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'student'),
        supabase.from('enrollments').select('id', { count: 'exact', head: true }),
        supabase.from('tests').select('id', { count: 'exact', head: true }).eq('is_published', true),
        supabase.from('test_results').select('id,student_name,test_title,subject_code,score,total_score,percentage').order('submitted_at', { ascending: false }).limit(4),
      ])
      if (!active) return
      setStudentCount(students.count || 0)
      setEnrollmentCount(enrollments.count || 0)
      setPublishedTestCount(tests.count || 0)
      setRecentResults((results.data || []) as RecentResult[])
    })()
    return () => { active = false }
  }, [])

  const stats = [
    { label: 'Students Enrolled', value: studentCount.toLocaleString(), detail: `${enrollmentCount} total course enrollments`, icon: Users },
    { label: 'Courses Offered', value: catalogCourses.length.toLocaleString(), detail: 'Active catalog subjects', icon: BookOpen },
    { label: 'Tests to Give', value: publishedTestCount.toLocaleString(), detail: 'Published & visible to students', icon: FileCheck2 },
  ]

  const adminActions = [
    {
      title: 'Direct Go Live',
      instruction: 'Start a live class right now and let students join immediately.',
      cta: 'Go Live Now',
      to: '/go-live',
      icon: Radio,
    },
    {
      title: 'Record a Lecture',
      instruction: 'Record your camera or screen and post it into a course.',
      cta: 'Record Lecture',
      to: '/record-lecture',
      icon: Video,
    },
    {
      title: 'Courses Offered',
      instruction: 'Add a new course, update details, or remove a course.',
      cta: 'Add / Remove Courses',
      to: '/admin?tab=courses',
      icon: BookOpen,
    },
    {
      title: 'Study materials to be given',
      instruction: 'Upload PDF notes, add links, or delete old files.',
      cta: 'Add / Remove Materials',
      to: '/admin?tab=materials',
      icon: BookMarked,
    },
    {
      title: 'Tests to Give',
      instruction: 'Create MCQ/MSQ tests, generate with AI, publish, or remove.',
      cta: 'Create / Remove Tests',
      to: '/admin?tab=tests',
      icon: FileCheck2,
    },
    {
      title: 'Students Enrolled',
      instruction: 'Check enrolled students and click their report strip.',
      cta: 'View Students Enrolled',
      to: '/students',
      icon: Users,
    },
  ]

  return (
    <div className="space-y-8">
      <header className="flex flex-col justify-between gap-4 border-b border-slate-200/60 pb-6 dark:border-navy-light/40 sm:flex-row sm:items-center">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wide text-gold">Admin Control Panel</span>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-navy dark:text-canvas sm:text-3xl">Manage basicS Admin</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Add, edit, or remove courses, study materials, and tests to give to your students.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/go-live" className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-rose-700">
            <Radio className="h-4 w-4" /><span>Go Live</span>
          </Link>
          <Link to="/record-lecture" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-navy shadow-xs transition-colors hover:border-teal dark:border-navy-light dark:bg-navy dark:text-canvas">
            <Video className="h-4 w-4 text-teal" /><span>Record Lecture</span>
          </Link>
          <Link to="/admin?tab=courses" className="inline-flex items-center gap-1.5 rounded-xl bg-teal px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-teal-dark">
            <Plus className="h-4 w-4" /><span>Add / Remove Content</span>
          </Link>
        </div>
      </header>

      <section className="grid grid-cols-1 gap-5 md:grid-cols-3" aria-label="Current database totals">
        {stats.map(({ label, value, detail, icon: Icon }) => (
          <article key={label} className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-navy-light/40 dark:bg-navy">
            <div className="flex items-center justify-between"><span className="text-xs font-medium uppercase tracking-wider text-slate-400">{label}</span><Icon className="h-4 w-4 text-teal" /></div>
            <div className="mt-2 text-2xl font-black text-navy dark:text-canvas">{value}</div>
            <p className="mt-1 text-xs text-slate-500">{detail}</p>
          </article>
        ))}
      </section>

      {/* Action-oriented Admin Checklist */}
      <section className="space-y-3" aria-label="Admin actions">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-navy dark:text-canvas">What to do in Admin</h2>
          <span className="text-xs font-semibold text-slate-500">Add &bull; Edit &bull; Remove</span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {adminActions.map(({ title, instruction, cta, to, icon: Icon }) => (
            <Link
              key={title}
              to={to}
              className="group flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs transition-all hover:border-teal dark:border-navy-light/40 dark:bg-navy"
            >
              <div>
                <div className="flex items-center gap-2 text-sm font-bold text-navy dark:text-canvas">
                  <Icon className="h-4 w-4 text-teal shrink-0" />
                  <span>{title}</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{instruction}</p>
              </div>
              <div className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-teal group-hover:underline">
                <span>{cta}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <article className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs dark:border-navy-light/40 dark:bg-navy">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-navy-light/30">
            <h2 className="flex items-center gap-2 text-base font-bold text-navy dark:text-canvas"><BookOpen className="h-4 w-4 text-teal" />Courses Offered</h2>
            <Link to="/admin?tab=courses" className="text-xs font-semibold text-teal hover:underline">Add / Remove</Link>
          </div>
          {catalogCourses.length ? <ul className="space-y-3">{catalogCourses.map(course => <li key={course.id} className="rounded-xl border border-slate-100 p-3 text-sm dark:border-navy-light/30"><span className="font-semibold text-navy dark:text-canvas">{course.code} — {course.name}</span></li>)}</ul> : <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center dark:border-navy-light/40"><p className="font-semibold text-navy dark:text-canvas">No courses offered yet</p><p className="mt-1 text-sm text-slate-500">Add your first course from Add / Remove Content.</p><Link to="/admin?tab=courses" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-teal hover:underline"><Plus className="h-4 w-4" />Add a course</Link></div>}
        </article>

        <article className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs dark:border-navy-light/40 dark:bg-navy">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-navy-light/30">
            <h2 className="flex items-center gap-2 text-base font-bold text-navy dark:text-canvas"><FileCheck2 className="h-4 w-4 text-gold" />Recent Results</h2>
            <Link to="/results" className="text-xs font-semibold text-teal hover:underline">All results</Link>
          </div>
          {recentResults.length ? <ul className="space-y-3">{recentResults.map(result => <li key={result.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/60 p-3 text-xs dark:border-navy-light/30 dark:bg-navy-card/40"><div className="min-w-0"><p className="truncate font-bold text-navy dark:text-canvas">{result.student_name}</p><p className="truncate text-slate-500">{result.test_title}{result.subject_code ? ` • ${result.subject_code}` : ''}</p></div><span className="shrink-0 font-bold text-teal">{result.score}/{result.total_score} ({result.percentage}%)</span></li>)}</ul> : <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center dark:border-navy-light/40"><p className="font-semibold text-navy dark:text-canvas">No results yet</p><p className="mt-1 text-sm text-slate-500">Results will appear after students submit a test.</p></div>}
        </article>
      </section>

      <nav className="flex flex-wrap justify-center gap-3 pt-2 text-xs">
        <Link to="/students" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-4 py-2 font-semibold text-navy shadow-xs transition-colors hover:border-teal dark:border-navy-light/40 dark:bg-navy dark:text-canvas"><Users className="h-3.5 w-3.5 text-teal" />Students Enrolled ({studentCount})</Link>
        <Link to="/assignments" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-4 py-2 font-semibold text-navy shadow-xs transition-colors hover:border-teal dark:border-navy-light/40 dark:bg-navy dark:text-canvas"><FileText className="h-3.5 w-3.5 text-teal" />Assignments to be given</Link>
        <Link to="/online-class" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-4 py-2 font-semibold text-navy shadow-xs transition-colors hover:border-teal dark:border-navy-light/40 dark:bg-navy dark:text-canvas"><History className="h-3.5 w-3.5 text-teal" />History</Link>
        <Link to="/calendar" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-4 py-2 font-semibold text-navy shadow-xs transition-colors hover:border-teal dark:border-navy-light/40 dark:bg-navy dark:text-canvas"><Calendar className="h-3.5 w-3.5 text-gold" />Calendar</Link>
      </nav>
    </div>
  )
}
