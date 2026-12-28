/**
 * basicS — Multi-Subject Curriculum Data
 *
 * Fully modular and extensible:
 * Units, Lectures, Study Materials, Modules, Practice Work, and Tests.
 */

export interface LectureItem {
  id: string
  lectureNumber: number
  title: string
  duration: string
  videoUrl?: string
  notesAvailable: boolean
}

export interface UnitItem {
  id: string
  unitNumber: number
  title: string
  description: string
  lectures: LectureItem[]
}

export interface StudyMaterialItem {
  id: string
  title: string
  type: 'PDF Formula Sheet' | 'Handwritten Lecture Notes' | 'Numerical Problem Book' | 'Derivation Compendium'
  fileSize: string
  pages: number
  description: string
  downloadUrl?: string
}

export interface ModuleItem {
  id: string
  title: string
  description: string
  duration: string
  lessonsCount: number
  topics: string[]
}

export interface PracticeItem {
  id: string
  title: string
  problemsCount: number
  estimatedTime: string
  difficulty: 'Beginner' | 'Intermediate' | 'Advanced'
  description: string
}

export interface TestItem {
  id: string
  title: string
  type: 'Quiz' | 'Unit Assessment' | 'Final Exam'
  questionsCount: number
  duration: string
  passingScore: number // in percentage, e.g. 75
}

export interface Subject {
  id: string
  name: string
  code: string
  level: 'Foundational' | 'Core' | 'Advanced'
  tagline: string
  description: string
  accentColor: 'teal' | 'gold'
  instructor: string
  instructorRole: string
  rating: number
  enrolledStudents: string
  modules: ModuleItem[]
  practiceWork: PracticeItem[]
  tests: TestItem[]
  units: UnitItem[]
  studyMaterials: StudyMaterialItem[]
}

export type Course = Subject
