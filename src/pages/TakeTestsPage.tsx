import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { supabase } from '../services/supabaseClient'
import { useDashboard } from '../context/DashboardContext'

type LiveQuestion = { id: string; prompt: string; options: string[] }
type OptionState = 'blank' | 'tick' | 'cross'
type LiveTest = { id: string; title: string; type: string; question_mode: 'MCQ' | 'MSQ'; duration: string; passing_score: number; course_id: string | null; questions_count: number; marking_scheme: Record<string, number> }

function LiveTests() {
  const { isAuthenticated, isAdminAccount, role, catalogCourses } = useDashboard()
  const isAdminView = role === 'admin'
  const [tests, setTests] = useState<LiveTest[]>([])
  const [questions, setQuestions] = useState<LiveQuestion[]>([])
  const [active, setActive] = useState<LiveTest | null>(null)
  const [answers, setAnswers] = useState<Record<string, OptionState[]>>({})
  const [result, setResult] = useState<{ score: number; total_score: number; percentage: number; status: string } | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let mounted = true
    const load = async () => {
      if (!supabase) { setLoading(false); return }
      const { data, error } = await supabase.from('tests').select('id,title,type,question_mode,duration,passing_score,course_id,questions_count,marking_scheme').eq('is_published', true).order('created_at', { ascending: false })
      if (mounted) { setTests((data || []) as LiveTest[]); setNotice(error?.message || ''); setLoading(false) }
    }
    void load()
    return () => { mounted = false }
  }, [])
  const start = async (test: LiveTest) => {
    if (!supabase) return
    if (isAdminAccount) { setNotice('Admin preview is read-only.'); return }
    if (!isAuthenticated) { setNotice('Please sign in before taking a test.'); return }
    setNotice('')
    const { data, error } = await supabase.from('test_questions').select('id,prompt,options').eq('test_id', test.id).order('sort_order')
    if (error) { setNotice(error.message); return }
    if (!data?.length) { setNotice('This test has no questions yet.'); return }
    setQuestions(data.map(q => ({ ...q, options: Array.isArray(q.options) ? q.options as string[] : [] })) as LiveQuestion[])
    setAnswers({}); setResult(null); setActive(test)
  }
  const submit = async () => {
    if (!supabase || !active) return
    setSaving(true); setNotice('')
    const { data, error } = await supabase.rpc('submit_mcq_test', { p_test_id: active.id, p_answers: answers })
    setSaving(false)
    if (error) { setNotice(error.message); return }
    const row = Array.isArray(data) ? data[0] : data
    if (row) setResult(row as { score: number; total_score: number; percentage: number; status: string })
    else setNotice('Test submitted, but no result was returned.')
  }
  const courseName = (id: string | null) => catalogCourses.find(c => c.id === id)?.name || 'General test'
  const toggleOption = (questionId: string, index: number, optionCount: number) => {
    const cycle: OptionState[] = ['blank', 'tick', 'cross']
    setAnswers(previous => {
      const next = [...(previous[questionId] || Array<OptionState>(optionCount).fill('blank'))]
      const current = next[index] || 'blank'
      next[index] = cycle[(cycle.indexOf(current) + 1) % cycle.length]
      return { ...previous, [questionId]: next }
    })
  }
  return <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
    <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
      <div>
        <h1 className="text-3xl font-bold text-navy dark:text-canvas">{isAdminView ? 'Tests to Give' : 'Take Tests'}</h1>
        <p className="mt-2 text-sm text-slate-500">
          {isAdminView
            ? 'Create, publish, or remove tests to give to students.'
            : 'Published tests are listed here. Your score is saved when you submit.'}
        </p>
      </div>
      {isAdminView && (
        <Link to="/admin?tab=tests" className="inline-flex items-center gap-1.5 rounded-xl bg-teal px-4 py-2 text-xs font-bold text-white hover:bg-teal-dark self-start sm:self-auto">
          <Plus className="h-4 w-4" />
          <span>Create or Remove Tests</span>
        </Link>
      )}
    </header>
    {notice && <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{notice}</div>}
    {!active && (loading ? <p className="text-sm text-slate-500">Loading published tests…</p> : tests.length ? <div className="space-y-3">{tests.map(t=><article key={t.id} className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-navy-light dark:bg-navy-card sm:flex-row sm:items-center"><div><p className="text-xs font-semibold text-teal">{courseName(t.course_id)} · {t.question_mode} {t.type}</p><h2 className="mt-1 font-bold text-navy dark:text-canvas">{t.title}</h2><p className="mt-1 text-xs text-slate-500">{t.questions_count} questions · {t.duration} · Pass mark {t.passing_score}%</p></div><button onClick={()=>void start(t)} disabled={isAdminAccount} className="rounded-lg bg-teal px-4 py-2 text-sm font-bold text-white disabled:opacity-60">{isAdminAccount ? 'Preview only' : 'Start test'}</button></article>)}</div> : <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center"><h2 className="font-bold text-navy dark:text-canvas">{isAdminView ? 'No tests created yet' : 'Tests will be added soon'}</h2><p className="mt-2 text-sm text-slate-500">{isAdminView ? 'Create and publish a test in Add / Remove Content so students can take it.' : 'When the admin publishes a test, it will appear here.'}</p>{isAdminView && <Link to="/admin?tab=tests" className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-teal px-4 py-2 text-xs font-bold text-white hover:bg-teal-dark"><Plus className="h-3.5 w-3.5" />Create Test</Link>}</div>)}
    {active && <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-navy-light dark:bg-navy-card"><button onClick={()=>{setActive(null);setResult(null)}} className="text-sm font-semibold text-teal">← Back to tests</button><div><h2 className="text-xl font-bold text-navy dark:text-canvas">{active.title}</h2><p className="text-xs text-slate-500">{courseName(active.course_id)} · {active.question_mode} · {active.duration}</p><p className="mt-2 text-xs text-slate-500">{active.question_mode==='MCQ'?'Choose one answer for each question.':'For each option click to cycle: blank → ✓ tick → ✕ cross → blank.'}</p></div>{result ? <div className="rounded-xl border border-teal/30 bg-teal/10 p-5"><h3 className="font-bold text-navy dark:text-canvas">{result.status}</h3><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Score: {result.score}/{result.total_score} · {result.percentage}%</p><p className="mt-2 text-xs text-slate-500">Your result has been saved.</p></div> : <><div className="space-y-4">{questions.map((q,i)=><fieldset key={q.id} disabled={isAdminAccount} className="space-y-2 rounded-lg border border-slate-200 p-4 dark:border-navy-light"><legend className="px-1 text-sm font-bold text-navy dark:text-canvas">{i+1}. {q.prompt}</legend>{q.options.map((option,index)=>{const state=answers[q.id]?.[index]||'blank';return active.question_mode==='MCQ'?<label key={index} className="flex cursor-pointer items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-navy dark:border-navy-light dark:bg-navy dark:text-canvas"><input type="radio" disabled={isAdminAccount} name={q.id} checked={state==='tick'} onChange={()=>setAnswers({...answers,[q.id]:q.options.map((_,optionIndex)=>optionIndex===index?'tick':'blank')})}/>{option}</label>:<button type="button" disabled={isAdminAccount} key={index} aria-label={`Option ${index+1}: ${state}. Click to change state.`} onClick={()=>toggleOption(q.id,index,q.options.length)} className={`flex w-full items-center gap-3 rounded-lg border p-3 text-left text-sm transition-colors ${state==='tick'?'border-teal bg-teal/10 text-navy dark:text-canvas':state==='cross'?'border-rose-400 bg-rose-50 text-navy dark:bg-rose-950/20 dark:text-canvas':'border-slate-200 bg-slate-50 text-navy dark:border-navy-light dark:bg-navy dark:text-canvas'}`}><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-current font-bold">{state==='tick'?'✓':state==='cross'?'×':String.fromCharCode(65+index)}</span>{option}</button>})}</fieldset>)}</div>{!isAdminAccount && <button disabled={saving} onClick={()=>void submit()} className="rounded-lg bg-teal px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">{saving?'Submitting…':'Submit test'}</button>}{isAdminAccount && <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-700">Admin preview is read-only; test submission is disabled.</p>}</>}</section>}
  </div>
}

export function TakeTestsPage() {
  return <LiveTests />
}
