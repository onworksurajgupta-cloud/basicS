import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  BookOpen,
  FileText,
  ClipboardList,
  Plus,
  Trash2,
  Save,
  BarChart3,
  X,
} from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { useDashboard } from '../context/DashboardContext'
import { supabase } from '../services/supabaseClient'
import { formatUploadDateTime } from '../services/performanceService'

type AdminTab = 'courses' | 'materials' | 'tests' | 'reading'
type Course = { id: string; code: string; name: string; level: string; description: string | null; instructor: string | null; created_at?: string | null }
type Material = { id: string; course_id: string; title: string; type: string; description: string | null; download_url: string | null; created_at?: string | null }
type TestRow = { id: string; title: string; type: string; question_mode: 'MCQ' | 'MSQ'; course_id: string | null; is_published: boolean; created_at?: string | null }
type ReadingReport = { student_id: string; material_id: string; open_count: number; total_seconds: number; progress_percent: number; learning_outcome?: string | null; learning_outcome_updated_at?: string | null; updated_at: string; student_name: string; student_email: string; material_title: string }
type MarkingScheme = { correct_selected: number; wrong_selected: number; correct_crossed: number; wrong_crossed: number; correct_unmarked: number; wrong_unmarked: number }
type QuestionDraft = { prompt: string; options: string[]; correctIndices: number[] }

const defaultMarkingScheme: MarkingScheme = { correct_selected: 2, wrong_selected: -2, correct_crossed: -2, wrong_crossed: 1, correct_unmarked: -1, wrong_unmarked: 0 }
const blankQuestion = (): QuestionDraft => ({ prompt: '', options: ['', '', '', ''], correctIndices: [] })
const fieldClass = 'w-full rounded-lg border border-slate-200 dark:border-navy-light bg-white dark:bg-navy px-3 py-2 text-sm text-navy dark:text-canvas focus:outline-none focus:border-teal'

function parseTab(value: string | null): AdminTab {
  if (value === 'materials' || value === 'tests' || value === 'reading') return value
  return 'courses'
}

