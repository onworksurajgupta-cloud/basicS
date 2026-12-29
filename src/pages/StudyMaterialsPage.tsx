import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Award,
  Search,
  Plus,
  Clock,
} from 'lucide-react'
import { type Subject, type StudyMaterialItem } from '../data/curriculum'
import { useDashboard } from '../context/DashboardContext'
import { PdfStudyViewer } from '../components/PdfStudyViewer'
import { MaterialLearningOutcomeBox } from '../components/MaterialLearningOutcomeBox'
import { supabase } from '../services/supabaseClient'
import { formatUploadDateTime } from '../services/performanceService'

type ReadingStats = {
  open_count: number
  total_seconds: number
  progress_percent: number
  learning_outcome?: string | null
  learning_outcome_updated_at?: string | null
}

export function StudyMaterialsPage() {
  const { role, isAdminAccount, catalogCourses, user, isAuthenticated } = useDashboard()
  const isAdminView = role === 'admin'
  const [searchQuery, setSearchQuery] = useState('')
  const [pdfViewer, setPdfViewer] = useState<{ materialId: string; title: string; url: string } | null>(null)
  const [readingStats, setReadingStats] = useState<Record<string, ReadingStats>>({})

  const refreshReadingStats = useCallback(async () => {
    if (!supabase || !isAuthenticated) return
    let res = await supabase
      .from('material_reading_progress')
      .select('material_id,open_count,total_seconds,progress_percent,learning_outcome,learning_outcome_updated_at')
      .eq('student_id', user.id)

    if (res.error && res.error.message.includes('learning_outcome')) {
      const fallback = await supabase
        .from('material_reading_progress')
        .select('material_id,open_count,total_seconds,progress_percent')
        .eq('student_id', user.id)
      res = fallback as typeof res
    }

    setReadingStats(
      Object.fromEntries(
        (res.data || []).map(row => [
          row.material_id,
          {
            open_count: row.open_count,
            total_seconds: row.total_seconds,
            progress_percent: row.progress_percent,
            learning_outcome: (row as { learning_outcome?: string | null }).learning_outcome ?? null,
            learning_outcome_updated_at: (row as { learning_outcome_updated_at?: string | null }).learning_outcome_updated_at ?? null,
          },
        ])
      )
    )
  }, [isAuthenticated, user.id])

  useEffect(() => { void refreshReadingStats() }, [refreshReadingStats])

  const handleOutcomeSaved = (materialId: string, outcome: string) => {
    setReadingStats(prev => ({
      ...prev,
      [materialId]: {
        open_count: prev[materialId]?.open_count ?? 0,
        total_seconds: prev[materialId]?.total_seconds ?? 0,
        progress_percent: prev[materialId]?.progress_percent ?? 0,
        learning_outcome: outcome || null,
        learning_outcome_updated_at: outcome ? new Date().toISOString() : null,
      },
    }))
  }

  // Aggregate all study materials from courses
  const allMaterials = catalogCourses.flatMap((course: Subject) =>
    course.studyMaterials.map((mat: StudyMaterialItem) => ({
      ...mat,
      courseCode: course.code,
      courseName: course.name,
      courseId: course.id,
    }))
  ).filter(
    (mat) =>
      mat.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      mat.courseCode.toLowerCase().includes(searchQuery.toLowerCase()) ||
      mat.courseName.toLowerCase().includes(searchQuery.toLowerCase())
  )

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-navy-light/40">
        <div>
          <h1 className="text-2xl font-bold text-navy dark:text-canvas flex items-center gap-2">
            <Award className="w-6 h-6 text-teal" />
            {isAdminView ? 'Study materials to be given' : 'My Study Materials'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            {isAdminView
              ? 'Upload PDFs, add resource links, or remove materials for your courses.'
              : 'Course PDFs and notes shared by your academic team. Write your learning outcome for each note.'}
          </p>
        </div>

        {isAdminView && (
          <Link
            to="/admin?tab=materials"
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal px-4 py-2 text-xs font-bold text-white hover:bg-teal-dark self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Add / Remove Materials</span>
          </Link>
        )}
      </div>

      {/* Search Bar */}
      <div className="p-4 rounded-xl bg-white dark:bg-navy border border-slate-200 dark:border-navy-light/50">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            placeholder="Search by title, subject name, or code..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 bg-slate-50 dark:bg-navy-dark rounded-lg border border-slate-200 dark:border-navy-light/40 text-xs sm:text-sm text-navy dark:text-canvas placeholder-slate-400 focus:outline-none focus:border-teal"
          />
        </div>
      </div>

      {/* Materials Grid grouped by Subject */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {allMaterials.length === 0 && (
          <div className="md:col-span-2 rounded-xl border border-dashed border-slate-300 dark:border-navy-light/50 bg-white dark:bg-navy-card p-8 text-center">
            <h2 className="text-sm font-bold text-navy dark:text-canvas">
              {isAdminView ? 'No study materials added yet' : 'Study materials will be added soon'}
            </h2>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {isAdminView
                ? 'Upload a PDF or paste a link in Add / Remove Content to give study materials to students.'
                : 'Course PDFs and notes will appear here after the academic team adds them.'}
            </p>
            {isAdminView && (
              <Link
                to="/admin?tab=materials"
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-teal px-4 py-2 text-xs font-bold text-white hover:bg-teal-dark"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Study Material</span>
              </Link>
            )}
          </div>
        )}
        {allMaterials.map((mat) => (
          <div
            key={mat.id}
            className="p-5 rounded-xl bg-white dark:bg-navy border border-slate-200 dark:border-navy-light/50 flex flex-col justify-between shadow-xs hover:border-teal/50 transition-all group"
          >
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-teal/10 text-teal border border-teal/20">
                  {mat.courseCode}
                </span>
                {mat.createdAt && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                    <Clock className="w-3 h-3" />
                    Uploaded: {formatUploadDateTime(mat.createdAt)}
                  </span>
                )}
              </div>

              <h3 className="text-sm font-bold text-navy dark:text-canvas group-hover:text-teal transition-colors">
                {mat.title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {mat.courseName} &bull; {mat.type}
              </p>
              {isAuthenticated && (
                <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                  {readingStats[mat.id]
                    ? `Opened ${readingStats[mat.id].open_count}× · Viewed ${Math.floor(readingStats[mat.id].total_seconds / 60)}m ${readingStats[mat.id].total_seconds % 60}s · Read ${readingStats[mat.id].progress_percent}% · Remaining ${100 - readingStats[mat.id].progress_percent}%`
                    : 'Not opened yet · Read 0% · Remaining 100%'}
                </p>
              )}

              {!isAdminAccount && (
                <MaterialLearningOutcomeBox
                  materialId={mat.id}
                  initialOutcome={readingStats[mat.id]?.learning_outcome}
                  updatedAt={readingStats[mat.id]?.learning_outcome_updated_at}
                  canEdit={isAuthenticated && !isAdminAccount}
                  onSaved={handleOutcomeSaved}
                />
              )}
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 dark:border-navy-light/30 flex items-center justify-between">
              <span className="text-[11px] text-slate-400">
                {mat.fileSize ? `${mat.fileSize} • ` : ''}{mat.pages ? `${mat.pages} pgs` : 'Verified Curriculum'}
              </span>
              {mat.downloadUrl ? (
                <button
                  type="button"
                  onClick={() => setPdfViewer({ materialId: mat.id, title: mat.title, url: mat.downloadUrl! })}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-teal-dark cursor-pointer"
                >
                  <Award className="h-3.5 w-3.5" />View PDF
                </button>
              ) : (
                <span className="text-[11px] text-slate-400">File will be added soon</span>
              )}
            </div>
          </div>
        ))}
      </div>
      {pdfViewer && (
        <PdfStudyViewer
          key={`${pdfViewer.materialId}-${pdfViewer.url}`}
          materialId={pdfViewer.materialId}
          title={pdfViewer.title}
          fileUrl={pdfViewer.url}
          onClose={() => { setPdfViewer(null); void refreshReadingStats() }}
        />
      )}
    </div>
  )
}
