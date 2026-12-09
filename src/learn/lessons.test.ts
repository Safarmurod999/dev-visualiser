import { getVisualisation } from '@/catalog/catalog'
import { LOOP_SAMPLES } from '@/visualisations/event-loop/samples'
import { GRAPH_SAMPLES } from '@/visualisations/code-graph/samples'
import { SAMPLES } from '@/visualisations/js-stepper/samples'
import { KAFKA_SCENARIOS } from '@/visualisations/kafka/scenarios'
import { RABBIT_SCENARIOS } from '@/visualisations/rabbitmq/presets'
import { REDIS_SCENARIOS } from '@/visualisations/redis/presets'
import { LB_SCENARIOS } from '@/visualisations/load-balancer/presets'
import { RESILIENCE_SCENARIOS } from '@/visualisations/resilience/presets'
import { RATE_LIMITER_SCENARIOS } from '@/visualisations/rate-limiter/presets'
import { PG_SCENARIOS } from '@/visualisations/postgres-tx/presets'
import { BT_SCENARIOS } from '@/visualisations/btree/presets'
import { REPLICATION_SCENARIOS } from '@/visualisations/replication/presets'
import { SHARDING_SCENARIOS } from '@/visualisations/sharding/presets'
import { RAFT_SCENARIOS } from '@/visualisations/raft/presets'
import { HTTP_SCENARIOS } from '@/visualisations/http/presets'
import { DNS_SCENARIOS } from '@/visualisations/dns/presets'
import { CDN_SCENARIOS } from '@/visualisations/cdn/presets'
import { DOCKER_SCENARIOS } from '@/visualisations/docker/presets'
import { K8S_SCENARIOS } from '@/visualisations/kubernetes/presets'
import { VISUALISATION_COMPONENTS } from '@/visualisations/registry'
import { answerKey, useLearnStore } from './learnStore'
import { LESSONS } from './lessons'
import { lessonScore } from './score'

const SCENARIO_IDS: Record<string, string[]> = {
  kafka: KAFKA_SCENARIOS.map((s) => s.id),
  rabbitmq: RABBIT_SCENARIOS.map((s) => s.id),
  redis: REDIS_SCENARIOS.map((s) => s.id),
  'load-balancer': LB_SCENARIOS.map((s) => s.id),
  resilience: RESILIENCE_SCENARIOS.map((s) => s.id),
  'rate-limiter': RATE_LIMITER_SCENARIOS.map((s) => s.id),
  'postgres-tx': PG_SCENARIOS.map((s) => s.id),
  btree: BT_SCENARIOS.map((s) => s.id),
  replication: REPLICATION_SCENARIOS.map((s) => s.id),
  sharding: SHARDING_SCENARIOS.map((s) => s.id),
  raft: RAFT_SCENARIOS.map((s) => s.id),
  http: HTTP_SCENARIOS.map((s) => s.id),
  dns: DNS_SCENARIOS.map((s) => s.id),
  cdn: CDN_SCENARIOS.map((s) => s.id),
  docker: DOCKER_SCENARIOS.map((s) => s.id),
  kubernetes: K8S_SCENARIOS.map((s) => s.id),
}
const SAMPLE_IDS: Record<string, string[]> = {
  'js-stepper': SAMPLES.map((s) => s.id),
  'event-loop': LOOP_SAMPLES.map((s) => s.id),
  'code-graph': GRAPH_SAMPLES.map((s) => s.id),
}

describe('lessons', () => {
  it('have unique ids', () => {
    expect(new Set(LESSONS.map((l) => l.id)).size).toBe(LESSONS.length)
  })

  it.each(LESSONS.map((l) => [l.id, l] as const))('%s points at real visualisations, scenarios and samples', (_id, lesson) => {
    expect(getVisualisation(lesson.vizId)?.status).toBe('available')
    expect(VISUALISATION_COMPONENTS[lesson.vizId]).toBeDefined()
    expect(lesson.steps.length).toBeGreaterThan(1)
    for (const step of lesson.steps) {
      if (step.state?.sc !== undefined) expect(SCENARIO_IDS[lesson.vizId]).toContain(step.state.sc)
      if (step.state?.sample !== undefined) expect(SAMPLE_IDS[lesson.vizId]).toContain(step.state.sample)
      if (step.question) {
        const q = step.question
        expect(q.options.length).toBeGreaterThanOrEqual(2)
        expect(q.answer).toBeGreaterThanOrEqual(0)
        expect(q.answer).toBeLessThan(q.options.length)
        expect(q.explain.length).toBeGreaterThan(10)
      }
    }
  })

  it('includes both quiz and what-if questions', () => {
    const kinds = new Set(LESSONS.flatMap((l) => l.steps.map((s) => s.question?.kind).filter(Boolean)))
    expect(kinds).toEqual(new Set(['quiz', 'what-if']))
  })
})

describe('learn store', () => {
  it('records answers, scores and resets a lesson', () => {
    const lesson = LESSONS[0]
    const qStep = lesson.steps.findIndex((s) => s.question)
    const { answer, complete, resetLesson } = useLearnStore.getState()
    answer(lesson.id, qStep, lesson.steps[qStep].question!.answer)
    complete(lesson.id)
    let st = useLearnStore.getState()
    expect(st.answers[answerKey(lesson.id, qStep)]).toBe(lesson.steps[qStep].question!.answer)
    expect(lessonScore(lesson, st.answers)).toMatchObject({ correct: 1, answered: 1 })
    expect(st.completed[lesson.id]).toBe(true)
    resetLesson(lesson.id)
    st = useLearnStore.getState()
    expect(lessonScore(lesson, st.answers).answered).toBe(0)
    expect(st.completed[lesson.id]).toBeUndefined()
  })
})
