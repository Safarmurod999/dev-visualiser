# Kubernetes (24-qadam) — `/viz/kubernetes`

Kod: `src/visualisations/kubernetes`. Tick modeli (`SimulationEngine`, 100 ms tick, 10 tick/s). Bitta Deployment
(`web`) va uning Service'i bir nechta node'da. Vaqt siqilgan: hamma kechikishlar soniyalarda (haqiqatda o'nlab
soniya yoki daqiqa). Trafik deterministik: tasodif ishlatilmaydi.

## Model (`model.ts`)

- **Node'lar:** `nodes` ta, har birida `nodeCpu` (millicore) va `nodeMem` (MB) ajratiladigan resurs. Holatlar:
  Ready, NotReady (yiqilgan), Provisioning (autoscaler yaratmoqda).
- **Scheduler (`pickNode`):** filtrlash — node Ready, bo'sh CPU va xotira (requests bo'yicha, Terminating pod'lar
  ham hisobga olinadi) pod'ning `requests` idan kam emas; baholash — eng bo'sh node (LeastAllocated). Mos node
  bo'lmasa pod Pending qoladi va sababi yoziladi: `0/3 node mos: 3 ta — CPU yetmaydi`.
- **Pod hayoti:** Pending → ContainerCreating (image yuklash, 1 s) → Running. Ilova `startup` soniyada so'rovlarga
  javob bera boshlaydi. Yiqilsa — CrashLoopBackOff, kutish 1, 2, 4, 8, 16 s. O'chirilganda — Terminating (1 s).
- **Probe'lar:** readiness bo'lsa pod Service'ga ilova tayyor bo'lganda qo'shiladi va osilib qolsa (1 s) chiqariladi;
  bo'lmasa konteyner ishga tushishi bilan qo'shiladi. Liveness osilib qolgan konteynerni 3 s dan keyin qayta
  ishga tushiradi.
- **Service:** so'rovlar endpoint'lar (Ready pod'lar) orasida teng bo'linadi. Pod ko'tara oladigani
  `cpuLimit / cpuPerReq` so'rov/s; ortig'i, javob bera olmaydigan pod'ga (yuklanmoqda, osilgan, node yiqilgan)
  tushgan so'rovlar — xato.
- **Rolling deploy:** `maxSurge` (jami ko'pi bilan `desired + maxSurge` pod) va `maxUnavailable` (tayyorlari kamida
  `desired − maxUnavailable`). Tayyor bo'lmagan eski pod'lar bemalol o'chiriladi. 12 s oldinga siljish bo'lmasa —
  ProgressDeadlineExceeded. `rollback` — oldingi shablonga qaytish.
- **Versiyalar:** `deploy { kind }` — `ok`, `broken` (ishga tushishi bilan yiqiladi), `leak` (+20 MB/s; `memLimit` dan
  oshsa OOMKilled).
- **HPA:** har 1 s: `tavsiya = ⌈jami CPU / (maqsad% × cpuRequest)⌉`, ±10% tolerantlik, `[hpaMin, hpaMax]` ichida.
  Ko'paytirish darhol; kamaytirish `stabilization` oynasidagi eng katta tavsiyagacha. CPU limit bilan cheklangani
  uchun keskin o'sishda HPA bir necha qadamda yetib boradi.
- **Cluster autoscaler:** 2 s dan ko'p kutgan Pending pod bo'lsa yangi node (`provision` s, ko'pi bilan `maxNodes`);
  15 s bo'sh turgan qo'shimcha node o'chiriladi.
- **Chaos:** `nodeDown` (2 s dan keyin endpoint'lardan chiqariladi, 5 s dan keyin pod'lar boshqa node'da qayta
  yaratiladi), `nodeUp`, `killPod`, `hangPod`.
- **Metrikalar** (har 0.5 s): desired va tayyor pod'lar, CPU (requests'ga %), HPA maqsadi, muvaffaqiyatli va xato
  so'rov/s, Pending va tayyor bo'lmagan pod'lar.

## Ko'rinish (`view/`)

- `Cluster` — Service qatori, node qutilari (CPU va RAM — requests bo'yicha band joy), ichida pod kartalari
  (holat matni + rang, versiya, restart'lar, xotira), Pending pod'lar alohida. Pod'ni bosib `PodDetails`.
- `Controls` — replikalar, probe'lar, strategiya, deploy/rollback; HPA va cluster autoscaler; trafik; chaos.
- Grafiklar: replikalar, CPU, so'rovlar, tayyor bo'lmagan pod'lar. Hodisalar jurnali.

## Ssenariylar (`presets.ts`)

| id | Nima ko'rsatadi |
| --- | --- |
| `pending` | 700m pod'lar: jami joy bor, lekin hech bir node'ga sig'maydi → Pending, autoscaler yangi node qo'shadi |
| `hpa` | trafik 5 barobar: xatolar, HPA ikki qadamda 3 → 8 → 10, stabilizatsiyadan keyin 3 ga qaytadi |
| `rolling` | maxSurge 1 / maxUnavailable 1, readiness bilan: xato yo'q |
| `no-readiness` | probe'siz: “tayyor” pod'lar hali yuklanmoqda → to'liq uzilish |
| `crashloop` | buzuq versiya: CrashLoopBackOff, rollout to'xtaydi, eski pod'lar xizmat qiladi, rollback |
| `node-failure` | node yiqiladi: aniqlanguncha xatolar, eviction, boshqa node'larda qayta yaratish |
| `memory-leak` | rollout muvaffaqiyatli, keyin OOMKilled va restart'lar, rollback |

Ulashish: `{ sc, play? }` yoki to'liq `{ sc, cfg, seed, in, t }`.

## Dars

`kubernetes-basics` — 6 qadam, 4 savol (Pending sababi, HPA stabilizatsiyasi, maxUnavailable, CrashLoopBackOff).

## Soddalashtirishlar

Bitta Deployment; affinity, taint/toleration, PodDisruptionBudget, priority/preemption yo'q. Node yiqilganda pod'lar
eviction'da darhol o'chiriladi (haqiqatda Terminating holatida qoladi). HPA scale-up policy'lari va metrics-server
kechikishi modellashtirilmagan. Rebalans yo'q: tiklangan node bo'sh qoladi.
