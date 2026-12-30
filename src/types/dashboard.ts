export type UserRole = 'admin' | 'student'

export interface UserProfile {
  id: string
  name: string
  email: string
  role: UserRole
  avatar: string
  avatarUrl?: string
  title: string
  institution?: string
  studentId?: string
}

export interface StudentItem {
  id: string
  name: string
  studentId: string
  email: string
  avatar: string
  enrolledCourses: string[]
  progressPercentage: number
  attendanceRate: number
  overallGrade: string
  status: 'Active' | 'On Leave' | 'Graduated'
}

export interface AssignmentItem {
  id: string
  title: string
  subject: string
  subjectCode: string
  dueDate: string
  dueTime: string
  totalPoints: number
  submittedCount?: number
  totalStudents?: number
  status: 'Pending' | 'Submitted' | 'Graded' | 'Overdue'
  description: string
  grade?: string
}

export interface TestResultItem {
  id: string
  studentName: string
  studentAvatar: string
  testTitle: string
  subjectCode: string
  score: number
  totalScore: number
  percentage: number
  submittedAt: string
  status: 'Passed' | 'Needs Improvement'
}

export interface OnlineClassItem {
  id: string
  courseId: string | null
  title: string
  subject: string
  subjectCode: string
  instructor: string
  classDate: string // ISO 'YYYY-MM-DD'
  classTime: string
  status: 'Live Now' | 'Scheduled' | 'Completed'
  roomUrl: string | null
}

export interface CalendarEventItem {
  id: string
  title: string
  date: string // ISO 'YYYY-MM-DD'
  time: string
  type: 'class' | 'test' | 'assignment' | 'task' | 'meeting' | 'reminder' | 'announcement'
  subjectCode?: string
  courseId?: string
  locationOrUrl?: string
  description?: string
  completed?: boolean
  priority?: 'low' | 'medium' | 'high'
  source?: 'local' | 'live_class'
  classStatus?: 'Live Now' | 'Scheduled'
}

export interface NotificationItem {
  id: string
  title: string
  message: string
  time: string
  read: boolean
  type: 'class' | 'test' | 'assignment' | 'system'
}

export interface EnrollmentItem {
  id: string
  studentId: string
  courseId: string
  status: 'active' | 'completed' | 'dropped'
  progressPercentage: number
  enrolledAt: string
}

export interface NoteOutcomeEntry {
  materialId: string
  materialTitle: string
  courseCode?: string
  progressPercent: number
  totalSeconds: number
  openCount: number
  learningOutcome: string | null
  outcomeUpdatedAt: string | null
}

export interface UserPerformanceReport {
  liveClassesAttended: number
  liveClassesTotal: number
  liveAttendancePercent: number
  recordingsWatched: number
  recordingsTotal: number
  recordingsPercent: number
  recordingsSeconds: number
  notesOpened: number
  notesTotal: number
  notesReadPercent: number
  notesReadingSeconds: number
  outcomesWritten: number
  outcomesTotal: number
  noteDetails: NoteOutcomeEntry[]
  testsTaken: number
  lastTestTitle: string | null
  lastTestScoreText: string | null
  lastTestPercent: number | null
  averageTestPercent: number | null
  bestTestPercent: number | null
  enrolledCoursesCount: number
  averageCourseProgress: number
  assignmentsSubmitted: number
  assignmentsTotal: number
}
