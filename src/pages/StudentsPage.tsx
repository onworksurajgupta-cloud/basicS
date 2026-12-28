import { useEffect, useMemo, useState } from 'react'
import { Mail, Search, Users } from 'lucide-react'
import { useDashboard } from '../context/DashboardContext'
import { supabase } from '../services/supabaseClient'

type StudentRow = { id: string; name: string; email: string; student_id: string | null; avatar: string | null }
type EnrollmentRow = { student_id: string; course_id: string }
type CourseRow = { id: string; name: string }

export function StudentsPage() {
  const { isAuthenticated, role, authLoading } = useDashboard()
  const [students, setStudents] = useState<StudentRow[]>([])
  const [coursesByStudent, setCoursesByStudent] = useState<Map<string, string[]>>(new Map())
  const [searchQuery, setSearchQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    if (authLoading) return
    if (!supabase || !isAuthenticated || role !== 'admin') {
      setStudents([])
      setLoading(false)
      return
    }
    let active = true
    void (async () => {
      setLoading(true)
      const [studentResult, enrollmentResult, courseResult] = await Promise.all([
        supabase.from('profiles').select('id,name,email,student_id,avatar').eq('role', 'student').order('name'),
        supabase.from('enrollments').select('student_id,course_id').eq('status', 'active'),
        supabase.from('courses').select('id,name'),
      ])
      if (!active) return
      const loadError = studentResult.error || enrollmentResult.error || courseResult.error
      setError(loadError?.message || '')
      setStudents((studentResult.data || []) as StudentRow[])
      const courseNames = new Map(((courseResult.data || []) as CourseRow[]).map(course => [course.id, course.name]))
      const byStudent = new Map<string, string[]>()
      for (const enrollment of (enrollmentResult.data || []) as EnrollmentRow[]) {
        const name = courseNames.get(enrollment.course_id)
        if (name) byStudent.set(enrollment.student_id, [...(byStudent.get(enrollment.student_id) || []), name])
      }
      setCoursesByStudent(byStudent)
      setLoading(false)
    })()
    return () => { active = false }
  }, [authLoading, isAuthenticated, role])

  const filteredStudents = useMemo(() => students.filter(student =>
    `${student.name} ${student.email} ${student.student_id || ''}`.toLowerCase().includes(searchQuery.toLowerCase())
  ), [students, searchQuery])

  return (
    <div className="space-y-6">
      <header className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 dark:border-navy-light/40 sm:flex-row sm:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-navy dark:text-canvas"><Users className="h-6 w-6 text-teal" />Students</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Only accounts that actually sign up appear here. Enrollments are listed after students join a course.</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-teal/20 bg-teal/10 px-3 py-1.5 text-xs font-bold text-teal"><Users className="h-4 w-4" />{students.length} students</span>
      </header>

      <div className="relative rounded-xl border border-slate-200 bg-white p-4 dark:border-navy-light/50 dark:bg-navy">
        <Search className="pointer-events-none absolute left-7 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input type="search" placeholder="Search by name, roll number, or email…" value={searchQuery} onChange={event => setSearchQuery(event.target.value)} className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-navy outline-none focus:border-teal dark:border-navy-light/40 dark:bg-navy-dark dark:text-canvas" />
      </div>

      {error && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Could not load students: {error}</p>}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-navy-light/50 dark:bg-navy">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-navy-light/40 dark:bg-navy-card"><th className="px-4 py-3 font-semibold">Student</th><th className="px-4 py-3 font-semibold">Roll number</th><th className="px-4 py-3 font-semibold">Enrolled courses</th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-navy-light/20">
              {loading ? <tr><td colSpan={3} className="py-10 text-center text-slate-500">Loading students…</td></tr> : filteredStudents.length ? filteredStudents.map(student => <tr key={student.id}><td className="px-4 py-3"><div className="font-semibold text-navy dark:text-canvas">{student.name}</div><div className="mt-1 flex items-center gap-1 text-xs text-slate-500"><Mail className="h-3 w-3" />{student.email}</div></td><td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-300">{student.student_id || '—'}</td><td className="px-4 py-3 text-slate-600 dark:text-slate-300">{(coursesByStudent.get(student.id) || []).join(', ') || 'No courses yet'}</td></tr>) : <tr><td colSpan={3} className="px-4 py-12 text-center"><p className="font-semibold text-navy dark:text-canvas">{searchQuery ? 'No students match that search.' : 'No students yet'}</p><p className="mt-1 text-sm text-slate-500">Student accounts will appear here after they sign up.</p></td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
