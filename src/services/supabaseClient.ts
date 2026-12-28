/**
 * basicS — Supabase Client Service Layer
 *
 * Configured for Supabase Project Region: Mumbai, India (ap-south-1).
 *
 * Connects to Supabase using public environment variables:
 * - VITE_SUPABASE_URL
 * - VITE_SUPABASE_ANON_KEY
 *
 * SECURITY: Never expose secret service_role keys here.
 * Only the public 'anon' key is used for client-side queries.
 */

import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import { SAMPLE_STUDENTS } from '../data/studentsData'
import { COURSES, type Subject, type StudyMaterialItem } from '../data/curriculum'
import { SAMPLE_ASSIGNMENTS } from '../data/assignmentsData'
import { SAMPLE_RESULTS } from '../data/resultsData'
import { INITIAL_CALENDAR_EVENTS } from '../data/eventsData'
import type {
  UserProfile,
  StudentItem,
  AssignmentItem,
  TestResultItem,
  CalendarEventItem,
  EnrollmentItem,
} from '../types/dashboard'

export interface DatabaseStatus {
  isConnected: boolean
  provider: 'Local Mock Store' | 'Supabase Cloud PostgreSQL'
  region: string
  notice: string
}

// Read public environment variables from Vite
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() || ''
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() || ''

// Check if valid URL and Key are provided
export const isSupabaseConfigured: boolean = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    supabaseUrl.startsWith('http') &&
    !supabaseUrl.includes('your-project-ref')
)

// Initialize the official Supabase Client
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null

export const databaseStatus: DatabaseStatus = {
  isConnected: isSupabaseConfigured,
  provider: isSupabaseConfigured
    ? 'Supabase Cloud PostgreSQL'
    : 'Local Mock Store',
  region: 'Mumbai, India (ap-south-1)',
  notice: isSupabaseConfigured
    ? 'Supabase client initialized with Mumbai (ap-south-1) cloud backend.'
    : 'Running in demonstration mode. Provide VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your local .env file to activate.',
}

/**
 * Health check utility to verify that the Supabase client is initialized
 */
export function checkSupabaseInitialization(): {
  isReady: boolean
  urlConfigured: boolean
  keyConfigured: boolean
  region: string
  message: string
} {
  const urlConfigured = Boolean(supabaseUrl && supabaseUrl.startsWith('http'))
  const keyConfigured = Boolean(supabaseAnonKey && supabaseAnonKey.length > 20)

  if (isSupabaseConfigured && supabase) {
    return {
      isReady: true,
      urlConfigured: true,
      keyConfigured: true,
      region: 'Mumbai, India (ap-south-1)',
      message: 'Supabase client successfully initialized and ready.',
    }
  }

  return {
    isReady: false,
    urlConfigured,
    keyConfigured,
    region: 'Mumbai, India (ap-south-1)',
    message: 'Supabase credentials pending in .env file. Mock store active.',
  }
}

// =====================================================================
// AUTHENTICATION & STUDENT PROFILE SERVICES
// =====================================================================

interface ProfileRow {
  id: string
  name: string
  email: string
  role: 'admin' | 'student'
  avatar: string | null
  title: string | null
  student_id: string | null
  institution: string | null
}

function buildInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'ST'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

function mapProfileRow(row: ProfileRow): UserProfile {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role === 'admin' ? 'admin' : 'student',
    avatar: row.avatar || buildInitials(row.name),
    title: row.title || (row.role === 'admin' ? 'Lead Academic Director' : 'Engineering Student'),
    institution: row.institution || undefined,
    studentId: row.student_id || undefined,
  }
}

/**
 * Fetch the authenticated user's profile from public.profiles.
 * Provisions a default 'student' profile if none exists yet (never 'admin').
 */
