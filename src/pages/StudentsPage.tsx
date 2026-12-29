import { useEffect, useMemo, useState } from 'react'
import { Mail, Search, Users, BookOpen } from 'lucide-react'
import { useDashboard } from '../context/DashboardContext'
import { supabase } from '../services/supabaseClient'
import { UserAvatar } from '../components/UserAvatar'
import { UserPerformanceStrip } from '../components/UserPerformanceStrip'

type StudentRow = {
  id: string
  name: string
  email: string
  student_id: string | null
  avatar: string | null
  avatar_url?: string | null
}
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
      let studentResult = await supabase
        .from('profiles')
        .select('id,name,email,student_id,avatar,avatar_url')
        .eq('role', 'student')
        .order('name')

      if (studentResult.error && studentResult.error.message.includes('avatar_url')) {
        const fallback = await supabase
          .from('profiles')
          .select('id,name,email,student_id,avatar')
          .eq('role', 'student')
          .order('name')
        studentResult = fallback as typeof studentResult
      }

      const [enrollmentResult, courseResult] = await Promise.all([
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
          <h1 className="flex items-center gap-2 text-2xl font-bold text-navy dark:text-canvas"><Users className="h-6 w-6 text-teal" />Students Enrolled</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Click any student&apos;s report strip below their profile to view attendance, reading, outcomes, and test scores.</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-teal/20 bg-teal/10 px-3 py-1.5 text-xs font-bold text-teal"><Users className="h-4 w-4" />{students.length} enrolled</span>
      </header>

      <div className="relative rounded-xl border border-slate-200 bg-white p-4 dark:border-navy-light/50 dark:bg-navy">
        <Search className="pointer-events-none absolute left-7 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input type="search" placeholder="Search by name, roll number, or email…" value={searchQuery} onChange={event => setSearchQuery(event.target.value)} className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-navy outline-none focus:border-teal dark:border-navy-light/40 dark:bg-navy-dark dark:text-canvas" />
      </div>

      {error && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Could not load students: {error}</p>}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-navy-light/50 dark:bg-navy">
          Loading students…
        </div>
      ) : filteredStudents.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-12 text-center dark:border-navy-light/40 dark:bg-navy">
          <p className="font-semibold text-navy dark:text-canvas">{searchQuery ? 'No students match that search.' : 'No students yet'}</p>
          <p className="mt-1 text-sm text-slate-500">Student accounts will appear here after they sign up.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredStudents.map(student => {
            const initials = student.avatar || student.name.slice(0, 2).toUpperCase()
            const enrolled = coursesByStudent.get(student.id) || []
            return (
              <article
                key={student.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4 dark:border-navy-light/50 dark:bg-navy"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5">
                    <UserAvatar
                      name={student.name}
                      avatar={initials}
                      avatarUrl={student.avatar_url || undefined}
                      size="md"
                    />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-bold text-navy dark:text-canvas">{student.name}</h2>
                        <span className="rounded-md bg-slate-100 dark:bg-navy-card px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          {student.student_id || '—'}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                        <Mail className="h-3 w-3" />
                        <span>{student.email}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <BookOpen className="w-3.5 h-3.5 text-teal shrink-0" />
                    {enrolled.length > 0 ? (
                      enrolled.map(courseName => (
                        <span
                          key={courseName}
                          className="rounded-full bg-teal/10 border border-teal/20 px-2.5 py-0.5 text-[11px] font-semibold text-teal"
                        >
                          {courseName}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-slate-400">No courses yet</span>
                    )}
                  </div>
                </div>

                {/* Clickable Report Strip just below student's name & profile */}
                <UserPerformanceStrip studentId={student.id} />
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
