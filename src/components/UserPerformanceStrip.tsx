import { useEffect, useState } from 'react'
import {
  CalendarCheck,
  BookOpen,
  PenLine,
  Award,
  ChevronDown,
  ChevronUp,
  Video,
  Clock,
  CheckCircle2,
  FileText,
} from 'lucide-react'
import { useDashboard } from '../context/DashboardContext'
import {
  fetchUserPerformanceReport,
  formatDurationCompact,
  formatUploadDateTime,
} from '../services/performanceService'
import type { UserPerformanceReport } from '../types/dashboard'

interface UserPerformanceStripProps {
  studentId: string
  defaultExpanded?: boolean
}

export function UserPerformanceStrip({
  studentId,
  defaultExpanded = false,
}: UserPerformanceStripProps) {
  const { catalogCourses } = useDashboard()
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [loading, setLoading] = useState(true)
  const [report, setReport] = useState<UserPerformanceReport | null>(null)

  useEffect(() => {
    let active = true
    void (async () => {
      setLoading(true)
      const { report: data } = await fetchUserPerformanceReport(studentId, catalogCourses)
      if (!active) return
      setReport(data)
      setLoading(false)
    })()
    return () => {
      active = false
    }
  }, [studentId, catalogCourses])

  const liveText = report
    ? report.liveClassesTotal > 0
      ? `${report.liveAttendancePercent}%`
      : `${report.liveClassesAttended}/0`
    : '—'
  const notesText = report ? `${report.notesReadPercent}%` : '—'
  const outcomesText = report ? `${report.outcomesWritten}/${report.outcomesTotal}` : '—'
  const testText = report
    ? report.averageTestPercent !== null
      ? `${report.averageTestPercent}%`
      : '—'
    : '—'

  return (
    <div className="space-y-2.5">
      {/* Compact Clickable Summary Strip (matches profile strip layout) */}
      <button
        type="button"
        onClick={() => setExpanded(prev => !prev)}
        aria-expanded={expanded}
        title="Click to inspect full performance report"
        className="w-full sm:w-auto inline-flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl bg-navy dark:bg-navy-card px-3.5 py-2 text-xs font-bold text-white border border-navy-light/80 shadow-xs hover:border-teal transition-all cursor-pointer"
      >
        <span className="inline-flex items-center gap-1.5" title="Attendance in live classes">
          <CalendarCheck className="w-3.5 h-3.5 text-teal-light shrink-0" />
          <span>{loading ? '…' : liveText}</span>
          <span className="text-[10px] font-medium text-slate-300">Live</span>
        </span>

        <span className="text-slate-600 select-none">|</span>

        <span className="inline-flex items-center gap-1.5" title="Reading of notes">
          <BookOpen className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>{loading ? '…' : notesText}</span>
          <span className="text-[10px] font-medium text-slate-300">Notes</span>
        </span>

        <span className="text-slate-600 select-none">|</span>

        <span className="inline-flex items-center gap-1.5" title="Learning outcomes written in notes">
          <PenLine className="w-3.5 h-3.5 text-gold-light shrink-0" />
          <span>{loading ? '…' : outcomesText}</span>
          <span className="text-[10px] font-medium text-slate-300">Outcomes</span>
        </span>

        <span className="text-slate-600 select-none">|</span>

        <span className="inline-flex items-center gap-1.5" title="Average test score">
          <Award className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          <span>{loading ? '…' : testText}</span>
          <span className="text-[10px] font-medium text-slate-300">Avg Test</span>
        </span>

        <span className="ml-auto sm:ml-1 pl-1 text-slate-300">
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </span>
      </button>

      {/* Expanded Detailed Performance Panel */}
      {expanded && report && (
        <div className="rounded-2xl border border-slate-200 dark:border-navy-light/50 bg-slate-50/80 dark:bg-navy-dark/60 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/80 dark:border-navy-light/40">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-navy dark:text-canvas">
              Detailed Performance Report
            </h3>
            <span className="text-[11px] font-semibold text-teal">
              {report.enrolledCoursesCount} Enrolled Course{report.enrolledCoursesCount === 1 ? '' : 's'} &bull; {report.averageCourseProgress}% Avg Progress
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {/* 1. Live Class Attendance */}
            <div className="rounded-xl bg-white dark:bg-navy border border-slate-200/80 dark:border-navy-light/40 p-3.5 space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Live Class Attendance</span>
                <CalendarCheck className="w-4 h-4 text-teal" />
              </div>
              <div className="text-lg font-black text-navy dark:text-canvas">
                {report.liveAttendancePercent}%
              </div>
              <p className="text-[11px] text-slate-500">
                {report.liveClassesAttended} of {report.liveClassesTotal} live session{report.liveClassesTotal === 1 ? '' : 's'} attended
              </p>
            </div>

            {/* 2. Recorded Classes Watched */}
            <div className="rounded-xl bg-white dark:bg-navy border border-slate-200/80 dark:border-navy-light/40 p-3.5 space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Recordings Watched</span>
                <Video className="w-4 h-4 text-blue-500" />
              </div>
              <div className="text-lg font-black text-navy dark:text-canvas">
                {report.recordingsWatched}/{report.recordingsTotal}
              </div>
              <p className="text-[11px] text-slate-500">
                {report.recordingsPercent}% completed &bull; {formatDurationCompact(report.recordingsSeconds)} watched
              </p>
            </div>

            {/* 3. Reading of Notes */}
            <div className="rounded-xl bg-white dark:bg-navy border border-slate-200/80 dark:border-navy-light/40 p-3.5 space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Reading of Notes</span>
                <BookOpen className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="text-lg font-black text-navy dark:text-canvas">
                {report.notesReadPercent}%
              </div>
              <p className="text-[11px] text-slate-500">
                {report.notesOpened}/{report.notesTotal} opened &bull; {formatDurationCompact(report.notesReadingSeconds)} read time
              </p>
            </div>

            {/* 4. Last Test Marks */}
            <div className="rounded-xl bg-white dark:bg-navy border border-slate-200/80 dark:border-navy-light/40 p-3.5 space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Last Test Marks</span>
                <Award className="w-4 h-4 text-gold" />
              </div>
              <div className="text-lg font-black text-navy dark:text-canvas">
                {report.lastTestScoreText ? `${report.lastTestScoreText} (${report.lastTestPercent}%)` : 'No test yet'}
              </div>
              <p className="text-[11px] text-slate-500 truncate">
                {report.lastTestTitle || 'Submit a test to see marks'}
              </p>
            </div>

            {/* 5. Average of Taken Tests */}
            <div className="rounded-xl bg-white dark:bg-navy border border-slate-200/80 dark:border-navy-light/40 p-3.5 space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Average Test Score</span>
                <CheckCircle2 className="w-4 h-4 text-teal" />
              </div>
              <div className="text-lg font-black text-teal">
                {report.averageTestPercent !== null ? `${report.averageTestPercent}%` : '—'}
              </div>
              <p className="text-[11px] text-slate-500">
                Across {report.testsTaken} test{report.testsTaken === 1 ? '' : 's'}
                {report.bestTestPercent !== null ? ` • Best: ${report.bestTestPercent}%` : ''}
              </p>
            </div>

            {/* 6. Assignments & Total Study Time */}
            <div className="rounded-xl bg-white dark:bg-navy border border-slate-200/80 dark:border-navy-light/40 p-3.5 space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Assignments &amp; Study Time</span>
                <Clock className="w-4 h-4 text-purple-500" />
              </div>
              <div className="text-lg font-black text-navy dark:text-canvas">
                {report.assignmentsSubmitted}/{report.assignmentsTotal} Tasks
              </div>
              <p className="text-[11px] text-slate-500">
                Total active study: {formatDurationCompact(report.notesReadingSeconds + report.recordingsSeconds)}
              </p>
            </div>
          </div>

          {/* Learning Outcomes Written per Note */}
          <div className="rounded-xl bg-white dark:bg-navy border border-slate-200/80 dark:border-navy-light/40 p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-navy dark:text-canvas flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-gold" />
                <span>Learning Outcomes Written ({report.outcomesWritten}/{report.outcomesTotal})</span>
              </h4>
            </div>

            {report.noteDetails.length === 0 ? (
              <p className="text-xs text-slate-500">No study notes available yet.</p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {report.noteDetails.map(note => (
                  <div
                    key={note.materialId}
                    className="rounded-lg border border-slate-100 dark:border-navy-light/30 bg-slate-50/70 dark:bg-navy-card/40 p-2.5 text-xs space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-navy dark:text-canvas">
                        {note.courseCode ? <span className="text-teal mr-1.5">{note.courseCode}</span> : null}
                        {note.materialTitle}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Read {note.progressPercent}% &bull; {formatDurationCompact(note.totalSeconds)}
                      </span>
                    </div>
                    {note.learningOutcome ? (
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                        <span className="font-semibold text-teal">Outcome:</span> {note.learningOutcome}
                        {note.outcomeUpdatedAt ? (
                          <span className="ml-2 text-[10px] text-slate-400">
                            ({formatUploadDateTime(note.outcomeUpdatedAt)})
                          </span>
                        ) : null}
                      </p>
                    ) : (
                      <p className="text-[11px] italic text-slate-400">No learning outcome written yet.</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