export async function fetchOrProvisionStudentProfile(authUser: User): Promise<{
  profile: UserProfile | null
  error?: string
}> {
  if (!supabase) {
    return { profile: null, error: 'Supabase is not configured.' }
  }

  const { data, error } = await supabase
    .from('profiles')
    .select('id, name, email, role, avatar, title, student_id, institution')
    .eq('id', authUser.id)
    .maybeSingle()

  if (error) {
    return { profile: null, error: error.message }
  }

  if (data) {
    return { profile: mapProfileRow(data as ProfileRow) }
  }

  // Fallback provisioning if the auth trigger has not created the row yet.
  // Explicitly forces role: 'student'; DB RLS and trigger also enforce this.
  const metaName =
    (typeof authUser.user_metadata?.full_name === 'string' && authUser.user_metadata.full_name.trim()) ||
    (typeof authUser.user_metadata?.name === 'string' && authUser.user_metadata.name.trim()) ||
    (authUser.email ? authUser.email.split('@')[0] : 'Student')

  const fallbackRow = {
    id: authUser.id,
    name: metaName,
    email: authUser.email || '',
    role: 'student' as const,
    avatar: buildInitials(metaName),
    title: 'Engineering Student',
    student_id: `ME-${new Date().getFullYear()}-${authUser.id.replace(/-/g, '').slice(0, 4).toUpperCase()}`,
  }

  const { data: inserted, error: insertError } = await supabase
    .from('profiles')
    .insert(fallbackRow)
    .select('id, name, email, role, avatar, title, student_id, institution')
    .single()

  if (insertError) {
    if (insertError.code === '23505') {
      const { data: existing, error: retryError } = await supabase
        .from('profiles')
        .select('id, name, email, role, avatar, title, student_id, institution')
        .eq('id', authUser.id)
        .maybeSingle()

      if (retryError) {
        return { profile: null, error: retryError.message }
      }
      if (existing) {
        return { profile: mapProfileRow(existing as ProfileRow) }
      }
    }
    return { profile: null, error: insertError.message }
  }

  return { profile: mapProfileRow(inserted as ProfileRow) }
}

export async function signUpStudent(params: {
  name: string
  email: string
  password: string
}): Promise<{
  profile: UserProfile | null
  needsEmailConfirmation: boolean
  error?: string
}> {
  if (!supabase) {
    return {
      profile: null,
      needsEmailConfirmation: false,
      error: 'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env first.',
    }
  }

  const cleanName = params.name.trim()
  const cleanEmail = params.email.trim()

  const { data, error } = await supabase.auth.signUp({
    email: cleanEmail,
    password: params.password,
    options: {
      data: {
        full_name: cleanName,
      },
    },
  })

  if (error) {
    return { profile: null, needsEmailConfirmation: false, error: error.message }
  }

  if (!data.user) {
    return { profile: null, needsEmailConfirmation: false, error: 'Sign-up did not return a user record.' }
  }

  // Supabase returns an obfuscated user with empty identities if the email is already registered
  if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    return {
      profile: null,
      needsEmailConfirmation: false,
      error: 'An account with this email already exists. Please sign in instead.',
    }
  }

  // If email confirmation is enabled in Supabase, session is null until verified.
  if (!data.session) {
    return {
      profile: null,
      needsEmailConfirmation: true,
    }
  }

  const { profile, error: profileError } = await fetchOrProvisionStudentProfile(data.user)
  return {
    profile,
    needsEmailConfirmation: false,
    error: profileError,
  }
}

export async function signInWithEmail(params: {
  email: string
  password: string
}): Promise<{
  profile: UserProfile | null
  error?: string
}> {
  if (!supabase) {
    return {
      profile: null,
      error: 'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env first.',
    }
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: params.email.trim(),
    password: params.password,
  })

  if (error) {
    return { profile: null, error: error.message }
  }

  if (!data.user) {
    return { profile: null, error: 'Sign-in succeeded without a user session.' }
  }

  return fetchOrProvisionStudentProfile(data.user)
}

/** Starts Google OAuth and returns the visitor to a same-origin app route. */
export async function signInWithGoogle(redirectTo: string): Promise<{ error?: string }> {
  if (!supabase) {
    return {
      error: 'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY first.',
    }
  }

  let destination: URL
  try {
    destination = new URL(redirectTo, window.location.origin)
  } catch {
    destination = new URL('/courses', window.location.origin)
  }
  if (destination.origin !== window.location.origin) {
    destination = new URL('/courses', window.location.origin)
  }

  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: destination.toString() },
  })
  return error ? { error: error.message } : {}
}

export async function signOutUser(): Promise<{ error?: string }> {
  if (!supabase) return {}
  const { error } = await supabase.auth.signOut()
  return error ? { error: error.message } : {}
}

