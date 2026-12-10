import { SCENARIO_FORMAT, type Scenario } from '@/engine'
import { k8sConfig, TICKS_PER_SECOND, type K8sConfig, type K8sInput } from './model'

export type K8sScenario = Scenario<K8sConfig, K8sInput>

const t = (sec: number) => Math.round(sec * TICKS_PER_SECOND)

function scenario(
  id: string,
  title: string,
  summary: string,
  config: Partial<K8sConfig>,
  script: [number, K8sInput][],
  narrative: [number, string][],
  level: K8sScenario['level'] = 'o‘rta',
): K8sScenario {
  return {
    format: SCENARIO_FORMAT,
    model: 'kubernetes',
    id,
    title,
    summary,
    level,
    seed: id,
    config: k8sConfig(config),
    script: script.map(([sec, input]) => ({ tick: t(sec), input, scripted: true })),
    narrative: narrative.map(([sec, text]) => ({ tick: t(sec), text })),
  }
}

/** Rolling deploy ssenariylari uchun umumiy sozlama: 6 replika, 40% CPU. */
const ROLLING: Partial<K8sConfig> = { replicas: 6, rate: 240, maxSurge: 1, maxUnavailable: 1 }

export const K8S_SCENARIOS: K8sScenario[] = [
  scenario(
    'pending',
    'Sig‘im yetmaydi → Pending',
    'Har pod 700m CPU so‘raydi: node’larda jami joy bor, lekin bittasida ham yetarli emas.',
    { cpuRequest: 700, cpuLimit: 1000, replicas: 6, rate: 120 },
    [
      [3, { type: 'scale', replicas: 8 }],
      [12, { type: 'setAutoscaler', on: true }],
    ],
    [
      [0, 'Uchta node, har birida **2000m** CPU. Har pod **requests: 700m** so‘raydi — scheduler har node’ga ikkitadan joylashtirdi (1400m), har birida 600m qoldi.'],
      [3.5, '`kubectl scale --replicas=8`. Ikki yangi pod **Pending**: jami bo‘sh CPU 1800m, lekin pod bo‘linmaydi — bitta node’da 700m bo‘lishi kerak. Pod ustiga bosib sababini ko‘ring.'],
      [12, 'Scheduler requests bo‘yicha ishlaydi, haqiqiy yuk bo‘yicha emas: pod’lar hozir atigi 100m ishlatsa ham joy “band”. **Cluster autoscaler** yoqildi.'],
      [13, 'Autoscaler Pending pod’larni ko‘rib yangi node so‘radi. Bulutda VM yaratish va klasterga qo‘shish vaqt oladi.'],
      [25, 'Yangi node tayyor — scheduler Pending pod’larni unga joylashtirdi. Saboq: requests’ni haqiqiy ehtiyojga yaqin qo‘ying va node hajmini pod hajmiga mos tanlang.'],
    ],
    'boshlang‘ich',
  ),
  scenario(
    'hpa',
    'Trafik o‘sishi va HPA',
    'Trafik 5 barobar o‘sadi: HPA replikalarni CPU bo‘yicha ko‘paytiradi, keyin sekin kamaytiradi.',
    { hpa: true, hpaMin: 3, hpaMax: 10, replicas: 3, rate: 120 },
    [
      [5, { type: 'setTraffic', rate: 600, ramp: 1 }],
      [35, { type: 'setTraffic', rate: 120, ramp: 3 }],
    ],
    [
      [0, '3 pod, 120 so‘rov/s: har pod ~200m CPU ishlatadi — **requests (500m)** ning 40%. HPA maqsadi **60%**.'],
      [5.5, 'Trafik keskin **600 so‘rov/s** ga o‘sdi. Uch pod CPU limitiga (750m) yetdi — ko‘tara olmagan so‘rovlar **xato** bo‘lmoqda.'],
      [6.5, 'HPA har soniya o‘lchaydi: `kerakli = ⌈jami CPU / (60% × 500m)⌉` → **8**. Lekin pod’lar limitda “tiqilgan”, haqiqiy ehtiyoj ko‘rinmaydi — shuning uchun HPA kamroq so‘radi.'],
      [10, 'Yangi pod’lar readiness’dan o‘tdi, xatolar to‘xtadi. CPU hali 75% — maqsaddan yuqori.'],
      [11.5, 'Endi haqiqiy yuk ko‘rinadi: HPA yana oshirdi → **10** (maksimum). Bir necha soniyadan keyin CPU maqsadda — 60%.'],
      [38, 'Trafik qaytib tushdi. HPA kamaytirishga shoshilmaydi: **stabilizatsiya oynasi** (15 s) ichidagi eng katta tavsiyani oladi — trafik qaytsa pod’lar tayyor turadi.'],
      [52.5, 'Oyna o‘tdi — replikalar minimumgacha (3) kamaydi.'],
    ],
  ),
  scenario(
    'rolling',
    'Rolling deploy (to‘g‘ri)',
    'Readiness probe bilan: yangi pod tayyor bo‘lgandagina eskisi o‘chiriladi, xato yo‘q.',
    ROLLING,
    [[3, { type: 'deploy', kind: 'ok' }]],
    [
      [0, '6 replika `web:1.0`. Strategiya: **maxSurge 1** (ko‘pi bilan 7 pod), **maxUnavailable 1** (kamida 5 tayyor). Readiness probe yoqilgan.'],
      [3.5, '`kubectl set image web=web:1.1`. Ikki yangi pod yaratildi (biri — qo‘shimcha) va bitta eski pod o‘chirildi: jami 7 tadan oshmaydi, tayyorlari 5 tadan kam emas.'],
      [6, 'Yangi pod’lar ishga tushmoqda: konteyner bor, lekin ilova hali yuklanmoqda (3 s). Readiness probe o‘tmaguncha Service ularga trafik yubormaydi.'],
      [9, 'Birinchi yangi pod’lar tayyor → navbatdagi eskilari o‘chiriladi. Shunday qilib bosqichma-bosqich.'],
      [16.5, 'Rollout tugadi: 6 pod `web:1.1` da, butun jarayonda **bitta ham xato yo‘q** (xatolar grafigiga qarang).'],
    ],
    'boshlang‘ich',
  ),
  scenario(
    'no-readiness',
    'Readiness probe’siz deploy',
    'Konteyner ishga tushishi bilan pod “tayyor” deb hisoblanadi: ilova hali yuklanayotganda trafik keladi.',
    { ...ROLLING, readiness: false, startup: 4 },
    [[3, { type: 'deploy', kind: 'ok' }]],
    [
      [0, 'Xuddi shu deploy, lekin **readiness probe yo‘q** va ilova 4 s da yuklanadi.'],
      [4.5, 'Konteyner ishga tushdi — Kubernetes uchun bu pod **Ready**. Service unga so‘rov yubormoqda, lekin ilova hali port ochmagan: **xatolar**.'],
      [6, 'Rollout ham shoshilmoqda: yangi pod’lar “tayyor” bo‘lgani uchun eski, ishlab turgan pod’lar birin-ketin o‘chirildi.'],
      [7, 'Rollout 4 soniyada “tugadi”, lekin hech bir yangi pod hali ishlamayapti — **to‘liq uzilish**.'],
      [11, 'Ilovalar yuklandi, xatolar to‘xtadi. Yechim: readiness probe (masalan, `/healthz`), ilova haqiqatan tayyor bo‘lganda javob beradi.'],
    ],
  ),
  scenario(
    'crashloop',
    'Buzuq versiya → CrashLoopBackOff',
    'Yangi versiya ishga tushishi bilan yiqiladi: rollout to‘xtaydi, eski pod’lar ishlashda davom etadi, keyin rollback.',
    ROLLING,
    [
      [3, { type: 'deploy', kind: 'broken' }],
      [28, { type: 'rollback' }],
    ],
    [
      [0, '6 replika `web:1.0`, readiness probe bor, maxSurge 1, maxUnavailable 1.'],
      [3.5, 'Yangi `web:1.1` da xato bor (masalan, muhit o‘zgaruvchisi yo‘q). Ikki yangi pod yaratildi, bitta eski pod o‘chirildi.'],
      [8, 'Ilova yiqildi (exit 1). Kubelet qayta ishga tushiradi, lekin har safar **ko‘proq kutadi**: 1, 2, 4, 8, 16 s — bu **CrashLoopBackOff**.'],
      [12, 'Yangi pod’lar hech qachon tayyor bo‘lmaydi, shuning uchun eski pod’lar o‘chirilmaydi: **5 ta eski pod xizmat qilmoqda**, foydalanuvchilar xato ko‘rmaydi. Bu readiness va maxUnavailable’ning foydasi.'],
      [17, 'Rollout progress deadline’dan o‘tdi — `kubectl rollout status` xato beradi (CI/CD shu yerda to‘xtashi kerak).'],
      [28.5, '`kubectl rollout undo`: Deployment oldingi shablonga qaytdi. Buzuq pod’lar o‘chiriladi, yetishmagan eski pod qayta yaratiladi.'],
    ],
  ),
  scenario(
    'node-failure',
    'Node yiqilishi',
    'Node javob bermay qoladi: pod’lar avval Service’dan chiqariladi, keyin boshqa node’larda qayta yaratiladi.',
    { ...ROLLING },
    [
      [5, { type: 'nodeDown' }],
      [25, { type: 'nodeUp' }],
    ],
    [
      [0, '6 pod uchta node’da (scheduler ularni teng tarqatdi). Trafik 240 so‘rov/s.'],
      [5.2, 'Node yiqildi. Kubernetes buni darhol bilmaydi: kubelet heartbeat kelmay qolguncha Service shu node’dagi pod’larga ham so‘rov yuboradi — **xatolar**.'],
      [7.5, 'Node **NotReady** deb belgilandi: uning pod’lari endpoint’lardan chiqarildi. Xatolar to‘xtadi, qolgan 4 pod yukni ko‘tarmoqda.'],
      [10.5, 'Eviction: yiqilgan node’dagi pod’lar o‘chirildi va ReplicaSet ularni **boshqa node’larda** qayta yaratdi.'],
      [25.5, 'Node qaytdi, lekin u bo‘sh: Kubernetes ishlab turgan pod’larni o‘zi qayta taqsimlamaydi (buning uchun descheduler yoki yangi deploy kerak).'],
    ],
  ),
  scenario(
    'memory-leak',
    'Xotira oqishi → OOMKilled',
    'Yangi versiya xotirani bo‘shatmaydi: pod limitga yetganda kernel uni o‘ldiradi va u qayta ishga tushadi.',
    ROLLING,
    [
      [3, { type: 'deploy', kind: 'leak' }],
      [60, { type: 'rollback' }],
    ],
    [
      [0, 'Pod’larda **limits.memory 512 MB**. Ilova odatda ~150 MB ishlatadi.'],
      [4, '`web:1.1` deploy qilindi — unda xotira oqishi bor (+20 MB/s).'],
      [16, 'Rollout **muvaffaqiyatli** tugadi: probe’lar oqishni sezmaydi, hamma pod tayyor.'],
      [25.5, 'Birinchi yangi pod 512 MB ga yetdi: **OOMKilled**. Konteyner qayta ishga tushdi (restarts ustuniga qarang) va oqish yana boshlandi.'],
      [45, 'Pod’lar navbat bilan o‘lib-tirilmoqda, har safar CrashLoopBackOff kutishi uzayadi. Xatolar kam, lekin tayyor pod’lar soni “arra” kabi tebranmoqda.'],
      [60.5, 'Rollback. Haqiqiy tizimda xotira grafiklari va restart soni bo‘yicha alert shu muammoni ertaroq ko‘rsatadi.'],
    ],
  ),
]
