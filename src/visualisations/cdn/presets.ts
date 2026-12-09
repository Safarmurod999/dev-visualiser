import { SCENARIO_FORMAT, type Scenario } from '@/engine'
import { cdnConfig, TICKS_PER_SECOND, type CdnConfig, type CdnInput } from './model'

export type CdnScenario = Scenario<CdnConfig, CdnInput>

const t = (sec: number) => Math.round(sec * TICKS_PER_SECOND)

function scenario(
  id: string,
  title: string,
  summary: string,
  config: Partial<CdnConfig>,
  script: [number, CdnInput][],
  narrative: [number, string][],
  level: CdnScenario['level'] = 'o‘rta',
): CdnScenario {
  return {
    format: SCENARIO_FORMAT,
    model: 'cdn',
    id,
    title,
    summary,
    level,
    seed: id,
    config: cdnConfig(config),
    script: script.map(([sec, input]) => ({ tick: t(sec), input, scripted: true })),
    narrative: narrative.map(([sec, text]) => ({ tick: t(sec), text })),
  }
}

export const CDN_SCENARIOS: CdnScenario[] = [
  scenario(
    'cold-start',
    'Sovuq start va qizish',
    'Keshlar bo‘sh: avval hamma narsa origin’ga, keyin hit ratio o‘sadi va origin yuki tushadi.',
    {},
    [],
    [
      [0, 'Sayt yangi CDN’ga ulandi, to‘rtta edge (PoP) keshi **bo‘sh**. Foydalanuvchilar eng yaqin edge’ga boradi; origin — Frankfurtda. 300 ta obyekt, mashhurligi notekis (Zipf): bir nechtasi juda ko‘p so‘raladi.'],
      [2, 'Har birinchi so‘rov — **miss**: edge obyektni origin’dan oladi. Toshkent va Singapur foydalanuvchilari origin masofasini sezadi (100–180 ms).'],
      [8, 'Mashhur obyektlar keshga tushdi: **hit ratio** o‘smoqda, origin yuki tushmoqda. Hit bo‘lgan so‘rov ~15 ms — mintaqadan chiqmaydi.'],
      [20, 'Barqaror holat: so‘rovlarning katta qismi keshdan. Qolgan miss’lar — kam so‘raladigan obyektlar (“uzun dum”) va kesh sig‘imi (150 obyekt) yetmagani uchun chiqarilganlar.'],
    ],
    'boshlang‘ich',
  ),
  scenario(
    'shield',
    'Origin shield',
    'Shield yoqilganda edge miss’lari origin o‘rniga umumiy keshga tushadi: origin yuki bir necha barobar kamayadi.',
    { ttl: 40 },
    [
      [15, { type: 'purge' }],
      [15, { type: 'setShield', on: true }],
    ],
    [
      [0, 'Avval **shield’siz**: har edge o‘z miss’ini to‘g‘ridan-to‘g‘ri origin’ga yuboradi. Bitta obyekt 4 mintaqada 4 marta olinadi.'],
      [6, 'Origin yuki grafigiga qarang — sovuq startdagi cho‘qqini eslab qoling.'],
      [15, 'Keshlar tozalandi va **origin shield** yoqildi: endi edge’lar Frankfurtdagi shield’dan so‘raydi. Bitta obyekt uchun origin’ga faqat **bitta** so‘rov ketadi — qolgan mintaqalar shield’dan oladi.'],
      [22, 'Ikkinchi cho‘qqi ancha past. Narxi: shield’da miss bo‘lsa bir qadam ko‘proq yo‘l. Foydasi: origin yuki va trafigi kamayadi, TTL tugaganda ham origin’ga “to‘lqin” kichik.'],
    ],
  ),
  scenario(
    'purge',
    'Purge: origin’ga to‘lqin',
    'Hamma kesh bir vaqtda tozalansa, barcha so‘rovlar origin’ga tushadi va u bo‘g‘iladi.',
    { originCapacity: 100 },
    [[12, { type: 'purge' }]],
    [
      [0, 'Kesh qizimoqda. Origin sig‘imi — **100 so‘rov/s** (grafikdagi punktir chiziq).'],
      [10, 'Hammasi barqaror: origin’ga juda oz so‘rov boradi, u bemalol ishlaydi.'],
      [12, 'Deploy’dan keyin **to‘liq purge** qilindi. Barcha edge’lar bir vaqtda bo‘sh — har mashhur obyekt uchun miss.'],
      [14, 'Origin yuki sig‘imdan oshdi: javob vaqti keskin o‘sdi (navbat). Foydalanuvchilar barcha mintaqalarda sekinlikni sezadi.'],
      [24, 'Kesh qayta qizidi. Amaliy maslahat: hammasini emas, faqat o‘zgargan fayllarni tozalang; fayl nomiga versiya qo‘shing (`app.3f2a.js`) — purge kerak bo‘lmaydi.'],
    ],
  ),
  scenario(
    'no-store',
    'Noto‘g‘ri `no-store`',
    'Statik fayllarga `Cache-Control: no-store` berilgan: CDN hech narsani keshlamaydi.',
    { cacheControl: 'no-store', originCapacity: 150 },
    [[14, { type: 'setCache', cacheControl: 'max-age', ttl: 60 }]],
    [
      [0, 'Backend statik fayllarga ham **`Cache-Control: no-store`** qaytarmoqda (masalan, umumiy middleware). CDN buni hurmat qiladi — hech narsa keshlanmaydi.'],
      [5, 'Hit ratio **0%**. Har so‘rov origin’ga: CDN foyda bermayapti, faqat bir qadam qo‘shmoqda. Uzoq mintaqalarda kechikish yuqori, origin og‘ir yuklangan.'],
      [14, 'Sarlavha tuzatildi: **`Cache-Control: public, max-age=60`**. Bir necha soniyada hit ratio o‘sib, origin yuki tushadi.'],
    ],
    'boshlang‘ich',
  ),
  scenario(
    'viral',
    'Virusli kontent (hot object)',
    'Yangi video to‘satdan so‘rovlarning yarmini oladi: CDN uni bir marta oladi va qolganini keshdan beradi.',
    { rate: 300, originCapacity: 120 },
    [
      [10, { type: 'viral', share: 0.5 }],
      [22, { type: 'stopViral' }],
    ],
    [
      [0, 'Oddiy kun: kesh qizimoqda, trafik 300 so‘rov/s.'],
      [10, 'Yangi video **virusli** bo‘ldi: so‘rovlarning **50%** bitta obyektga. U hali hech qaysi keshda yo‘q.'],
      [11, 'Har edge bu obyekt uchun **bitta** so‘rov yubordi; olinayotgan paytda kelgan yuzlab so‘rovlar o‘sha javobni kutdi (**request collapsing**). Origin faqat 4 ta so‘rov oldi — “Virusli obyekt → origin” ko‘rsatkichiga qarang.'],
      [16, 'Hit ratio hatto oshdi: issiq obyekt keshda. CDN’siz bu 150 so‘rov/s to‘g‘ridan-to‘g‘ri origin’ga tushardi. Shield yoqilsa — origin’ga atigi 1 ta so‘rov.'],
    ],
  ),
]
