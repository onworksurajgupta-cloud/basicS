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

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { SAMPLE_STUDENTS } from '../data/studentsData'
import { COURSES } from '../data/curriculum'
import { SAMPLE_ASSIGNMENTS } from '../data/assignmentsData'
import { SAMPLE_RESULTS } from '../data/resultsData'
import { INITIAL_CALENDAR_EVENTS } from '../data/eventsData'
import type {
  StudentItem,
  AssignmentItem,
  TestResultItem,
  CalendarEventItem,
} from '../types/dashboard'
import type { Subject } from '../data/curriculum'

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

/**
 * Data Access Service Layer
 * Awaiting user approval before switching from local sample data to remote table queries.
 */
export async function getStudents(): Promise<StudentItem[]> {
  return SAMPLE_STUDENTS
}

export async function getCourses(): Promise<Subject[]> {
  return COURSES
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
