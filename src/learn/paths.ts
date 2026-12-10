import { getLesson } from './lessons'
import type { Lesson } from './types'

/** O'quv yo'li: bir mavzudagi darslar tavsiya etilgan tartibda. */
export interface LearningPath {
  id: string
  title: string
  summary: string
  /** Dars id'lari, o'tish tartibida. */
  lessons: string[]
}

export const PATHS: LearningPath[] = [
  {
    id: 'backend-basics',
    title: 'Backend asoslari',
    summary: 'So‘rov brauzerdan serverga qanday yetib boradi: ulanish, nom aniqlash, yukni taqsimlash va himoya.',
    lessons: ['http-handshakes', 'dns-resolution', 'load-balancer-basics', 'rate-limiting'],
  },
  {
    id: 'databases',
    title: 'Ma’lumotlar bazasi',
    summary: 'Tranzaksiyalar, indekslar, nusxalash va bo‘lish: bitta serverdan klastergacha.',
    lessons: ['postgres-isolation', 'btree-index', 'replication-failover', 'sharding-hashing'],
  },
  {
    id: 'reliability',
    title: 'Ishonchlilik',
    summary: 'Nosozliklar zanjirini to‘xtatish, kelishuv (consensus) va yukni chetga olib chiqish.',
    lessons: ['resilience-patterns', 'raft-consensus', 'cdn-caching'],
  },
  {
    id: 'infra',
    title: 'Infra',
    summary: 'Ilovani image’ga yig‘ish va klasterda ishga tushirish, masshtablash, xavfsiz deploy.',
    lessons: ['docker-layers', 'kubernetes-basics'],
  },
  {
    id: 'js-and-queues',
    title: 'JavaScript va navbatlar',
    summary: 'JS runtime ichida nima bo‘ladi va xizmatlar xabarlar orqali qanday gaplashadi.',
    lessons: ['event-loop-order', 'js-memory', 'code-graph-flow', 'kafka-basics', 'rabbitmq-routing', 'redis-cache'],
  },
]

export function pathLessons(path: LearningPath): Lesson[] {
  return path.lessons.map((id) => getLesson(id)).filter((l): l is Lesson => !!l)
}

/** Dars kiradigan yo'llar. */
export function pathsFor(lessonId: string): LearningPath[] {
  return PATHS.filter((p) => p.lessons.includes(lessonId))
}

/** Yo'lda shu darsdan keyingi dars (oxirgisi bo'lsa — undefined). */
export function nextInPath(path: LearningPath, lessonId: string): Lesson | undefined {
  const i = path.lessons.indexOf(lessonId)
  return i >= 0 ? getLesson(path.lessons[i + 1] ?? '') : undefined
}

/** Yakunlanganlar soni va davom ettirish uchun birinchi yakunlanmagan dars. */
export function pathProgress(path: LearningPath, completed: Record<string, true>): { done: number; total: number; next: Lesson | undefined } {
  const lessons = pathLessons(path)
  return { done: lessons.filter((l) => completed[l.id]).length, total: lessons.length, next: lessons.find((l) => !completed[l.id]) }
}
