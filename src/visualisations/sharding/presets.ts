import { SCENARIO_FORMAT, type Scenario } from '@/engine'
import { shardingConfig, type ShardingConfig, type ShardingInput } from './model'

export type ShardingScenario = Scenario<ShardingConfig, ShardingInput>

const t = (sec: number) => Math.round(sec * 20)

function scenario(
  id: string,
  title: string,
  summary: string,
  config: Partial<ShardingConfig>,
  script: [number, ShardingInput][],
  narrative: [number, string][],
  level: ShardingScenario['level'] = 'o‘rta',
): ShardingScenario {
  return {
    format: SCENARIO_FORMAT,
    model: 'sharding',
    id,
    title,
    summary,
    level,
    seed: id,
    config: shardingConfig(config),
    script: script.map(([sec, input]) => ({ tick: t(sec), input, scripted: true })),
    narrative: narrative.map(([sec, text]) => ({ tick: t(sec), text })),
  }
}

export const SHARDING_SCENARIOS: ShardingScenario[] = [
  scenario(
    'modulo-vs-consistent',
    'hash % N va consistent hashing',
    'Tugun qo‘shilganda hash % N deyarli hamma kalitni ko‘chiradi, consistent hashing esa ~1/(N+1) ni.',
    { strategy: 'modulo', nodes: 4, vnodes: 64, migrationRate: 120 },
    [
      [4, { type: 'addNode' }],
      [14, { type: 'setStrategy', strategy: 'consistent' }],
      [24, { type: 'addNode' }],
    ],
    [
      [0, '**hash % N**: kalit egasi = `hash(key) % 4`. 600 kalit 4 shard’ga deyarli teng taqsimlangan.'],
      [4, '**E qo‘shildi**, endi `% 5`. Deyarli har kalitning qoldig‘i o‘zgaradi — **~80% kalit** boshqa shard’ga ko‘chishi kerak. “Ko‘chmoqda” ko‘rsatkichi va halqadagi belgilangan nuqtalarga qarang.'],
      [9, 'Ko‘chirish soniyalab davom etadi: shu vaqt ichida tarmoq va disk ma’lumot tashish bilan band, keshlar sovuq. Katta bazada bu soatlar.'],
      [14, 'Endi **consistent hashing**ga o‘tamiz (bu ham bir martalik to‘liq ko‘chirish). Har tugun halqada 64 ta virtual nuqtaga ega; kalit soat yo‘nalishidagi birinchi nuqtaning egasiga tegishli.'],
      [24, '**F qo‘shildi**. Faqat F ning nuqtalari oldidagi yoylardagi kalitlar ko‘chadi — **~1/6 (≈17%)**. Qolgan kalitlar joyida qoladi. Hodisalar jurnalida ikkala foizni solishtiring.'],
    ],
    'boshlang‘ich',
  ),
  scenario(
    'virtual-nodes',
    'Virtual tugunlar yukni tekislaydi',
    'Har tugun halqada bitta nuqta bo‘lsa, yoylar notekis; virtual tugunlar ko‘payganda taqsimot tekislanadi.',
    { strategy: 'consistent', nodes: 5, vnodes: 1, rate: 200, capacity: 80 },
    [
      [6, { type: 'setVnodes', vnodes: 8 }],
      [13, { type: 'setVnodes', vnodes: 128 }],
    ],
    [
      [0, 'Har tugun halqada **bitta nuqta**. Nuqtalar tasodifiy joylashgan, shuning uchun yoylar uzunligi har xil: ba’zi tugunlar kalitlarning 2–3 baravar ko‘p qismini oladi va sig‘imdan oshadi.'],
      [6, '**8 ta virtual tugun**: har tugun halqada 8 joyda. Yoylar maydalanadi va o‘rtacha tekislanadi — nomutanosiblik kamayadi.'],
      [13, '**128 ta virtual tugun**: taqsimot deyarli teng. Bunga xotira (halqa jadvali) va hisoblash narxi to‘lanadi, lekin u arzon. Cassandra’da `num_tokens`, DynamoDB/Riak’da shu g‘oya.'],
      [18, 'Qo‘shimcha foyda: tugun chiqib ketsa, uning kalitlari **ko‘p qo‘shniga** bo‘linadi, bitta qo‘shniga emas (“Tugun yiqilishi” ssenariysida ko‘ring).'],
    ],
  ),
  scenario(
    'range-hot-shard',
    'Diapazon va ketma-ket ID: hot shard',
    'Ketma-ket ID’lar hamma yozuvni oxirgi diapazonga yuboradi; bo‘lish yordam bermaydi, hash yordam beradi.',
    { strategy: 'range', nodes: 4, pattern: 'sequential', rate: 120, capacity: 70 },
    [
      [8, { type: 'addNode' }],
      [16, { type: 'setStrategy', strategy: 'consistent' }],
    ],
    [
      [0, '**Diapazon sharding**: A — eng kichik ID’lar, D — eng kattalar. Qo‘shni ID’lar bir joyda, shuning uchun diapazon so‘rovlari (`WHERE id BETWEEN …`) bitta shard’ga tushadi.'],
      [3, 'Lekin yangi yozuvlar **ketma-ket ID** bilan keladi (auto-increment, vaqt). Hammasi oxirgi diapazonga — **D** sig‘imdan oshdi, qolganlari bo‘sh turibdi.'],
      [8, '**E qo‘shildi**: eng yuklangan diapazon (D) o‘rtasidan bo‘lindi. Lekin yangi ID’lar yana yuqori yarmiga — endi **E** issiq. Bo‘lish ketma-ket yozuvlar muammosini hal qilmaydi.'],
      [16, '**Hash** bo‘yicha taqsimlashga o‘tildi: ketma-ket ID’larning hash’i halqa bo‘ylab sochiladi, yuk teng. Narxi — diapazon so‘rovlari endi hamma shard’ga boradi.'],
      [22, 'Amalda: UUID/hash-prefiks kalitlar, yoki `(hash(user_id), created_at)` kabi kompozit kalit — bir foydalanuvchi ichida tartib saqlanadi, umumiy yuk esa tarqaladi.'],
    ],
  ),
  scenario(
    'hot-key',
    'Issiq kalit',
    'Bitta mashhur kalit bitta shard’ni yuklaydi; tugun qo‘shish yordam bermaydi.',
    { strategy: 'consistent', nodes: 4, vnodes: 64, pattern: 'hot', hotShare: 0.45, rate: 160, capacity: 70 },
    [
      [7, { type: 'addNode' }],
      [14, { type: 'addNode' }],
    ],
    [
      [0, 'So‘rovlarning **45%** bitta kalitga — `user:0` (mashhur akkaunt, viral post). U bitta shard’da yashaydi va o‘sha shard sig‘imdan oshdi.'],
      [7, 'Tugun qo‘shdik. Kalitlarning bir qismi ko‘chdi, lekin `user:0` bitta kalit — u baribir **bitta** shard’da. Yuk grafigida bitta chiziq hamon yuqorida.'],
      [14, 'Yana tugun — natija o‘sha. Sharding kalitlar **orasida** yukni taqsimlaydi, bitta kalit **ichida** emas.'],
      [18, 'Yechimlar: issiq kalitni keshlash (Redis/CDN), o‘qish replikalari, kalitni “tuzlash” (`user:0#1..#8` ga bo‘lib yozish va o‘qishda yig‘ish), yoki mashhur obyektlar uchun alohida yo‘l.'],
    ],
  ),
  scenario(
    'node-failure',
    'Tugun yiqilishi',
    'Virtual tugunlarsiz yiqilgan tugunning hamma kalitlari bitta qo‘shniga o‘tadi va uni ham yiqitadi.',
    { strategy: 'consistent', nodes: 5, vnodes: 1, rate: 120, capacity: 60, migrationRate: 200 },
    [
      [5, { type: 'crash', node: 2 }],
      [8, { type: 'removeNode', node: 2 }],
      [16, { type: 'setVnodes', vnodes: 64 }],
    ],
    [
      [0, 'Consistent hashing, **virtual tugunlarsiz** (har tugun halqada bitta nuqta).'],
      [5, '**C yiqildi** — halqadagi eng uzun yoy uniki edi (kalitlarning deyarli yarmi). Uning kalitlariga so‘rovlar xato qaytaradi: replika yo‘q, ma’lumot faqat C da edi.'],
      [8, 'Monitor C ni halqadan chiqardi. C ning yoyi **butunlay** soat yo‘nalishidagi keyingi tugunga o‘tdi: u endi ikki tugunning yukini ko‘tarmoqda va sig‘imdan oshdi (zanjirli yiqilish xavfi).'],
      [16, '**64 virtual tugun**: kalitlar halqa bo‘ylab maydalanadi, C ning ulushi endi barcha qolgan tugunlarga teng bo‘linadi. Shuning uchun Cassandra, DynamoDB kabi tizimlarda virtual tugunlar standart.'],
      [22, 'Eslatma: haqiqiy tizimda har kalit **bir nechta** ketma-ket tugunda saqlanadi (replication factor), shuning uchun yiqilish xatolarga emas, faqat yuk qayta taqsimlanishiga olib keladi.'],
    ],
  ),
]
