import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { BookOpen, FileText, ClipboardList, Plus, Trash2, Save } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useDashboard } from '../context/DashboardContext'
import { supabase } from '../services/supabaseClient'

type Course = { id: string; code: string; name: string; level: string; description: string | null; instructor: string | null }
type Material = { id: string; course_id: string; title: string; type: string; description: string | null; download_url: string | null }
type TestRow = { id: string; title: string; type: string; question_mode: 'MCQ' | 'MSQ'; course_id: string | null; is_published: boolean }
type ReadingReport = { student_id: string; material_id: string; open_count: number; total_seconds: number; progress_percent: number; updated_at: string; student_name: string; student_email: string; material_title: string }
type MarkingScheme = { correct_selected: number; wrong_selected: number; correct_crossed: number; wrong_crossed: number; correct_unmarked: number; wrong_unmarked: number }
type QuestionDraft = { prompt: string; options: string[]; correctIndices: number[] }
const defaultMarkingScheme: MarkingScheme = { correct_selected: 2, wrong_selected: -2, correct_crossed: -2, wrong_crossed: 1, correct_unmarked: -1, wrong_unmarked: 0 }
const blankQuestion = (): QuestionDraft => ({ prompt: '', options: ['', '', '', ''], correctIndices: [] })
const fieldClass = 'w-full rounded-lg border border-slate-200 dark:border-navy-light bg-white dark:bg-navy px-3 py-2 text-sm text-navy dark:text-canvas'