export function AdminContentPage() {
  const { isAuthenticated, role, authLoading, refreshCatalog } = useDashboard()
  const [searchParams, setSearchParams] = useSearchParams()
  const activeTab = parseTab(searchParams.get('tab'))
  const preselectedCourseId = searchParams.get('courseId') || ''

  const [courses, setCourses] = useState<Course[]>([])
  const [materials, setMaterials] = useState<Material[]>([])
  const [tests, setTests] = useState<TestRow[]>([])
  const [readingReports, setReadingReports] = useState<ReadingReport[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [lastAddedCourse, setLastAddedCourse] = useState<{ id: string; code: string; name: string } | null>(null)

  const [courseForm, setCourseForm] = useState<Course>({ id: '', code: '', name: '', level: '', description: '', instructor: '' })
  const [materialForm, setMaterialForm] = useState({ id: '', course_id: '', title: '', type: 'PDF', description: '', download_url: '' })
  const activeMaterialCourseId = materialForm.course_id || preselectedCourseId
  const [selectedPdf, setSelectedPdf] = useState<File | null>(null)
  const [testForm, setTestForm] = useState({ id: '', title: '', course_id: '', type: 'Quiz', question_mode: 'MSQ' as 'MCQ' | 'MSQ', duration: '20 minutes', passing_score: 70 })
  const [markingScheme, setMarkingScheme] = useState<MarkingScheme>(defaultMarkingScheme)
  const [questions, setQuestions] = useState<QuestionDraft[]>([blankQuestion()])
  const [questionSource, setQuestionSource] = useState<'manual' | 'ai'>('manual')
  const [aiForm, setAiForm] = useState({ topic: '', subtopics: '', count: 10, difficulty: 'Mixed' })

  const setTab = (tab: AdminTab, courseId?: string) => {
    setMessage('')
    if (courseId) {
      setMaterialForm(prev => ({ ...prev, id: '', course_id: courseId }))
      setSearchParams({ tab, courseId })
    } else {
      setSearchParams({ tab })
    }
  }

  const generateQuestions = async () => {
    if (!supabase) return
    if (!aiForm.topic.trim()) { setMessage('Enter the main topic before generating questions.'); return }
    setBusy(true); setMessage('AI is preparing a draft. Review every question and answer before publishing.')
    const selectedCourse = courses.find(course => course.id === testForm.course_id)
    const { data, error } = await supabase.functions.invoke('generate-test', {
      body: {
        topic: aiForm.topic.trim(),
        subtopics: aiForm.subtopics.split(/[,\n]/).map(value => value.trim()).filter(Boolean),
        count: Math.max(1, Math.min(20, Number(aiForm.count) || 1)),
        difficulty: aiForm.difficulty,
        question_mode: testForm.question_mode,
        course: selectedCourse ? `${selectedCourse.code}: ${selectedCourse.name}` : null,
      },
    })
    setBusy(false)
    if (error) { setMessage(`AI generation failed: ${error.message}. Check that the AI function is deployed and its API key is set.`); return }
    const generated = data as { title?: string; questions?: QuestionDraft[] } | null
    if (!generated?.questions?.length) { setMessage('AI returned no questions. Try a more specific topic.'); return }
    setQuestions(generated.questions.map(question => ({ prompt: question.prompt, options: question.options, correctIndices: question.correctIndices })))
    if (!testForm.title.trim() && generated.title) setTestForm(current => ({ ...current, title: generated.title! }))
    setMessage(`${generated.questions.length} AI draft questions are ready. Review and publish.`)
  }

  const load = useCallback(async () => {
    if (!supabase) return
    const [c, m, t] = await Promise.all([
      supabase.from('courses').select('id,code,name,level,description,instructor,created_at').order('name'),
      supabase.from('study_materials').select('id,course_id,title,type,description,download_url,created_at').order('created_at', { ascending: false }),
      supabase.from('tests').select('id,title,type,question_mode,course_id,is_published,created_at').order('created_at', { ascending: false }),
    ])

    let p = await supabase
      .from('material_reading_progress')
      .select('student_id,material_id,open_count,total_seconds,progress_percent,learning_outcome,learning_outcome_updated_at,updated_at')
      .order('updated_at', { ascending: false })

    if (p.error && p.error.message.includes('learning_outcome')) {
      const fallback = await supabase
        .from('material_reading_progress')
        .select('student_id,material_id,open_count,total_seconds,progress_percent,updated_at')
        .order('updated_at', { ascending: false })
      p = fallback as typeof p
    }

    const error = c.error || m.error || t.error || p.error
    if (error) setMessage(error.message)
    if (c.data) setCourses(c.data as Course[])
    if (m.data) setMaterials(m.data as Material[])
    if (t.data) setTests(t.data as TestRow[])
    if (p.data?.length) {
      const studentIds = [...new Set(p.data.map(row => row.student_id))]
      const materialIds = [...new Set(p.data.map(row => row.material_id))]
      const [profiles, viewedMaterials] = await Promise.all([
        supabase.from('profiles').select('id,name,email').in('id', studentIds),
        supabase.from('study_materials').select('id,title').in('id', materialIds),
      ])
      const profileById = new Map((profiles.data || []).map(row => [row.id, row]))
      const materialById = new Map((viewedMaterials.data || []).map(row => [row.id, row]))
      setReadingReports(p.data.map(row => ({
        ...row,
        student_name: profileById.get(row.student_id)?.name || 'Student',
        student_email: profileById.get(row.student_id)?.email || '',
        material_title: materialById.get(row.material_id)?.title || 'Study material',
      })))
    } else if (p.data) setReadingReports([])
  }, [])

  useEffect(() => { void load() }, [load])

  if (authLoading) return <div className="p-8 text-slate-500">Loading admin access…</div>
  if (!isAuthenticated || role !== 'admin') {
    return (
      <section className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-navy-light dark:bg-navy-card">
        <h1 className="text-xl font-bold text-navy dark:text-canvas">Admin access required</h1>
        <p className="mt-2 text-sm text-slate-500">Only the separately approved administrator account can manage courses, materials, and tests.</p>
        <Link className="mt-4 inline-block rounded-lg bg-teal px-4 py-2 text-sm font-bold text-white" to="/admin/login">Admin sign in</Link>
      </section>
    )
  }
  if (!supabase) return <div className="p-8">Connect Supabase before using the admin panel.</div>

  const saveCourse = async (event: FormEvent) => {
    const db = supabase
    if (!db) return
    event.preventDefault(); setBusy(true); setMessage('')
    const id = courseForm.id.trim() || courseForm.code.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')
    const savedCode = courseForm.code.trim()
    const savedName = courseForm.name.trim()
    const isUpdate = Boolean(courseForm.id)
    const { error } = await db.from('courses').upsert({
      id,
      code: savedCode,
      name: savedName,
      level: courseForm.level.trim(),
      description: courseForm.description?.trim() || null,
      instructor: courseForm.instructor?.trim() || null,
    })
    setBusy(false)
    setMessage(error ? error.message : isUpdate ? 'Course updated.' : `Course "${savedCode} · ${savedName}" created with an empty materials section.`)
    if (!error) {
      if (!isUpdate) setLastAddedCourse({ id, code: savedCode, name: savedName })
      setCourseForm({ id: '', code: '', name: '', level: '', description: '', instructor: '' })
      await load()
      await refreshCatalog()
    }
  }

  const saveMaterial = async (event: FormEvent) => {
    const db = supabase
    if (!db) return
    event.preventDefault(); setBusy(true); setMessage('')
    let filePath = materialForm.download_url || null
    if (selectedPdf) {
      const isPdf = selectedPdf.type === 'application/pdf' || selectedPdf.name.toLowerCase().endsWith('.pdf')
      if (!isPdf || selectedPdf.size > 50 * 1024 * 1024) {
        setBusy(false); setMessage('Choose a PDF file smaller than 50 MB.'); return
      }
      const safeName = selectedPdf.name.replace(/[^a-zA-Z0-9._-]/g, '-')
      filePath = `${activeMaterialCourseId}/${crypto.randomUUID()}-${safeName}`
      const { error: uploadError } = await db.storage.from('study-materials').upload(filePath, selectedPdf, { contentType: 'application/pdf' })
      if (uploadError) { setBusy(false); setMessage(uploadError.message); return }
    }
    const { error } = await db.from('study_materials').upsert({
      id: materialForm.id || crypto.randomUUID(),
      course_id: activeMaterialCourseId,
      title: materialForm.title.trim(),
      type: materialForm.type.trim() || 'PDF',
      description: materialForm.description.trim() || null,
      download_url: filePath,
    })
    if (error && selectedPdf && filePath) await db.storage.from('study-materials').remove([filePath])
    setBusy(false)
    const selectedCourse = courses.find(c => c.id === activeMaterialCourseId)
    setMessage(error ? error.message : materialForm.id ? 'Study material updated.' : `Study material added to ${selectedCourse ? `${selectedCourse.code} · ${selectedCourse.name}` : 'selected course'}.`)
    if (!error) {
      setMaterialForm(prev => ({ id: '', course_id: prev.course_id, title: '', type: 'PDF', description: '', download_url: '' }))
      setSelectedPdf(null)
      await load()
      await refreshCatalog()
    }
  }

  const saveTest = async (event: FormEvent) => {
    const db = supabase
    if (!db) return
    event.preventDefault(); setBusy(true); setMessage('')
    const id = testForm.id.trim() || `test-${crypto.randomUUID()}`
    if (questions.some(q => testForm.question_mode === 'MCQ' ? q.correctIndices.length !== 1 : q.correctIndices.length === 0)) {
      setBusy(false)
      setMessage(testForm.question_mode === 'MCQ' ? 'Choose exactly one correct option for every MCQ question.' : 'Select at least one correct option for every MSQ question.')
      return
    }
    const activeScheme = testForm.question_mode === 'MCQ' ? { ...markingScheme, correct_unmarked: 0, wrong_unmarked: 0 } : markingScheme
    const { error: testError } = await db.from('tests').insert({
      id,
      title: testForm.title.trim(),
      type: testForm.type,
      question_mode: testForm.question_mode,
      course_id: testForm.course_id || null,
      questions_count: questions.length,
      duration: testForm.duration.trim(),
      passing_score: testForm.passing_score,
      marking_scheme: activeScheme,
      is_published: false,
    })
    if (testError) { setBusy(false); setMessage(testError.message); return }
    const questionRows = questions.map((q, i) => ({ id: `${id}-q${i + 1}`, test_id: id, prompt: q.prompt, options: q.options, points: 1, sort_order: i + 1 }))
    const { error: qError } = await db.from('test_questions').insert(questionRows)
    const { error: aError } = qError ? { error: qError } : await db.from('test_answer_keys').insert(questions.map((q, i) => ({ question_id: `${id}-q${i + 1}`, correct_option: q.correctIndices[0], correct_options: q.correctIndices })))
    if (qError || aError) { setBusy(false); setMessage(`Test saved as draft, but its questions need attention: ${(qError || aError)?.message}`); return }
    const { error: publishError } = await db.from('tests').update({ is_published: true }).eq('id', id)
    setBusy(false)
    setMessage(publishError ? `Questions saved, but publish failed: ${publishError.message}` : 'Test published and available to signed-in students.')
    if (!publishError) {
      setTestForm({ id: '', title: '', course_id: '', type: 'Quiz', question_mode: 'MSQ', duration: '20 minutes', passing_score: 70 })
      setQuestions([blankQuestion()])
      setMarkingScheme(defaultMarkingScheme)
      await load()
    }
  }

  const deleteMaterial = async (id: string) => {
    if (!supabase) return
    const { error } = await supabase.from('study_materials').delete().eq('id', id)
    setMessage(error?.message || 'Material deleted.')
    if (!error) { await load(); await refreshCatalog() }
  }

  const deleteCourse = async (id: string) => {
    if (!supabase || !window.confirm('Delete this course? Its linked materials, units, and enrollments may also be removed.')) return
    const { error } = await supabase.from('courses').delete().eq('id', id)
    setMessage(error?.message || 'Course deleted.')
    if (!error) { await load(); await refreshCatalog() }
  }

  const deleteTest = async (id: string) => {
    if (!supabase || !window.confirm('Delete this test and its questions?')) return
    const { error } = await supabase.from('tests').delete().eq('id', id)
    setMessage(error?.message || 'Test deleted.')
    if (!error) await load()
  }

  const tabs: { id: AdminTab; label: string; icon: typeof BookOpen; count?: number }[] = [
    { id: 'courses', label: 'Courses Offered', icon: BookOpen, count: courses.length },
    { id: 'materials', label: 'Study Materials', icon: FileText, count: materials.length },
    { id: 'tests', label: 'Tests to Give', icon: ClipboardList, count: tests.length },
    { id: 'reading', label: 'Reading Activity', icon: BarChart3, count: readingReports.length },
  ]

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <header className="space-y-2 border-b border-slate-200 pb-4 dark:border-navy-light/40">
        <p className="text-xs font-bold uppercase tracking-widest text-gold">Admin Control Panel &bull; Add / Edit / Remove</p>
        <h1 className="text-2xl font-bold text-navy dark:text-canvas sm:text-3xl">Add or remove content</h1>
        <p className="text-sm text-slate-500">Pick a section below to add, edit, or remove items cleanly.</p>

        {/* Section Tabs */}
        <div className="flex flex-wrap gap-2 pt-2" role="tablist" aria-label="Admin content sections">
          {tabs.map(({ id, label, icon: Icon, count }) => {
            const active = activeTab === id
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-navy text-white dark:bg-gold dark:text-navy shadow-xs'
                    : 'border border-slate-200 bg-white text-slate-600 hover:border-teal hover:text-navy dark:border-navy-light dark:bg-navy-card dark:text-slate-300'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
                {typeof count === 'number' && (
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${active ? 'bg-white/20 dark:bg-navy/15' : 'bg-slate-100 dark:bg-navy'}`}>
                    {count}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </header>

      {message && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal/30 bg-teal/10 p-3 text-sm text-navy dark:text-canvas">
          <span>{message}</span>
          {activeTab === 'courses' && lastAddedCourse && (
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              <Link to={`/courses/${lastAddedCourse.id}`} className="rounded-lg bg-white px-3 py-1.5 text-navy border border-slate-200 hover:border-teal">
                Open Course
              </Link>
              <button
                type="button"
                onClick={() => setTab('materials', lastAddedCourse.id)}
                className="rounded-lg bg-teal px-3 py-1.5 text-white hover:bg-teal-dark cursor-pointer"
              >
                + Add Material to {lastAddedCourse.code}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ================= TAB 1: COURSES OFFERED ================= */}
      {activeTab === 'courses' && (
        <section className="space-y-6">
          <form onSubmit={saveCourse} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-navy-light dark:bg-navy-card">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-bold text-navy dark:text-canvas">
                <BookOpen className="h-4 w-4 text-teal" />
                {courseForm.id ? `Edit Course (${courseForm.code})` : 'Add a Course'}
              </h2>
              {courseForm.id && (
                <button
                  type="button"
                  onClick={() => setCourseForm({ id: '', code: '', name: '', level: '', description: '', instructor: '' })}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-navy cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" /> Cancel edit
                </button>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Course code *
                <input
                  className={`${fieldClass} mt-1`}
                  placeholder="e.g. ME-101"
                  required
                  value={courseForm.code}
                  onChange={e => setCourseForm({ ...courseForm, code: e.target.value })}
                />
              </label>

              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Category / Level *
                <input
                  className={`${fieldClass} mt-1`}
                  placeholder="e.g. Core, Class 12, Physics"
                  required
                  value={courseForm.level}
                  onChange={e => setCourseForm({ ...courseForm, level: e.target.value })}
                />
              </label>
            </div>

            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Course name *
              <input
                className={`${fieldClass} mt-1`}
                placeholder="e.g. Mechanics of Solids"
                required
                value={courseForm.name}
                onChange={e => setCourseForm({ ...courseForm, name: e.target.value })}
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Instructor (optional)
                <input
                  className={`${fieldClass} mt-1`}
                  placeholder="e.g. Suraj Gupta"
                  value={courseForm.instructor || ''}
                  onChange={e => setCourseForm({ ...courseForm, instructor: e.target.value })}
                />
              </label>

              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Short description (optional)
                <input
                  className={`${fieldClass} mt-1`}
                  placeholder="One-line summary for students"
                  value={courseForm.description || ''}
                  onChange={e => setCourseForm({ ...courseForm, description: e.target.value })}
                />
              </label>
            </div>

            <button
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-lg bg-teal px-4 py-2 text-xs font-bold text-white hover:bg-teal-dark disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              {busy ? 'Saving…' : courseForm.id ? 'Update course' : 'Add course'}
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-navy-light dark:bg-navy-card space-y-3">
            <h3 className="text-sm font-bold text-navy dark:text-canvas">Courses Offered ({courses.length})</h3>
            {courses.length === 0 ? (
              <p className="text-xs text-slate-500">No courses yet. Add your first course above.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-navy-light/40">
                {courses.map(c => (
                  <div key={c.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <button
                      type="button"
                      onClick={() => setCourseForm(c)}
                      className="min-w-0 flex-1 text-left text-navy hover:text-teal dark:text-canvas cursor-pointer"
                    >
                      <div className="truncate">
                        <span className="font-bold text-teal">{c.code}</span> &middot; {c.name}{' '}
                        <span className="text-xs text-slate-400">({c.level})</span>
                      </div>
                      {c.created_at && (
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Uploaded: {formatUploadDateTime(c.created_at)}
                        </div>
                      )}
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setCourseForm(c)}
                        className="text-xs font-semibold text-teal hover:underline cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${c.name}`}
                        onClick={() => void deleteCourse(c.id)}
                        className="rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* ================= TAB 2: STUDY MATERIALS ================= */}
      {activeTab === 'materials' && (
        <section className="space-y-6">
          {courses.length === 0 ? (
            <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50/70 p-6 text-center space-y-3 dark:bg-navy-card">
              <h2 className="text-base font-bold text-navy dark:text-canvas">Create a course first</h2>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Study materials belong inside a course. Create your course first, then come back here to add materials to it.
              </p>
              <button
                type="button"
                onClick={() => setTab('courses')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal px-4 py-2 text-xs font-bold text-white hover:bg-teal-dark cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Go to Add Course
              </button>
            </div>
          ) : (
            <form onSubmit={saveMaterial} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-navy-light dark:bg-navy-card">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-bold text-navy dark:text-canvas">
                  <FileText className="h-4 w-4 text-teal" />
                  {materialForm.id ? 'Edit Study Material' : 'Add Study Material'}
                </h2>
                {materialForm.id && (
                  <button
                    type="button"
                    onClick={() => {
                      setMaterialForm(prev => ({ id: '', course_id: prev.course_id, title: '', type: 'PDF', description: '', download_url: '' }))
                      setSelectedPdf(null)
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-navy cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" /> Cancel edit
                  </button>
                )}
              </div>

              {/* Step 1: Ask which course first */}
              <div className="rounded-xl border border-teal/25 bg-teal/5 p-3.5 space-y-2">
                <label className="block text-xs font-bold text-navy dark:text-canvas">
                  Step 1: Which course should this material be added to? *
                  <select
                    required
                    className={`${fieldClass} mt-1.5`}
                    value={activeMaterialCourseId}
                    onChange={e => {
                      const nextId = e.target.value
                      setMaterialForm({ ...materialForm, course_id: nextId })
                      setSearchParams(nextId ? { tab: 'materials', courseId: nextId } : { tab: 'materials' })
                    }}
                  >
                    <option value="">Select a course…</option>
                    {courses.map(c => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}
                  </select>
                </label>
                {!activeMaterialCourseId && (
                  <p className="text-[11px] text-slate-500">
                    Choose a course above to unlock the material upload fields.
                  </p>
                )}
              </div>

              {/* Step 2: Material fields only shown after a course is chosen */}
              {activeMaterialCourseId && (
                <div className="space-y-4 pt-1">
                  <div className="text-xs font-bold text-navy dark:text-canvas">
                    Step 2: Material details for{' '}
                    <span className="text-teal">
                      {courses.find(c => c.id === activeMaterialCourseId)?.code} · {courses.find(c => c.id === activeMaterialCourseId)?.name}
                    </span>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Material title *
                      <input
                        required
                        className={`${fieldClass} mt-1`}
                        placeholder="e.g. Unit 1 Formula Sheet"
                        value={materialForm.title}
                        onChange={e => setMaterialForm({ ...materialForm, title: e.target.value })}
                      />
                    </label>

                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Material type
                      <input
                        className={`${fieldClass} mt-1`}
                        placeholder="PDF, Notes, Formula Sheet"
                        value={materialForm.type}
                        onChange={e => setMaterialForm({ ...materialForm, type: e.target.value })}
                      />
                    </label>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Upload PDF (max 50 MB)
                      <input
                        className={`${fieldClass} mt-1`}
                        type="file"
                        accept="application/pdf,.pdf"
                        onChange={e => setSelectedPdf(e.target.files?.[0] || null)}
                      />
                      {selectedPdf && <span className="mt-1 block text-[11px] text-teal">Selected: {selectedPdf.name}</span>}
                    </label>

                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Or paste external PDF URL
                      <input
                        className={`${fieldClass} mt-1`}
                        placeholder="https://..."
                        type="url"
                        value={materialForm.download_url.startsWith('http') ? materialForm.download_url : ''}
                        onChange={e => setMaterialForm({ ...materialForm, download_url: e.target.value })}
                      />
                    </label>
                  </div>

                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Short note (optional)
                    <input
                      className={`${fieldClass} mt-1`}
                      placeholder="Optional note for students"
                      value={materialForm.description}
                      onChange={e => setMaterialForm({ ...materialForm, description: e.target.value })}
                    />
                  </label>

                  <button
                    disabled={busy}
                    className="inline-flex items-center gap-2 rounded-lg bg-teal px-4 py-2 text-xs font-bold text-white hover:bg-teal-dark disabled:opacity-50 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {busy ? 'Saving…' : materialForm.id ? 'Update material' : 'Add material to selected course'}
                  </button>
                </div>
              )}
            </form>
          )}

          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-navy-light dark:bg-navy-card space-y-3">
            <h3 className="text-sm font-bold text-navy dark:text-canvas">
              {activeMaterialCourseId
                ? `Materials in ${courses.find(c => c.id === activeMaterialCourseId)?.code || 'selected course'}`
                : `All Study Materials (${materials.length})`}
            </h3>
            {(() => {
              const visibleMaterials = activeMaterialCourseId
                ? materials.filter(m => m.course_id === activeMaterialCourseId)
                : materials

              if (visibleMaterials.length === 0) {
                return (
                  <p className="text-xs text-slate-500">
                    {activeMaterialCourseId
                      ? 'This course has no study materials yet. Add one above.'
                      : 'No study materials yet.'}
                  </p>
                )
              }

              return (
                <div className="divide-y divide-slate-100 dark:divide-navy-light/40">
                  {visibleMaterials.map(m => {
                    const courseCode = courses.find(c => c.id === m.course_id)?.code
                    return (
                      <div key={m.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                        <button
                          type="button"
                          onClick={() => {
                            setMaterialForm({ id: m.id, course_id: m.course_id, title: m.title, type: m.type, description: m.description || '', download_url: m.download_url || '' })
                            setSelectedPdf(null)
                          }}
                          className="min-w-0 flex-1 text-left text-navy hover:text-teal dark:text-canvas cursor-pointer"
                        >
                          <div className="truncate">
                            {courseCode && <span className="mr-2 text-xs font-bold text-teal">{courseCode}</span>}
                            <span className="font-semibold">{m.title}</span>{' '}
                            <span className="text-xs text-slate-400">({m.type})</span>
                          </div>
                          {m.created_at && (
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              Uploaded: {formatUploadDateTime(m.created_at)}
                            </div>
                          )}
                        </button>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setMaterialForm({ id: m.id, course_id: m.course_id, title: m.title, type: m.type, description: m.description || '', download_url: m.download_url || '' })
                              setSelectedPdf(null)
                            }}
                            className="text-xs font-semibold text-teal hover:underline cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${m.title}`}
                            onClick={() => void deleteMaterial(m.id)}
                            className="rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )
            })()}
          </div>
        </section>
      )}

      {/* ================= TAB 3: TESTS TO GIVE ================= */}
      {activeTab === 'tests' && (
        <section className="space-y-6">
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-navy-light dark:bg-navy-card">
            <h2 className="flex items-center gap-2 text-base font-bold text-navy dark:text-canvas">
              <ClipboardList className="h-4 w-4 text-teal" />
              Create and publish a test
            </h2>

            <form onSubmit={saveTest} className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-2 dark:bg-navy">
                <span className="mr-1 text-xs font-semibold text-slate-500">Question method</span>
                <button type="button" onClick={() => setQuestionSource('manual')} className={`rounded-md px-3 py-1.5 text-xs font-bold cursor-pointer ${questionSource === 'manual' ? 'bg-teal text-white' : 'text-slate-600 dark:text-slate-300'}`}>Manual</button>
                <button type="button" onClick={() => setQuestionSource('ai')} className={`rounded-md px-3 py-1.5 text-xs font-bold cursor-pointer ${questionSource === 'ai' ? 'bg-teal text-white' : 'text-slate-600 dark:text-slate-300'}`}>Generate with AI</button>
              </div>

              {questionSource === 'ai' && (
                <fieldset className="space-y-3 rounded-lg border border-teal/30 p-3">
                  <legend className="px-1 text-xs font-bold text-navy dark:text-canvas">AI question draft</legend>
                  <input className={fieldClass} placeholder="Main topic, e.g. Stress and strain" value={aiForm.topic} onChange={e => setAiForm({ ...aiForm, topic: e.target.value })} />
                  <input className={fieldClass} placeholder="Subtopics (comma separated)" value={aiForm.subtopics} onChange={e => setAiForm({ ...aiForm, subtopics: e.target.value })} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs text-slate-500">Questions (1–20)<input className={`${fieldClass} mt-1`} type="number" min="1" max="20" value={aiForm.count} onChange={e => setAiForm({ ...aiForm, count: Number(e.target.value) })} /></label>
                    <label className="text-xs text-slate-500">Difficulty<select className={`${fieldClass} mt-1`} value={aiForm.difficulty} onChange={e => setAiForm({ ...aiForm, difficulty: e.target.value })}><option>Mixed</option><option>Easy</option><option>Medium</option><option>Hard</option></select></label>
                  </div>
                  <button type="button" disabled={busy} onClick={() => void generateQuestions()} className="rounded-lg bg-teal px-4 py-2 text-xs font-bold text-white disabled:opacity-50 cursor-pointer">{busy ? 'Generating…' : 'Generate draft questions'}</button>
                </fieldset>
              )}

              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Test title *
                <input required className={`${fieldClass} mt-1`} placeholder="e.g. Unit 1 Quiz" value={testForm.title} onChange={e => setTestForm({ ...testForm, title: e.target.value })} />
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Course
                  <select className={`${fieldClass} mt-1`} value={testForm.course_id} onChange={e => setTestForm({ ...testForm, course_id: e.target.value })}>
                    <option value="">General test (no course)</option>
                    {courses.map(c => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}
                  </select>
                </label>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Question mode
                  <select
                    className={`${fieldClass} mt-1`}
                    value={testForm.question_mode}
                    onChange={e => {
                      const mode = e.target.value as 'MCQ' | 'MSQ'
                      setTestForm({ ...testForm, question_mode: mode })
                      setMarkingScheme(mode === 'MCQ' ? { ...defaultMarkingScheme, correct_unmarked: 0, wrong_unmarked: 0 } : defaultMarkingScheme)
                    }}
                  >
                    <option value="MCQ">MCQ · one correct option</option>
                    <option value="MSQ">MSQ · multiple correct options</option>
                  </select>
                </label>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Test type
                  <select className={`${fieldClass} mt-1`} value={testForm.type} onChange={e => setTestForm({ ...testForm, type: e.target.value })}>
                    <option>Quiz</option>
                    <option>Unit Assessment</option>
                    <option>Final Exam</option>
                  </select>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Duration
                    <input className={`${fieldClass} mt-1`} placeholder="20 minutes" value={testForm.duration} onChange={e => setTestForm({ ...testForm, duration: e.target.value })} />
                  </label>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Pass (%)
                    <input className={`${fieldClass} mt-1`} type="number" min="0" max="100" value={testForm.passing_score} onChange={e => setTestForm({ ...testForm, passing_score: Number(e.target.value) })} />
                  </label>
                </div>
              </div>

              <details className="rounded-lg border border-slate-200 p-3 dark:border-navy-light">
                <summary className="cursor-pointer text-xs font-bold text-navy dark:text-canvas">
                  Marking scheme (optional — using {testForm.question_mode} defaults)
                </summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {([
                    ['correct_selected', 'Correct ticked'],
                    ['wrong_crossed', 'Wrong crossed'],
                    ['correct_crossed', 'Correct crossed'],
                    ['wrong_selected', 'Wrong ticked'],
                    ['correct_unmarked', 'Correct blank'],
                    ['wrong_unmarked', 'Wrong blank'],
                  ] as const)
                    .filter(([key]) => testForm.question_mode === 'MSQ' || (key !== 'wrong_crossed' && key !== 'correct_crossed'))
                    .map(([key, label]) => (
                      <label key={key} className="text-xs text-slate-500">
                        {label}
                        <input className={`${fieldClass} mt-1`} type="number" step="1" value={markingScheme[key]} onChange={e => setMarkingScheme({ ...markingScheme, [key]: Number(e.target.value) })} />
                      </label>
                    ))}
                </div>
              </details>

              <div className="space-y-3">
                <div className="text-xs font-bold text-slate-600 dark:text-slate-300">Questions ({questions.length})</div>
                {questions.map((q, qi) => (
                  <fieldset key={qi} className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-navy-light">
                    <legend className="px-1 text-xs font-bold text-navy dark:text-canvas">
                      Question {qi + 1} · {testForm.question_mode === 'MCQ' ? 'pick 1 correct' : 'pick all correct'}
                    </legend>
                    <input required className={fieldClass} placeholder="Question prompt" value={q.prompt} onChange={e => setQuestions(questions.map((x, i) => i === qi ? { ...x, prompt: e.target.value } : x))} />
                    <div className="grid gap-2 sm:grid-cols-2">
                      {q.options.map((op, oi) => (
                        <div key={oi} className="flex gap-2">
                          <input required className={fieldClass} placeholder={`Option ${oi + 1}`} value={op} onChange={e => setQuestions(questions.map((x, i) => i === qi ? { ...x, options: x.options.map((v, j) => j === oi ? e.target.value : v) } : x))} />
                          <label className="flex shrink-0 items-center gap-1 text-xs text-slate-500">
                            <input
                              type={testForm.question_mode === 'MCQ' ? 'radio' : 'checkbox'}
                              name={`correct-${qi}`}
                              checked={q.correctIndices.includes(oi)}
                              onChange={() => setQuestions(questions.map((x, i) => i === qi ? { ...x, correctIndices: testForm.question_mode === 'MCQ' ? [oi] : x.correctIndices.includes(oi) ? x.correctIndices.filter(index => index !== oi) : [...x.correctIndices, oi] } : x))}
                            />
                            Correct
                          </label>
                        </div>
                      ))}
                    </div>
                  </fieldset>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setQuestions([...questions, blankQuestion()])} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-navy dark:border-navy-light dark:text-canvas cursor-pointer">
                  + Add question
                </button>
                <button type="submit" disabled={busy} className="rounded-lg bg-teal px-4 py-2 text-xs font-bold text-white hover:bg-teal-dark disabled:opacity-50 cursor-pointer">
                  {busy ? 'Publishing…' : 'Publish test'}
                </button>
              </div>
            </form>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-navy-light dark:bg-navy-card space-y-3">
            <h3 className="text-sm font-bold text-navy dark:text-canvas">Tests to Give ({tests.length})</h3>
            {tests.length === 0 ? (
              <p className="text-xs text-slate-500">No tests yet. Create one above.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-navy-light/40">
                {tests.map(t => (
                  <div key={t.id} className="flex items-center justify-between gap-2 py-2.5 text-sm text-slate-600 dark:text-slate-300">
                    <div>
                      <div><strong className="text-navy dark:text-canvas">{t.title}</strong> · {t.question_mode}</div>
                      {t.created_at && (
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Uploaded: {formatUploadDateTime(t.created_at)}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`text-xs font-semibold ${t.is_published ? 'text-teal' : 'text-amber-600'}`}>
                        {t.is_published ? 'Published' : 'Draft'}
                      </span>
                      <button
                        type="button"
                        aria-label={`Delete ${t.title}`}
                        onClick={() => void deleteTest(t.id)}
                        className="rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* ================= TAB 4: STUDENT PDF READING ACTIVITY ================= */}
      {activeTab === 'reading' && (
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-navy-light dark:bg-navy-card">
          <h2 className="text-base font-bold text-navy dark:text-canvas">Student PDF reading activity</h2>
          <p className="text-xs text-slate-500">Time counts while the PDF viewer is open in a visible browser tab. Progress is the furthest page position reached.</p>
          {readingReports.length === 0 ? (
            <p className="text-sm text-slate-500">No PDF reading activity yet.</p>
          ) : (
            <div className="space-y-2">
              {readingReports.map(row => (
                <article key={`${row.student_id}-${row.material_id}`} className="grid gap-1 rounded-lg border border-slate-200 p-3 text-sm dark:border-navy-light sm:grid-cols-2">
                  <strong className="text-navy dark:text-canvas">{row.student_name} <span className="font-normal text-slate-500">{row.student_email}</span></strong>
                  <span className="text-slate-600 dark:text-slate-300">{row.material_title} · Opened {row.open_count}× · {Math.floor(row.total_seconds / 60)}m {row.total_seconds % 60}s</span>
                  <span className="text-teal">Read {row.progress_percent}% · Remaining {100 - row.progress_percent}%</span>
                  <span className="text-xs text-slate-400">Updated {new Date(row.updated_at).toLocaleString()}</span>
                  {row.learning_outcome && (
                    <p className="sm:col-span-2 rounded bg-slate-50 dark:bg-navy p-2 text-xs text-slate-600 dark:text-slate-300">
                      <strong className="text-navy dark:text-canvas">Learning Outcome:</strong> {row.learning_outcome}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </main>
  )
}
