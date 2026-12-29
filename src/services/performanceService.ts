import { supabase } from './supabaseClient'
import type { Subject } from '../data/curriculum'
import type { UserPerformanceReport, NoteOutcomeEntry } from '../types/dashboard'

export function formatUploadDateTime(iso?: string | null): string {
  if (!iso) return 'Date unavailable'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Date unavailable'
  return date.toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatDurationCompact(seconds: number): string {
  if (seconds <= 0) return '0m'
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  if (mins === 0) return `${secs}s`
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`
}

interface ReadingProgressRow {
  material_id: string
  open_count: number
  total_seconds: number
  progress_percent: number
  learning_outcome?: string | null
  learning_outcome_updated_at?: string | null
}

interface ClassActivityRow {
  activity_type: 'live_class' | 'recording'
  target_id: string
  target_title: string
  attended: boolean
  watched_seconds: number
  progress_percent: number
}

interface TestResultRow {
  test_title: string
  score: number
  total_score: number
  percentage: number
  submitted_at: string
}

/**
 * Loads a unified performance report for any student (used on Student Dashboard,
 * Profile Settings, and Admin's Students Enrolled view).
 */
export async function fetchUserPerformanceReport(
  studentId: string,
  catalogCourses: Subject[]
): Promise<{ report: UserPerformanceReport; error?: string }> {
  const emptyReport: UserPerformanceReport = {
    liveClassesAttended: 0,
    liveClassesTotal: 0,
    liveAttendancePercent: 0,
    recordingsWatched: 0,
    recordingsTotal: 0,
    recordingsPercent: 0,
    recordingsSeconds: 0,
    notesOpened: 0,
    notesTotal: 0,
    notesReadPercent: 0,
    notesReadingSeconds: 0,
    outcomesWritten: 0,
    outcomesTotal: 0,
    noteDetails: [],
    testsTaken: 0,
    lastTestTitle: null,
    lastTestScoreText: null,
    lastTestPercent: null,
    averageTestPercent: null,
    bestTestPercent: null,
    enrolledCoursesCount: 0,
    averageCourseProgress: 0,
    assignmentsSubmitted: 0,
    assignmentsTotal: 0,
  }

  if (!supabase || !studentId || studentId === 'guest') {
    return { report: emptyReport }
  }

  const [
    enrollmentsRes,
    liveClassesRes,
    recordingsRes,
    assignmentsRes,
    submissionsRes,
    testResultsRes,
    classActivityRes,
  ] = await Promise.all([
    supabase.from('enrollments').select('course_id, status, progress_percentage').eq('student_id', studentId),
    supabase.from('online_classes').select('id', { count: 'exact', head: true }),
    supabase.from('lectures').select('id', { count: 'exact', head: true }).not('video_url', 'is', null),
    supabase.from('assignments').select('id', { count: 'exact', head: true }),
    supabase.from('assignment_submissions').select('id, status').eq('student_id', studentId),
    supabase
      .from('test_results')
      .select('test_title, score, total_score, percentage, submitted_at')
      .eq('student_id', studentId)
      .order('submitted_at', { ascending: false }),
    supabase
      .from('class_activity')
      .select('activity_type, target_id, target_title, attended, watched_seconds, progress_percent')
      .eq('student_id', studentId),
  ])

  let readingRows: ReadingProgressRow[] = []
  const readingWithOutcomes = await supabase
    .from('material_reading_progress')
    .select('material_id, open_count, total_seconds, progress_percent, learning_outcome, learning_outcome_updated_at')
    .eq('student_id', studentId)

  if (readingWithOutcomes.error && readingWithOutcomes.error.message.includes('learning_outcome')) {
    const basicReading = await supabase
      .from('material_reading_progress')
      .select('material_id, open_count, total_seconds, progress_percent')
      .eq('student_id', studentId)
    readingRows = (basicReading.data || []) as ReadingProgressRow[]
  } else {
    readingRows = (readingWithOutcomes.data || []) as ReadingProgressRow[]
  }

  const enrollments = (enrollmentsRes.data || []) as { course_id: string; status: string; progress_percentage: number }[]
  const enrolledCourseIds = new Set(enrollments.map(e => e.course_id))

  // Accessible study materials for this student (enrolled courses, or all if none enrolled yet)
  const relevantCourses = enrolledCourseIds.size > 0
    ? catalogCourses.filter(c => enrolledCourseIds.has(c.id))
    : catalogCourses

  const materialMeta = new Map<string, { title: string; courseCode: string }>()
  for (const course of relevantCourses) {
    for (const mat of course.studyMaterials) {
      materialMeta.set(mat.id, { title: mat.title, courseCode: course.code })
    }
  }
  // Ensure any tracked material still shows even if course filter differs
  for (const course of catalogCourses) {
    for (const mat of course.studyMaterials) {
      if (!materialMeta.has(mat.id)) {
        materialMeta.set(mat.id, { title: mat.title, courseCode: course.code })
      }
    }
  }

  const progressByMaterial = new Map(readingRows.map(r => [r.material_id, r]))
  const noteDetails: NoteOutcomeEntry[] = Array.from(materialMeta.entries()).map(([materialId, meta]) => {
    const row = progressByMaterial.get(materialId)
    return {
      materialId,
      materialTitle: meta.title,
      courseCode: meta.courseCode,
      progressPercent: row?.progress_percent ?? 0,
      totalSeconds: row?.total_seconds ?? 0,
      openCount: row?.open_count ?? 0,
      learningOutcome: row?.learning_outcome ?? null,
      outcomeUpdatedAt: row?.learning_outcome_updated_at ?? null,
    }
  })

  const notesTotal = noteDetails.length
  const notesOpened = noteDetails.filter(n => n.openCount > 0 || n.progressPercent > 0).length
  const notesReadPercent = notesTotal > 0
    ? Math.round(noteDetails.reduce((sum, n) => sum + n.progressPercent, 0) / notesTotal)
    : 0
  const notesReadingSeconds = noteDetails.reduce((sum, n) => sum + n.totalSeconds, 0)
  const outcomesWritten = noteDetails.filter(n => Boolean(n.learningOutcome && n.learningOutcome.trim())).length

  const activityRows = classActivityRes.error ? [] : ((classActivityRes.data || []) as ClassActivityRow[])
  const liveRows = activityRows.filter(a => a.activity_type === 'live_class' && a.attended)
  const recRows = activityRows.filter(a => a.activity_type === 'recording' && (a.attended || a.progress_percent > 0))

  const liveClassesTotal = liveClassesRes.count || 0
  const liveClassesAttended = liveRows.length
  const liveAttendancePercent = liveClassesTotal > 0
    ? Math.min(100, Math.round((liveClassesAttended / liveClassesTotal) * 100))
    : liveClassesAttended > 0 ? 100 : 0

  const recordingsTotal = recordingsRes.count || 0
  const recordingsWatched = recRows.length
  const recordingsSeconds = recRows.reduce((sum, r) => sum + (r.watched_seconds || 0), 0)
  const recordingsPercent = recordingsTotal > 0
    ? Math.min(100, Math.round((recordingsWatched / recordingsTotal) * 100))
    : recordingsWatched > 0 ? 100 : 0

  const testRows = (testResultsRes.data || []) as TestResultRow[]
  const testsTaken = testRows.length
  const latestTest = testRows[0] || null
  const averageTestPercent = testsTaken > 0
    ? Math.round(testRows.reduce((sum, t) => sum + t.percentage, 0) / testsTaken)
    : null
  const bestTestPercent = testsTaken > 0
    ? Math.max(...testRows.map(t => t.percentage))
    : null

  const submissions = (submissionsRes.data || []) as { id: string; status: string }[]
  const assignmentsSubmitted = submissions.filter(s => s.status === 'Submitted' || s.status === 'Graded').length
  const assignmentsTotal = assignmentsRes.count || 0

  const averageCourseProgress = enrollments.length > 0
    ? Math.round(enrollments.reduce((sum, e) => sum + (e.progress_percentage || 0), 0) / enrollments.length)
    : 0

  return {
    report: {
      liveClassesAttended,
      liveClassesTotal,
      liveAttendancePercent,
      recordingsWatched,
      recordingsTotal,
      recordingsPercent,
      recordingsSeconds,
      notesOpened,
      notesTotal,
      notesReadPercent,
      notesReadingSeconds,
      outcomesWritten,
      outcomesTotal: notesTotal,
      noteDetails,
      testsTaken,
      lastTestTitle: latestTest?.test_title ?? null,
      lastTestScoreText: latestTest ? `${latestTest.score}/${latestTest.total_score}` : null,
      lastTestPercent: latestTest?.percentage ?? null,
      averageTestPercent,
      bestTestPercent,
      enrolledCoursesCount: enrollments.length,
      averageCourseProgress,
      assignmentsSubmitted,
      assignmentsTotal,
    },
  }
}
