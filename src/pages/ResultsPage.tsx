import { useEffect, useState } from 'react'
import {
  Award,
  Search,
} from 'lucide-react'
import { BADGE_STYLES } from '../theme/tokens'
import { supabase } from '../services/supabaseClient'
import { useDashboard } from '../context/DashboardContext'
import type { TestResultItem } from '../types/dashboard'

export function ResultsPage() {
  const [searchQuery, setSearchQuery] = useState('')
  const [savedResults, setSavedResults] = useState<TestResultItem[]>([])
  const [resultsError, setResultsError] = useState('')
  const { role, isAuthenticated, authLoading } = useDashboard()
  const isAdminView = role === 'admin'

  useEffect(() => {
    let mounted = true
    const load = async () => {
      if (!supabase || !isAuthenticated) return
      const { data, error } = await supabase.from('test_results').select('id,student_name,student_avatar,test_title,subject_code,score,total_score,percentage,submitted_at,status').order('submitted_at', { ascending: false })
      if (!mounted) return
      setResultsError(error?.message || '')
      setSavedResults((data || []).map(row => ({ id: row.id, studentName: row.student_name, studentAvatar: row.student_avatar || row.student_name.slice(0, 2).toUpperCase(), testTitle: row.test_title, subjectCode: row.subject_code, score: row.score, totalScore: row.total_score, percentage: row.percentage, submittedAt: new Date(row.submitted_at).toLocaleString(), status: row.status === 'Passed' ? 'Passed' : 'Needs Improvement' })))
    }
    void load()
    return () => { mounted = false }
  }, [isAuthenticated])

  const results = supabase ? savedResults : []
  const filteredResults = results.filter(
    (r) =>
      r.studentName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.testTitle.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.subjectCode.toLowerCase().includes(searchQuery.toLowerCase())
  )

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-navy-light/40">
        <div>
          <h1 className="text-2xl font-bold text-navy dark:text-canvas flex items-center gap-2">
            <Award className="w-6 h-6 text-teal" />
            {isAdminView ? 'Results' : 'My Results'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            {isAdminView
              ? 'All submitted student assessment scores and accuracy breakdowns.'
              : 'Your verified test scores, accuracy percentages, and performance breakdowns.'}
          </p>
        </div>

      </div>

      {supabase && resultsError && <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{resultsError}</div>}

      {/* KPI Cards */}
      {/* Search Input */}
      <div className="p-4 rounded-xl bg-white dark:bg-navy border border-slate-200 dark:border-navy-light/50">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            placeholder="Search result by candidate name, exam title, or course code..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 bg-slate-50 dark:bg-navy-dark rounded-lg border border-slate-200 dark:border-navy-light/40 text-xs sm:text-sm text-navy dark:text-canvas placeholder-slate-400 focus:outline-none focus:border-teal"
          />
        </div>
      </div>

      {supabase && !authLoading && !isAuthenticated && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Sign in to view your saved test results.</p>}
      {/* Results Table */}
      <div className="rounded-xl bg-white dark:bg-navy border border-slate-200 dark:border-navy-light/50 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-navy-card/50 border-b border-slate-200 dark:border-navy-light/40 text-slate-400">
                <th className="py-3 px-4 font-semibold">Candidate</th>
                <th className="py-3 px-4 font-semibold">Exam Title</th>
                <th className="py-3 px-4 font-semibold">Subject</th>
                <th className="py-3 px-4 font-semibold">Points Scored</th>
                <th className="py-3 px-4 font-semibold">Percentage</th>
                <th className="py-3 px-4 font-semibold">Submission Date</th>
                <th className="py-3 px-4 font-semibold text-right">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-navy-light/20">
              {filteredResults.length > 0 ? (
                filteredResults.map((res) => (
                  <tr
                    key={res.id}
                    className="hover:bg-slate-50/50 dark:hover:bg-navy-card/40 transition-colors"
                  >
                    <td className="py-3 px-4 font-bold text-navy dark:text-canvas">
                      <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-full bg-teal/15 text-teal text-[11px] font-bold flex items-center justify-center">
                          {res.studentAvatar}
                        </span>
                        {res.studentName}
                      </div>
                    </td>

                    <td className="py-3 px-4 font-semibold text-navy dark:text-canvas">
                      {res.testTitle}
                    </td>

                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-teal/10 text-teal border border-teal/20">
                        {res.subjectCode}
                      </span>
                    </td>

                    <td className="py-3 px-4 font-mono font-bold text-slate-700 dark:text-slate-200">
                      {res.score} / {res.totalScore}
                    </td>

                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2 w-28">
                        <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-navy-dark overflow-hidden">
                          <div
                            className="h-full rounded-full bg-teal"
                            style={{ width: `${res.percentage}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-bold text-teal">
                          {res.percentage}%
                        </span>
                      </div>
                    </td>

                    <td className="py-3 px-4 text-slate-400">
                      {res.submittedAt}
                    </td>

                    <td className="py-3 px-4 text-right">
                      <span className={BADGE_STYLES.teal}>{res.status}</span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    {supabase && isAuthenticated ? (searchQuery ? `No results found matching "${searchQuery}".` : 'You have not submitted any tests yet.') : `No results found matching "${searchQuery}".`}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
