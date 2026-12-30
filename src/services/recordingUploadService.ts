import { supabase } from './supabaseClient'
import type { Subject } from '../data/curriculum'

export function formatDurationTimer(totalSeconds: number): string {
  const m = String(Math.floor(totalSeconds / 60)).padStart(2, '0')
  const s = String(totalSeconds % 60).padStart(2, '0')
  return `${m}:${s}`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function getMediaFileExtension(blob: Blob): string {
  if (blob instanceof File && blob.name.includes('.')) {
    const ext = blob.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '')
    if (ext) return ext
  }
  const cleanMime = blob.type.split(';')[0].trim().toLowerCase()
  if (cleanMime === 'video/mp4' || cleanMime === 'audio/mp4') return 'mp4'
  if (cleanMime === 'video/quicktime') return 'mov'
  if (cleanMime === 'video/x-matroska') return 'mkv'
  if (cleanMime === 'audio/mpeg') return 'mp3'
  if (cleanMime === 'audio/wav') return 'wav'
  return 'webm'
}

export async function publishLectureRecording(params: {
  course: Subject
  existingUnitId?: string
  newUnitTitle?: string
  lectureTitle: string
  durationSeconds?: number
  recordedBlob?: Blob | null
  externalVideoUrl?: string
}): Promise<{ error?: string }> {
  if (!supabase) {
    return { error: 'Connect Supabase before posting a recorded lecture.' }
  }

  const cleanExternalUrl = (params.externalVideoUrl || '').trim()
  if (!params.recordedBlob && !cleanExternalUrl) {
    return { error: 'Record a lecture, upload a video file, or paste a video link first.' }
  }

  let storedVideoValue = cleanExternalUrl
  let uploadedPath: string | null = null

  if (!storedVideoValue && params.recordedBlob) {
    const blob = params.recordedBlob
    const ext = getMediaFileExtension(blob)
    const cleanContentType = (blob.type || `video/${ext === 'mp4' ? 'mp4' : 'webm'}`).split(';')[0].trim()
    const filePath = `${params.course.id}/${crypto.randomUUID()}.${ext}`

    const { error: uploadErr } = await supabase.storage
      .from('recorded-lectures')
      .upload(filePath, blob, { contentType: cleanContentType, upsert: false })

    if (uploadErr) {
      const msg = uploadErr.message || 'Upload failed.'
      if (msg.toLowerCase().includes('bucket') && msg.toLowerCase().includes('not found')) {
        return {
          error:
            'Upload blocked: the "recorded-lectures" storage bucket does not exist yet. Run supabase/migrations/20261213_live_and_recordings.sql in Supabase SQL Editor, or paste an external video link.',
        }
      }
      if (msg.toLowerCase().includes('exceeded') || msg.toLowerCase().includes('too large') || msg.includes('413')) {
        return {
          error: `Upload failed (${formatBytes(blob.size)}): Supabase Free plan caps uploads at 50 MB per file. Download your recording and paste a YouTube/Drive link instead.`,
        }
      }
      return { error: `Upload failed: ${msg}` }
    }

    uploadedPath = filePath
    storedVideoValue = filePath
  }

  // Resolve target unit (selected existing unit OR newly created unit/chapter)
  let unitId = params.existingUnitId?.trim() || ''
  let nextLectureNumber = 1

  if (unitId) {
    const matchedUnit = params.course.units.find(u => u.id === unitId)
    nextLectureNumber = (matchedUnit?.lectures.length || 0) + 1
  } else {
    const { data: existingUnits, error: unitQueryErr } = await supabase
      .from('units')
      .select('id,unit_number')
      .eq('course_id', params.course.id)
      .order('unit_number', { ascending: false })

    if (unitQueryErr) {
      if (uploadedPath) await supabase.storage.from('recorded-lectures').remove([uploadedPath])
      return { error: unitQueryErr.message }
    }

    const customUnitName = (params.newUnitTitle || '').trim()
    if (!customUnitName && existingUnits && existingUnits.length > 0) {
      // Reuse earliest unit if caller didn't specify a new chapter name
      const firstUnit = existingUnits[existingUnits.length - 1]
      unitId = firstUnit.id as string
      const matched = params.course.units.find(u => u.id === unitId)
      nextLectureNumber = (matched?.lectures.length || 0) + 1
    } else {
      const nextUnitNum = existingUnits && existingUnits.length > 0
        ? Math.max(...existingUnits.map(u => Number(u.unit_number) || 0)) + 1
        : 1
      const newUnitId = `${params.course.id}-unit-${crypto.randomUUID().slice(0, 8)}`
      const { error: unitErr } = await supabase.from('units').insert({
        id: newUnitId,
        course_id: params.course.id,
        unit_number: nextUnitNum,
        title: customUnitName || 'Recorded Lectures',
        description: 'Lessons recorded by instructor',
        sort_order: nextUnitNum,
      })
      if (unitErr) {
        if (uploadedPath) await supabase.storage.from('recorded-lectures').remove([uploadedPath])
        return { error: unitErr.message }
      }
      unitId = newUnitId
      nextLectureNumber = 1
    }
  }

  const durationText = params.durationSeconds && params.durationSeconds > 0
    ? formatDurationTimer(params.durationSeconds)
    : 'Recorded'

  const { error: lecErr } = await supabase.from('lectures').insert({
    id: `lec-${crypto.randomUUID()}`,
    unit_id: unitId,
    course_id: params.course.id,
    lecture_number: nextLectureNumber,
    title: params.lectureTitle.trim(),
    duration: durationText,
    video_url: storedVideoValue,
    notes_available: false,
    sort_order: nextLectureNumber,
  })

  if (lecErr) {
    if (uploadedPath) await supabase.storage.from('recorded-lectures').remove([uploadedPath])
    return { error: lecErr.message }
  }

  return {}
}