export function AdminContentPage() {
  const { isAuthenticated, role, authLoading, refreshCatalog } = useDashboard()
  const [courses, setCourses] = useState<Course[]>([])
  const [materials, setMaterials] = useState<Material[]>([])
  const [tests, setTests] = useState<TestRow[]>([])
  const [readingReports, setReadingReports] = useState<ReadingReport[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [courseForm, setCourseForm] = useState<Course>({ id: '', code: '', name: '', level: '', description: '', instructor: '' })
  const [materialForm, setMaterialForm] = useState({ id: '', course_id: '', title: '', type: 'PDF', description: '', download_url: '' })
  const [selectedPdf, setSelectedPdf] = useState<File | null>(null)
  const [testForm, setTestForm] = useState({ id: '', title: '', course_id: '', type: 'Quiz', question_mode: 'MSQ' as 'MCQ' | 'MSQ', duration: '20 minutes', passing_score: 70 })
  const [markingScheme, setMarkingScheme] = useState<MarkingScheme>(defaultMarkingScheme)
  const [questions, setQuestions] = useState<QuestionDraft[]>([blankQuestion()])
  const [questionSource, setQuestionSource] = useState<'manual' | 'ai'>('manual')
  const [aiForm, setAiForm] = useState({ topic: '', subtopics: '', count: 10, difficulty: 'Mixed' })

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
    setMessage(`${generated.questions.length} AI draft questions are ready. Check the marked correct answers, edit anything needed, then publish.`)
  }

  const load = useCallback(async () => {
    if (!supabase) return
    const [c, m, t, p] = await Promise.all([
      supabase.from('courses').select('id,code,name,level,description,instructor').order('name'),
      supabase.from('study_materials').select('id,course_id,title,type,description,download_url').order('created_at', { ascending: false }),
      supabase.from('tests').select('id,title,type,question_mode,course_id,is_published').order('created_at', { ascending: false }),
      supabase.from('material_reading_progress').select('student_id,material_id,open_count,total_seconds,progress_percent,updated_at').order('updated_at', { ascending: false }),
    ])
    const error = c.error || m.error || t.error || p.error
    if (error) setMessage(error.message)
    if (c.data) setCourses(c.data as Course[])
    if (m.data) setMaterials(m.data as Material[])
    if (t.data) setTests(t.data as TestRow[])
    if (p.data?.length) {
      const studentIds = [...new Set(p.data.map(row=>row.student_id))]
      const materialIds = [...new Set(p.data.map(row=>row.material_id))]
      const [profiles, viewedMaterials] = await Promise.all([
        supabase.from('profiles').select('id,name,email').in('id', studentIds),
        supabase.from('study_materials').select('id,title').in('id', materialIds),
      ])
      const profileById = new Map((profiles.data||[]).map(row=>[row.id,row]))
      const materialById = new Map((viewedMaterials.data||[]).map(row=>[row.id,row]))
      setReadingReports(p.data.map(row=>({ ...row, student_name:profileById.get(row.student_id)?.name||'Student', student_email:profileById.get(row.student_id)?.email||'', material_title:materialById.get(row.material_id)?.title||'Study material' })))
    } else if (p.data) setReadingReports([])
  }, [])

  useEffect(() => { void load() }, [load])

  if (authLoading) return <div className="p-8 text-slate-500">Loading admin access…</div>
  if (!isAuthenticated || role !== 'admin') return <section className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-navy-light dark:bg-navy-card"><h1 className="text-xl font-bold text-navy dark:text-canvas">Admin access required</h1><p className="mt-2 text-sm text-slate-500">Only the separately approved administrator account can manage courses, materials, and tests.</p><Link className="mt-4 inline-block rounded-lg bg-teal px-4 py-2 text-sm font-bold text-white" to="/admin/login">Admin sign in</Link></section>
  if (!supabase) return <div className="p-8">Connect Supabase before using the admin panel.</div>

  const saveCourse = async (event: FormEvent) => {
    const db = supabase
    if (!db) return
    event.preventDefault(); setBusy(true); setMessage('')
    const id = courseForm.id.trim() || courseForm.code.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')
    const { error } = await db.from('courses').upsert({ ...courseForm, id, description: courseForm.description || null, instructor: courseForm.instructor || null })
    setBusy(false); setMessage(error ? error.message : 'Course saved.'); if (!error) { setCourseForm({ id: '', code: '', name: '', level: '', description: '', instructor: '' }); await load(); await refreshCatalog() }
  }

  const saveMaterial = async (event: FormEvent) => {
    const db = supabase
    if (!db) return
    event.preventDefault(); setBusy(true); setMessage('')
    let filePath = materialForm.download_url || null
    if (selectedPdf) {
      if (selectedPdf.type !== 'application/pdf' || selectedPdf.size > 50 * 1024 * 1024) { setBusy(false); setMessage('Choose a PDF file smaller than 50 MB.'); return }
      const safeName = selectedPdf.name.replace(/[^a-zA-Z0-9._-]/g, '-')
      filePath = `${materialForm.course_id}/${crypto.randomUUID()}-${safeName}`
      const { error: uploadError } = await db.storage.from('study-materials').upload(filePath, selectedPdf, { contentType: 'application/pdf' })
      if (uploadError) { setBusy(false); setMessage(uploadError.message); return }
    }
    const { error } = await db.from('study_materials').upsert({ ...materialForm, id: materialForm.id || crypto.randomUUID(), description: materialForm.description || null, download_url: filePath })
    if (error && selectedPdf && filePath) await db.storage.from('study-materials').remove([filePath])
    setBusy(false); setMessage(error ? error.message : 'Material saved.'); if (!error) { setMaterialForm({ id: '', course_id: '', title: '', type: 'PDF', description: '', download_url: '' }); setSelectedPdf(null); await load(); await refreshCatalog() }
  }

  const saveTest = async (event: FormEvent) => {
    const db = supabase
    if (!db) return
    event.preventDefault(); setBusy(true); setMessage('')
    const id = testForm.id.trim() || `test-${crypto.randomUUID()}`
    if (questions.some(q => testForm.question_mode === 'MCQ' ? q.correctIndices.length !== 1 : q.correctIndices.length === 0)) { setBusy(false); setMessage(testForm.question_mode === 'MCQ' ? 'Choose exactly one correct option for every MCQ question.' : 'Select at least one correct option for every MSQ question.'); return }
    const activeScheme = testForm.question_mode === 'MCQ' ? { ...markingScheme, correct_unmarked: 0, wrong_unmarked: 0 } : markingScheme
    const { error: testError } = await db.from('tests').insert({ id, title: testForm.title, type: testForm.type, question_mode: testForm.question_mode, course_id: testForm.course_id || null, questions_count: questions.length, duration: testForm.duration, passing_score: testForm.passing_score, marking_scheme: activeScheme, is_published: false })
    if (testError) { setBusy(false); setMessage(testError.message); return }
    const questionRows = questions.map((q, i) => ({ id: `${id}-q${i + 1}`, test_id: id, prompt: q.prompt, options: q.options, points: 1, sort_order: i + 1 }))
    const { error: qError } = await db.from('test_questions').insert(questionRows)
    const { error: aError } = qError ? { error: qError } : await db.from('test_answer_keys').insert(questions.map((q, i) => ({ question_id: `${id}-q${i + 1}`, correct_option: q.correctIndices[0], correct_options: q.correctIndices })))
    if (qError || aError) { setBusy(false); setMessage(`Test is saved as draft, but its questions need attention: ${(qError || aError)?.message}`); return }
    const { error: publishError } = await db.from('tests').update({ is_published: true }).eq('id', id)
    setBusy(false); setMessage(publishError ? `Questions saved, but publish failed: ${publishError.message}` : 'Test published and available to signed-in students.')
    if (!publishError) { setTestForm({ id: '', title: '', course_id: '', type: 'Quiz', question_mode: 'MSQ', duration: '20 minutes', passing_score: 70 }); setQuestions([blankQuestion()]); setMarkingScheme(defaultMarkingScheme); await load() }
  }

  const deleteMaterial = async (id: string) => { if (!supabase) return; const { error } = await supabase.from('study_materials').delete().eq('id', id); setMessage(error?.message || 'Material deleted.'); if (!error) { await load(); await refreshCatalog() } }
  const deleteCourse = async (id: string) => { if (!supabase || !window.confirm('Delete this course? Its linked materials, units, and enrollments may also be removed.')) return; const { error } = await supabase.from('courses').delete().eq('id', id); setMessage(error?.message || 'Course deleted.'); if (!error) { await load(); await refreshCatalog() } }
  const deleteTest = async (id: string) => { if (!supabase || !window.confirm('Delete this test and its questions?')) return; const { error } = await supabase.from('tests').delete().eq('id', id); setMessage(error?.message || 'Test deleted.'); if (!error) { await load() } }

  return <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
    <header><p className="text-xs font-bold uppercase tracking-widest text-gold">Admin Control Panel &bull; Add / Edit / Remove</p><h1 className="mt-1 text-3xl font-bold text-navy dark:text-canvas">Add or remove content</h1><p className="mt-2 text-sm text-slate-500">Add or remove Courses Offered, Study materials to be given, and Tests to Give.</p></header>
    {message && <div role="status" className="rounded-lg border border-teal/30 bg-teal/10 p-3 text-sm text-navy dark:text-canvas">{message}</div>}
    <section className="grid gap-6 lg:grid-cols-2">
      <form onSubmit={saveCourse} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-navy-light dark:bg-navy-card"><h2 className="flex items-center gap-2 text-lg font-bold text-navy dark:text-canvas"><BookOpen className="h-5 w-5 text-teal"/>Courses Offered — Add or remove</h2><p className="text-xs text-slate-500">Enter an existing ID to update that course; leave ID blank to create one from the course code.</p><input className={fieldClass} placeholder="Course code, e.g. ME-101" required value={courseForm.code} onChange={e=>setCourseForm({...courseForm,code:e.target.value})}/><input className={fieldClass} placeholder="Course name" required value={courseForm.name} onChange={e=>setCourseForm({...courseForm,name:e.target.value})}/><input className={fieldClass} placeholder="ID (optional, for editing)" value={courseForm.id} onChange={e=>setCourseForm({...courseForm,id:e.target.value})}/><input className={fieldClass} placeholder="Category or level (set by you)" required value={courseForm.level} onChange={e=>setCourseForm({...courseForm,level:e.target.value})}/><input className={fieldClass} placeholder="Instructor (optional)" value={courseForm.instructor || ''} onChange={e=>setCourseForm({...courseForm,instructor:e.target.value})}/><textarea className={fieldClass} placeholder="Short description (optional)" value={courseForm.description || ''} onChange={e=>setCourseForm({...courseForm,description:e.target.value})}/><button disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-teal px-4 py-2 text-sm font-bold text-white disabled:opacity-50"><Save className="h-4 w-4"/>Save course</button><div className="space-y-2 border-t border-slate-100 pt-3 dark:border-navy-light">{courses.map(c=><div key={c.id} className="flex items-center justify-between gap-2 text-sm"><button type="button" className="truncate text-left text-navy hover:text-teal dark:text-canvas" onClick={()=>setCourseForm(c)}>{c.code} · {c.name}</button><button type="button" aria-label={`Delete ${c.name}`} onClick={()=>void deleteCourse(c.id)} className="rounded p-1 text-rose-500 hover:bg-rose-50"><Trash2 className="h-4 w-4"/></button></div>)}</div></form>
      <form onSubmit={saveMaterial} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-navy-light dark:bg-navy-card"><h2 className="flex items-center gap-2 text-lg font-bold text-navy dark:text-canvas"><FileText className="h-5 w-5 text-teal"/>Study materials to be given — Add or remove</h2><select required className={fieldClass} value={materialForm.course_id} onChange={e=>setMaterialForm({...materialForm,course_id:e.target.value})}><option value="">Choose course</option>{courses.map(c=><option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</select><input required className={fieldClass} placeholder="Material title" value={materialForm.title} onChange={e=>setMaterialForm({...materialForm,title:e.target.value})}/><input className={fieldClass} placeholder="Type (PDF, notes, link…)" value={materialForm.type} onChange={e=>setMaterialForm({...materialForm,type:e.target.value})}/><label className="block text-sm text-slate-500">Upload PDF (max 50 MB)<input className={`${fieldClass} mt-1`} type="file" accept="application/pdf,.pdf" onChange={e=>setSelectedPdf(e.target.files?.[0] || null)}/></label>{selectedPdf && <p className="text-xs text-teal">Selected: {selectedPdf.name}</p>}<input className={fieldClass} placeholder="Or paste an external PDF URL" type="url" value={materialForm.download_url.startsWith('http')?materialForm.download_url:''} onChange={e=>setMaterialForm({...materialForm,download_url:e.target.value})}/><textarea className={fieldClass} placeholder="Description (optional)" value={materialForm.description} onChange={e=>setMaterialForm({...materialForm,description:e.target.value})}/><button disabled={busy || courses.length===0} className="inline-flex items-center gap-2 rounded-lg bg-teal px-4 py-2 text-sm font-bold text-white disabled:opacity-50"><Plus className="h-4 w-4"/>{busy?'Saving…':materialForm.id?'Save material':'Add material'}</button><div className="space-y-2 border-t border-slate-100 pt-3 dark:border-navy-light">{materials.map(m=><div key={m.id} className="flex items-center justify-between gap-2 text-sm"><button type="button" onClick={()=>{setMaterialForm({id:m.id,course_id:m.course_id,title:m.title,type:m.type,description:m.description||'',download_url:m.download_url||''});setSelectedPdf(null)}} className="truncate text-left text-navy hover:text-teal dark:text-canvas">{m.title} · Edit</button><button type="button" aria-label={`Delete ${m.title}`} onClick={()=>void deleteMaterial(m.id)} className="rounded p-1 text-rose-500 hover:bg-rose-50"><Trash2 className="h-4 w-4"/></button></div>)}</div></form>
    </section>
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-navy-light dark:bg-navy-card">
      <h2 className="flex items-center gap-2 text-lg font-bold text-navy dark:text-canvas"><ClipboardList className="h-5 w-5 text-teal"/>Tests to Give — Create, publish, or remove</h2>
      <form onSubmit={saveTest} className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-2 dark:bg-navy">
          <span className="mr-1 text-xs font-semibold text-slate-500">Question method</span>
          <button type="button" onClick={()=>setQuestionSource('manual')} className={`rounded-md px-3 py-1.5 text-xs font-bold ${questionSource==='manual'?'bg-teal text-white':'text-slate-600 dark:text-slate-300'}`}>Add questions manually</button>
          <button type="button" onClick={()=>setQuestionSource('ai')} className={`rounded-md px-3 py-1.5 text-xs font-bold ${questionSource==='ai'?'bg-teal text-white':'text-slate-600 dark:text-slate-300'}`}>Generate with AI</button>
        </div>
        {questionSource==='ai' && <fieldset className="space-y-3 rounded-lg border border-teal/30 p-3">
          <legend className="px-1 text-sm font-bold text-navy dark:text-canvas">AI question draft</legend>
          <p className="text-xs text-slate-500">Give the topic and subtopics. AI creates editable draft questions; nothing is published until you review and publish.</p>
          <input className={fieldClass} placeholder="Main topic, e.g. Stress and strain" value={aiForm.topic} onChange={e=>setAiForm({...aiForm,topic:e.target.value})}/>
          <textarea className={fieldClass} placeholder="Subtopics separated by commas or new lines" value={aiForm.subtopics} onChange={e=>setAiForm({...aiForm,subtopics:e.target.value})}/>
          <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs text-slate-500">Number of questions (1–20)<input className={`${fieldClass} mt-1`} type="number" min="1" max="20" value={aiForm.count} onChange={e=>setAiForm({...aiForm,count:Number(e.target.value)})}/></label><label className="text-xs text-slate-500">Difficulty<select className={`${fieldClass} mt-1`} value={aiForm.difficulty} onChange={e=>setAiForm({...aiForm,difficulty:e.target.value})}><option>Mixed</option><option>Easy</option><option>Medium</option><option>Hard</option></select></label></div>
          <button type="button" disabled={busy} onClick={()=>void generateQuestions()} className="rounded-lg bg-teal px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{busy?'Generating…':'Generate draft questions'}</button>
        </fieldset>}
        <input required className={fieldClass} placeholder="Test title" value={testForm.title} onChange={e=>setTestForm({...testForm,title:e.target.value})}/>
        <div className="grid gap-3 sm:grid-cols-2">
          <select className={fieldClass} value={testForm.course_id} onChange={e=>setTestForm({...testForm,course_id:e.target.value})}><option value="">General test (no course)</option>{courses.map(c=><option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</select>
          <select className={fieldClass} value={testForm.type} onChange={e=>setTestForm({...testForm,type:e.target.value})}><option>Quiz</option><option>Unit Assessment</option><option>Final Exam</option></select>
          <select className={fieldClass} aria-label="Question type" value={testForm.question_mode} onChange={e=>{const mode=e.target.value as 'MCQ'|'MSQ';setTestForm({...testForm,question_mode:mode});setMarkingScheme(mode==='MCQ'?{...defaultMarkingScheme,correct_unmarked:0,wrong_unmarked:0}:defaultMarkingScheme)}}><option value="MCQ">MCQ · one correct option</option><option value="MSQ">MSQ · multiple correct options</option></select>
          <input className={fieldClass} placeholder="Duration" value={testForm.duration} onChange={e=>setTestForm({...testForm,duration:e.target.value})}/>
          <label className="text-xs text-slate-500">Pass mark (%)<input className={`${fieldClass} mt-1`} type="number" min="0" max="100" value={testForm.passing_score} onChange={e=>setTestForm({...testForm,passing_score:Number(e.target.value)})}/></label>
        </div>
        <fieldset className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-navy-light">
          <legend className="px-1 text-sm font-bold text-navy dark:text-canvas">Custom marking scheme (marks per option)</legend>
          <p className="text-xs text-slate-500">{testForm.question_mode==='MCQ'?'MCQ defaults: correct answer +2, wrong answer −2, no answer 0.':'MSQ defaults: correct ✓ +2, wrong ✕ +1, correct ✕ −2, wrong ✓ −2, correct blank −1, wrong blank 0.'}</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{([['correct_selected','Correct option ticked'],['wrong_crossed','Wrong option crossed'],['correct_crossed','Correct option crossed'],['wrong_selected','Wrong option ticked'],['correct_unmarked','Correct option left blank'],['wrong_unmarked','Wrong option left blank']] as const).filter(([key])=>testForm.question_mode==='MSQ'||(key!=='wrong_crossed'&&key!=='correct_crossed')).map(([key,label])=><label key={key} className="text-xs text-slate-500">{label}<input className={`${fieldClass} mt-1`} type="number" step="1" value={markingScheme[key]} onChange={e=>setMarkingScheme({...markingScheme,[key]:Number(e.target.value)})}/></label>)}</div>
        </fieldset>
        <p className="text-xs font-semibold text-slate-500">Review or edit questions below before publishing</p>
        {questions.map((q, qi)=><fieldset key={qi} className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-navy-light"><legend className="px-1 text-sm font-bold text-navy dark:text-canvas">Question {qi+1} · {testForm.question_mode==='MCQ'?'select one correct option':'select every correct option'}</legend><input required className={fieldClass} placeholder="Question" value={q.prompt} onChange={e=>setQuestions(questions.map((x,i)=>i===qi?{...x,prompt:e.target.value}:x))}/>{q.options.map((op, oi)=><div key={oi} className="flex gap-2"><input required className={fieldClass} placeholder={`Option ${oi+1}`} value={op} onChange={e=>setQuestions(questions.map((x,i)=>i===qi?{...x,options:x.options.map((v,j)=>j===oi?e.target.value:v)}:x))}/><label className="flex shrink-0 items-center gap-1 text-xs text-slate-500"><input type={testForm.question_mode==='MCQ'?'radio':'checkbox'} name={`correct-${qi}`} checked={q.correctIndices.includes(oi)} onChange={()=>setQuestions(questions.map((x,i)=>i===qi?{...x,correctIndices:testForm.question_mode==='MCQ'?[oi]:x.correctIndices.includes(oi)?x.correctIndices.filter(index=>index!==oi):[...x.correctIndices,oi]}:x))}/>Correct</label></div>)}</fieldset>)}
        <div className="flex flex-wrap gap-2"><button type="button" onClick={()=>setQuestions([...questions,blankQuestion()])} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-navy dark:border-navy-light dark:text-canvas">Add question manually</button><button type="submit" disabled={busy} className="rounded-lg bg-teal px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{busy?'Saving…':'Review and publish test'}</button></div>
      </form>
      <div className="border-t border-slate-100 pt-3 dark:border-navy-light"><h3 className="mb-2 text-sm font-bold text-navy dark:text-canvas">Tests</h3>{tests.map(t=><div key={t.id} className="flex items-center justify-between gap-2 py-1 text-sm text-slate-600 dark:text-slate-300"><span>{t.title} · {t.question_mode}</span><div className="flex items-center gap-2"><span className={t.is_published?'text-teal':'text-amber-600'}>{t.is_published?'Published':'Draft'}</span><button type="button" aria-label={`Delete ${t.title}`} onClick={()=>void deleteTest(t.id)} className="rounded p-1 text-rose-500 hover:bg-rose-50"><Trash2 className="h-4 w-4"/></button></div></div>)}</div>
    </section>
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-navy-light dark:bg-navy-card"><h2 className="text-lg font-bold text-navy dark:text-canvas">Student PDF reading activity</h2><p className="text-xs text-slate-500">Time counts while the PDF viewer is open in a visible browser tab. Progress is the furthest page position reached.</p>{readingReports.length===0?<p className="text-sm text-slate-500">No PDF reading activity yet.</p>:<div className="space-y-2">{readingReports.map(row=><article key={`${row.student_id}-${row.material_id}`} className="grid gap-1 rounded-lg border border-slate-200 p-3 text-sm dark:border-navy-light sm:grid-cols-2"><strong className="text-navy dark:text-canvas">{row.student_name} <span className="font-normal text-slate-500">{row.student_email}</span></strong><span className="text-slate-600 dark:text-slate-300">{row.material_title} · Opened {row.open_count}× · {Math.floor(row.total_seconds/60)}m {row.total_seconds%60}s</span><span className="text-teal">Read {row.progress_percent}% · Remaining {100-row.progress_percent}%</span><span className="text-xs text-slate-400">Updated {new Date(row.updated_at).toLocaleString()}</span></article>)}</div>}</section>
  </main>
}
