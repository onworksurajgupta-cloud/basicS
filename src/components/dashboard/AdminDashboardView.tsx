import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen, Calendar, FileCheck2, Plus, Users } from 'lucide-react'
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
    { label: 'Student accounts', value: studentCount.toLocaleString(), detail: 'Created through sign up', icon: Users },
    { label: 'Course enrollments', value: enrollmentCount.toLocaleString(), detail: 'Added by students', icon: BookOpen },
    { label: 'Published tests', value: publishedTestCount.toLocaleString(), detail: 'Visible to students', icon: FileCheck2 },
  ]

  return (
    <div className="space-y-8">
      <header className="flex flex-col justify-between gap-4 border-b border-slate-200/60 pb-6 dark:border-navy-light/40 sm:flex-row sm:items-center">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wide text-teal">Admin portal</span>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-navy dark:text-canvas sm:text-3xl">Welcome to basicS Admin</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Your workspace starts empty. Add only the courses and content you need.</p>
        </div>
        <Link to="/admin" className="inline-flex items-center gap-1.5 rounded-xl bg-teal px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-teal-dark">
          <Plus className="h-4 w-4" /><span>Add course or content</span>
        </Link>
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

      <section className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <article className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs dark:border-navy-light/40 dark:bg-navy">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-navy-light/30">
            <h2 className="flex items-center gap-2 text-base font-bold text-navy dark:text-canvas"><BookOpen className="h-4 w-4 text-teal" />Courses</h2>
            <Link to="/admin" className="text-xs font-semibold text-teal hover:underline">Manage courses</Link>
          </div>
          {catalogCourses.length ? <ul className="space-y-3">{catalogCourses.map(course => <li key={course.id} className="rounded-xl border border-slate-100 p-3 text-sm dark:border-navy-light/30"><span className="font-semibold text-navy dark:text-canvas">{course.code} — {course.name}</span></li>)}</ul> : <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center dark:border-navy-light/40"><p className="font-semibold text-navy dark:text-canvas">No courses yet</p><p className="mt-1 text-sm text-slate-500">Add your first course from Content Admin.</p><Link to="/admin" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-teal hover:underline"><Plus className="h-4 w-4" />Add a course</Link></div>}
        </article>

        <article className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs dark:border-navy-light/40 dark:bg-navy">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-navy-light/30">
            <h2 className="flex items-center gap-2 text-base font-bold text-navy dark:text-canvas"><FileCheck2 className="h-4 w-4 text-gold" />Recent results</h2>
            <Link to="/results" className="text-xs font-semibold text-teal hover:underline">All results</Link>
          </div>
          {recentResults.length ? <ul className="space-y-3">{recentResults.map(result => <li key={result.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/60 p-3 text-xs dark:border-navy-light/30 dark:bg-navy-card/40"><div className="min-w-0"><p className="truncate font-bold text-navy dark:text-canvas">{result.student_name}</p><p className="truncate text-slate-500">{result.test_title}{result.subject_code ? ` • ${result.subject_code}` : ''}</p></div><span className="shrink-0 font-bold text-teal">{result.score}/{result.total_score} ({result.percentage}%)</span></li>)}</ul> : <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center dark:border-navy-light/40"><p className="font-semibold text-navy dark:text-canvas">No results yet</p><p className="mt-1 text-sm text-slate-500">Results will appear after students take a published test.</p></div>}
        </article>
      </section>

      <nav className="flex flex-wrap justify-center gap-3 pt-2 text-xs">
        <Link to="/students" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-4 py-2 font-semibold text-navy shadow-xs transition-colors hover:border-teal dark:border-navy-light/40 dark:bg-navy dark:text-canvas"><Users className="h-3.5 w-3.5 text-teal" />Manage students ({studentCount})</Link>
        <Link to="/calendar" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-4 py-2 font-semibold text-navy shadow-xs transition-colors hover:border-teal dark:border-navy-light/40 dark:bg-navy dark:text-canvas"><Calendar className="h-3.5 w-3.5 text-gold" />Academic calendar</Link>
      </nav>
    </div>
  )
}