export async function updateOwnProfileName(
  userId: string,
  name: string
): Promise<{ profile: UserProfile | null; error?: string }> {
  if (!supabase) {
    return { profile: null, error: 'Supabase is not configured.' }
  }

  const cleanName = name.trim()
  if (!cleanName) {
    return { profile: null, error: 'Display name cannot be empty.' }
  }

  const { data, error } = await supabase
    .from('profiles')
    .update({
      name: cleanName,
      avatar: buildInitials(cleanName),
    })
    .eq('id', userId)
    .select('id, name, email, role, avatar, title, student_id, institution')
    .single()

  if (error) {
    return { profile: null, error: error.message }
  }

  return { profile: mapProfileRow(data as ProfileRow) }
}

// =====================================================================
// PUBLIC COURSE CATALOG SERVICES
// =====================================================================

interface CourseRow {
  id: string
  code: string
  name: string
  level: 'Foundational' | 'Core' | 'Advanced'
  accent_color?: 'teal' | 'gold' | null
  tagline: string | null
  description: string | null
  instructor: string | null
  instructor_role: string | null
  rating: number | string | null
  enrolled_students: string | null
}

interface ModuleRow {
  id: string
  course_id: string
  title: string
  description: string | null
  duration: string | null
  lessons_count: number | null
  topics: string[] | null
  sort_order: number | null
}

interface UnitRow {
  id: string
  course_id: string
  unit_number: number
  title: string
  description: string | null
  sort_order: number | null
}

interface LectureRow {
  id: string
  unit_id: string
  lecture_number: number
  title: string
  duration: string | null
  video_url: string | null
  notes_available: boolean | null
  sort_order: number | null
}

interface StudyMaterialRow {
  id: string
  course_id: string
  title: string
  type: StudyMaterialItem['type']
  file_size: string | null
  pages: number | null
  description: string | null
  download_url: string | null
}

/**
 * Fetch the public course catalog from Supabase when configured,
 * falling back to local demo curriculum data only when Supabase is not configured.
 * Once live data is configured, empty content stays empty instead of presenting
 * demo units, PDFs, practice sets, or tests as if they were published.
 */
export async function getCourseCatalog(): Promise<{
  courses: Subject[]
  source: 'supabase' | 'demo'
  error?: string
}> {
  if (!supabase) {
    return { courses: COURSES, source: 'demo' }
  }

  const [coursesRes, modulesRes, unitsRes, lecturesRes, materialsRes] = await Promise.all([
    supabase.from('courses').select('*').order('code', { ascending: true }),
    supabase.from('modules').select('*').order('sort_order', { ascending: true }),
    supabase.from('units').select('*').order('sort_order', { ascending: true }),
    supabase.from('lectures').select('*').order('sort_order', { ascending: true }),
    supabase.from('study_materials').select('*'),
  ])

  if (coursesRes.error) {
    return { courses: COURSES, source: 'demo', error: coursesRes.error.message }
  }

  const courseRows = (coursesRes.data || []) as CourseRow[]
  if (courseRows.length === 0) {
    return {
      courses: [],
      source: 'supabase',
    }
  }

  const moduleRows = (modulesRes.data || []) as ModuleRow[]
  const unitRows = (unitsRes.data || []) as UnitRow[]
  const lectureRows = (lecturesRes.data || []) as LectureRow[]
  const materialRows = (materialsRes.data || []) as StudyMaterialRow[]

  const lecturesByUnit = new Map<string, LectureRow[]>()
  for (const lec of lectureRows) {
    const list = lecturesByUnit.get(lec.unit_id) || []
    list.push(lec)
    lecturesByUnit.set(lec.unit_id, list)
  }

  const demoById = new Map(COURSES.map((c) => [c.id, c]))

  const courses: Subject[] = courseRows.map((c) => {
    const demoFallback = demoById.get(c.id)

    const courseModules = moduleRows
      .filter((m) => m.course_id === c.id)
      .map((m) => ({
        id: m.id,
        title: m.title,
        description: m.description || '',
        duration: m.duration || '',
        lessonsCount: m.lessons_count ?? 0,
        topics: m.topics || [],
      }))

    const courseUnits = unitRows
      .filter((u) => u.course_id === c.id)
      .map((u) => ({
        id: u.id,
        unitNumber: u.unit_number,
        title: u.title,
        description: u.description || '',
        lectures: (lecturesByUnit.get(u.id) || []).map((l) => ({
          id: l.id,
          lectureNumber: l.lecture_number,
          title: l.title,
          duration: l.duration || '',
          videoUrl: l.video_url || undefined,
          notesAvailable: l.notes_available ?? true,
        })),
      }))

    const courseMaterials = materialRows
      .filter((sm) => sm.course_id === c.id)
      .map((sm) => ({
        id: sm.id,
        title: sm.title,
        type: sm.type,
        fileSize: sm.file_size || '1.0 MB',
        pages: sm.pages ?? 1,
        description: sm.description || '',
        downloadUrl: sm.download_url || undefined,
      }))

    return {
      id: c.id,
      name: c.name,
      code: c.code,
      level: c.level,
      accentColor: c.accent_color || demoFallback?.accentColor || 'teal',
      tagline: c.tagline || demoFallback?.tagline || '',
      description: c.description || demoFallback?.description || '',
      instructor: c.instructor || demoFallback?.instructor || 'basicS Faculty',
      instructorRole: c.instructor_role || demoFallback?.instructorRole || 'Engineering Instructor',
      rating: typeof c.rating === 'string' ? parseFloat(c.rating) : (c.rating ?? 4.9),
      enrolledStudents: c.enrolled_students || '0',
      modules: courseModules,
      units: courseUnits,
      studyMaterials: courseMaterials,
      practiceWork: [],
      tests: [],
    }
  })

  return { courses, source: 'supabase' }
}

// =====================================================================
// ENROLLMENT SERVICES (STUDENT-SCOPED VIA RLS)
// =====================================================================

interface EnrollmentRow {
  id: string
  student_id: string
  course_id: string
  status: 'active' | 'completed' | 'dropped'
  progress_percentage: number
  enrolled_at: string
}

function mapEnrollmentRow(row: EnrollmentRow): EnrollmentItem {
  return {
    id: row.id,
    studentId: row.student_id,
    courseId: row.course_id,
    status: row.status,
    progressPercentage: row.progress_percentage,
    enrolledAt: row.enrolled_at,
  }
}

export async function getMyEnrollments(studentId: string): Promise<{
  enrollments: EnrollmentItem[]
  error?: string
}> {
  if (!supabase) {
    return { enrollments: [] }
  }

  const { data, error } = await supabase
    .from('enrollments')
    .select('id, student_id, course_id, status, progress_percentage, enrolled_at')
    .eq('student_id', studentId)
    .order('enrolled_at', { ascending: false })

  if (error) {
    return { enrollments: [], error: error.message }
  }

  return {
    enrollments: ((data || []) as EnrollmentRow[]).map(mapEnrollmentRow),
  }
}

export async function enrollInCourse(
  studentId: string,
  courseId: string
): Promise<{
  enrollment?: EnrollmentItem
  alreadyEnrolled?: boolean
  error?: string
}> {
  if (!supabase) {
    return { error: 'Supabase is not configured.' }
  }

  const { data, error } = await supabase
    .from('enrollments')
    .insert({
      student_id: studentId,
      course_id: courseId,
    })
    .select('id, student_id, course_id, status, progress_percentage, enrolled_at')
    .single()

  if (error) {
    // PostgreSQL unique_violation: already enrolled
    if (error.code === '23505') {
      const { data: existing } = await supabase
        .from('enrollments')
        .select('id, student_id, course_id, status, progress_percentage, enrolled_at')
        .eq('student_id', studentId)
        .eq('course_id', courseId)
        .maybeSingle()

      return {
        enrollment: existing ? mapEnrollmentRow(existing as EnrollmentRow) : undefined,
        alreadyEnrolled: true,
      }
    }
    return { error: error.message }
  }

  return { enrollment: mapEnrollmentRow(data as EnrollmentRow) }
}

// =====================================================================
// DEMO DATA SERVICES (TESTS, ASSIGNMENTS, ROSTER, CALENDAR)
// =====================================================================

export async function getStudents(): Promise<StudentItem[]> {
  return SAMPLE_STUDENTS
}

export async function getCourses(): Promise<Subject[]> {
  const { courses } = await getCourseCatalog()
  return courses
}

export async function getAssignments(): Promise<AssignmentItem[]> {
  return SAMPLE_ASSIGNMENTS
}

export async function getTestResults(): Promise<TestResultItem[]> {
  return SAMPLE_RESULTS
}

export async function getCalendarEvents(): Promise<CalendarEventItem[]> {
  return INITIAL_CALENDAR_EVENTS
}
