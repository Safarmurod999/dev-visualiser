import type { Lesson } from './types'

/**
 * Darslar ro'yxati. Har qadamdagi `state` vizualizatsiyaga ulashish havolasi bilan bir xil
 * formatda yuklanadi (docs/LEARNING.md). Yangi dars qo'shish uchun shu massivga yozuv qo'shing.
 */
export const LESSONS: Lesson[] = [
  {
    id: 'kafka-basics',
    vizId: 'kafka',
    title: 'Kafka asoslari: partition, consumer group va lag',
    summary: 'Xabar producer’dan consumer’gacha qanday yetadi va nega lag paydo bo‘ladi.',
    level: 'boshlang‘ich',
    minutes: 10,
    steps: [
      {
        title: 'Sog‘lom klaster',
        body:
          'Producer xabarlarni **topic**’ka yozadi. Topic 6 ta **partition**’ga bo‘lingan, har biri 3 ta broker’da nusxalanadi.\n\n' +
          '▶ tugmasini bosing va xabarlar oqimini kuzating. Partition’ni bossangiz, inspector LEO, high watermark va commit offset’ni ko‘rsatadi.',
        state: { sc: 'healthy' },
      },
      {
        title: 'Consumer group',
        body:
          'Bitta guruhdagi consumer’lar partition’larni **bo‘lishib oladi**: har partition’ni guruhda faqat bitta consumer o‘qiydi. ' +
          'Shu sababli partition soni guruh parallelligining chegarasi.',
        question: {
          kind: 'quiz',
          question: 'Topic’da 6 ta partition bor. Guruhga 8 ta consumer qo‘shilsa, nechtasi xabar o‘qiydi?',
          options: ['8 tasi ham', '6 tasi, 2 tasi bo‘sh turadi', '4 tasi', 'Bittasi, qolganlari zaxira'],
          answer: 1,
          explain:
            'Partition guruh ichida faqat bitta consumer’ga beriladi. 6 partition — ko‘pi bilan 6 ta faol consumer. “Consumer’lar partition’dan ko‘p” ssenariysida buni ko‘rasiz.',
        },
      },
      {
        title: 'Consumer lag',
        body:
          'Endi producer 150 msg/s yozadi, consumer’lar esa jami 75 msg/s o‘qiydi. **Lag** = high watermark − commit offset.\n\n' +
          'O‘ynating va lag grafigini kuzating.',
        state: { sc: 'consumer-lag' },
        question: {
          kind: 'what-if',
          question: 'Nima bo‘ladi agar consumer’lar soni yozish tezligiga aynan tenglashtirilsa (150 = 150)?',
          options: [
            'Lag asta-sekin nolga tushadi',
            'Lag o‘sishdan to‘xtaydi, lekin to‘plangani kamaymaydi',
            'Lag yanada tez o‘sadi',
            'Kafka eski xabarlarni o‘chirib, lag’ni nolga tushiradi',
          ],
          answer: 1,
          explain:
            'Kirish = chiqish bo‘lsa, lag o‘zgarmaydi. To‘plangan lag’ni yopish uchun o‘qish tezligi yozishdan ANCHA yuqori bo‘lishi kerak. 42-soniyadagi izohga qarang.',
        },
      },
      {
        title: 'Broker yiqilishi',
        body:
          'Broker 0 ikki partition’ning **leader**’i. 8-soniyada u yiqiladi: ISR’dagi boshqa replika leader bo‘ladi.\n\n' +
          'Hodisalar logini va “ISR 2/3” belgilarini kuzating.',
        state: { sc: 'broker-failure' },
        question: {
          kind: 'what-if',
          question: 'RF=3, min.insync.replicas=2, acks=all. Nima bo‘ladi agar ikkinchi broker ham yiqilsa?',
          options: [
            'Hech narsa o‘zgarmaydi',
            'acks=all yozuvlar rad etiladi (NotEnoughReplicas)',
            'Xabarlar jimgina yo‘qoladi',
            'Consumer’lar o‘qishni to‘xtatadi',
          ],
          answer: 1,
          explain:
            'ISR 1 ga tushadi, bu min.insync=2 dan kam. Kafka yozuvni rad etadi: ma’lumot yo‘qolmaydi, lekin mavjudlik pasayadi. “min.insync.replicas” ssenariysida buni ko‘rish mumkin.',
        },
      },
      {
        title: 'acks=1 va acks=all',
        body:
          'Ikki producer bir xil tezlikda yozadi, faqat **acks** sozlamasi farq qiladi. 10-soniyada leader yiqiladi.\n\n' +
          '“Yo‘qolgan” hisoblagichini solishtiring.',
        state: { sc: 'acks-durability' },
        question: {
          kind: 'quiz',
          question: 'Qaysi producer tasdiqlangan (“OK” olgan) xabarlarni yo‘qotishi mumkin?',
          options: ['acks=all', 'acks=1', 'Ikkalasi ham', 'Hech biri'],
          answer: 1,
          explain:
            'acks=1 faqat leader’ni kutadi. Follower’lar yetib olmasdan leader yiqilsa, yangi leader’da bu xabarlar yo‘q. acks=all esa xato qaytaradi va producer qayta yuboradi.',
        },
      },
    ],
  },

  {
    id: 'rabbitmq-routing',
    vizId: 'rabbitmq',
    title: 'RabbitMQ: exchange turlari va dead-letter',
    summary: 'Direct, fanout va topic yo‘naltirish, ack va DLQ.',
    level: 'boshlang‘ich',
    minutes: 8,
    steps: [
      {
        title: 'Direct exchange',
        body:
          'Producer xabarni navbatga emas, **exchange**’ga yuboradi. Direct exchange routing key’ni binding bilan **aynan** solishtiradi.',
        state: { sc: 'direct' },
        question: {
          kind: 'quiz',
          question: '“order.refund” kalitli xabar uchun hech qanday binding yo‘q. Unga nima bo‘ladi?',
          options: ['Hamma navbatga tushadi', 'Birinchi navbatga tushadi', 'Unroutable: tashlab yuboriladi', 'Producer’ga qaytadi va qayta yuboriladi'],
          answer: 2,
          explain: 'Mos binding bo‘lmasa, xabar hech qayerga bormaydi (mandatory flag’siz). Pastdagi “unroutable” hisoblagichiga qarang.',
        },
      },
      {
        title: 'Fanout: hammaga',
        body: 'Fanout exchange routing key’ga qaramaydi: har xabar **barcha** bog‘langan navbatlarga nusxa bo‘lib tushadi.',
        state: { sc: 'fanout' },
      },
      {
        title: 'Topic: naqshlar',
        body: '`*` — aynan bitta so‘z, `#` — nol yoki ko‘p so‘z. Kalit nuqtalar bilan ajratiladi.',
        state: { sc: 'topic' },
        question: {
          kind: 'quiz',
          question: '“db.slow.query” kalitli xabar qaysi binding’ga mos keladi?',
          options: ['*.error', 'db.#', 'Ikkalasiga', 'Hech qaysiga'],
          answer: 1,
          explain: '“*.error” faqat ikki so‘zli, oxiri “error” bo‘lgan kalitlarga mos. “db.#” esa “db.” bilan boshlangan har qanday kalitga mos.',
        },
      },
      {
        title: 'Poison xabar',
        body:
          'Har doim xato beradigan xabar `nack(requeue=true)` bilan navbat boshiga qaytadi va yana shu consumer’ga keladi.',
        state: { sc: 'poison-requeue' },
        question: {
          kind: 'what-if',
          question: 'Nima bo‘ladi agar requeue o‘chirilib, navbatga DLQ ulansa?',
          options: [
            'Xabar abadiy aylanishda davom etadi',
            'Xabar reject qilinib DLQ’ga ketadi, navbat yana harakatlanadi',
            'Consumer yiqiladi',
            'Butun navbat tozalanadi',
          ],
          answer: 1,
          explain: 'Reject qilingan xabar dead-letter exchange orqali DLQ’ga tushadi. Uni keyin alohida tekshirish mumkin, boshqa xabarlar esa tiqilmaydi.',
        },
      },
      {
        title: 'TTL va max-length',
        body: 'Eskirgan (TTL) va navbatga sig‘magan (max-length) xabarlar ham DLQ’ga tushadi. Navbatdagi “→ DLQ” belgisini kuzating.',
        state: { sc: 'ttl-dlq' },
      },
    ],
  },

  {
    id: 'redis-cache',
    vizId: 'redis',
    title: 'Redis: kesh, eviction va stampede',
    summary: 'Cache-aside, hit ratio, eviction siyosatlari va kesh bo‘shaganda DB’ga bosim.',
    level: 'o‘rta',
    minutes: 8,
    steps: [
      {
        title: 'Cache-aside',
        body:
          'Ilova avval Redis’dan so‘raydi. **Miss** bo‘lsa — DB’dan o‘qiydi va natijani TTL bilan keshga yozadi.\n\n' +
          'O‘ynating: hit ratio qanday o‘sishini kuzating.',
        state: { sc: 'cache-aside' },
        question: {
          kind: 'quiz',
          question: 'Keshga 200 kalitdan atigi 80 tasi sig‘adi. Nega hit ratio ~40% emas, ~75% atrofida?',
          options: [
            'Redis ma’lumotni siqadi',
            'So‘rovlar Zipf taqsimotida: oz sonli issiq kalitlar ko‘p so‘raladi',
            'DB ham keshlaydi',
            'TTL hit ratio’ni oshiradi',
          ],
          answer: 1,
          explain: 'Trafik notekis: eng ommabop kalitlar keshda qoladi va so‘rovlarning katta qismini ular oladi.',
        },
      },
      {
        title: 'Eviction siyosatlari',
        body:
          'Kesh atigi 30 kalit. To‘lganda Redis bir nechta tasodifiy kalitni olib, siyosat bo‘yicha bittasini o‘chiradi. ' +
          'Ssenariy random → LRU → LFU ga o‘tadi.',
        state: { sc: 'eviction-policies' },
        question: {
          kind: 'what-if',
          question: 'Nima bo‘ladi agar siyosat noeviction bo‘lsa va xotira to‘lsa?',
          options: ['Eng eski kalit o‘chadi', 'Yangi yozuvlar OOM xatosi bilan rad etiladi', 'Redis qayta ishga tushadi', 'TTL’lar qisqaradi'],
          answer: 1,
          explain: 'noeviction hech narsani o‘chirmaydi: yozish buyruqlari xato qaytaradi. “noeviction” ssenariysida buni ko‘rasiz.',
        },
      },
      {
        title: 'Cache stampede',
        body: 'FLUSHALL’dan keyin kesh birdan bo‘shaydi: har so‘rov miss bo‘lib, DB’ga yuguradi. DB kechikishi grafigiga qarang.',
        state: { sc: 'stampede' },
        question: {
          kind: 'quiz',
          question: 'Stampede’ni kamaytirishning yaxshi usuli qaysi?',
          options: [
            'TTL’ni hamma kalitga bir xil qilish',
            'Keshni tez-tez FLUSHALL qilish',
            'Bitta kalitni faqat bitta so‘rov qayta yuklashi (lock) va TTL’ga jitter qo‘shish',
            'DB’ni o‘chirib qo‘yish',
          ],
          answer: 2,
          explain: 'Lock (single-flight) bir xil kalit uchun DB’ga bitta so‘rov yuboradi, jitter esa kalitlarning bir vaqtda eskirishining oldini oladi.',
        },
      },
      {
        title: 'Bir vaqtda tugaydigan TTL',
        body: 'Hamma kalitga bir xil TTL berilsa, ular bir paytda eskiradi va DB’ga davriy “to‘lqinlar” keladi.',
        state: { sc: 'synchronized-ttl' },
      },
    ],
  },

  {
    id: 'event-loop-order',
    vizId: 'event-loop',
    title: 'Event loop: sync, microtask va macrotask',
    summary: 'console.log’lar qaysi tartibda chiqadi va nega.',
    level: 'boshlang‘ich',
    minutes: 7,
    steps: [
      {
        title: 'Asosiy tartib',
        body:
          'Avval sinxron kod to‘liq bajariladi. Keyin **barcha** microtask’lar (Promise.then), shundan so‘ng bitta macrotask (setTimeout).',
        state: { sample: 'basics' },
        question: {
          kind: 'what-if',
          question: 'Kodni bajarmasdan bashorat qiling: konsolda qaysi tartibda chiqadi?',
          options: ['A, B, C, D', 'A, D, B, C', 'A, D, C, B', 'A, C, D, B'],
          answer: 2,
          explain: 'A va D sinxron. Keyin microtask navbati (C), eng oxirida taymer (B), garchi u 0ms bo‘lsa ham.',
        },
      },
      {
        title: 'Microtask’lar taymerdan oldin',
        body: 'Microtask ichida yangi microtask qo‘shilsa, u ham **shu** navbat bo‘shaguncha bajariladi. Taymer kutib turadi.',
        state: { sample: 'microtask-priority' },
        question: {
          kind: 'quiz',
          question: '“timeout (0ms)” qachon chiqadi?',
          options: ['Birinchi bo‘lib', '“then 1” dan keyin', 'Eng oxirida', 'Hech qachon'],
          answer: 2,
          explain: 'Macrotask faqat microtask navbati butunlay bo‘shagach olinadi. Hatto zanjirdagi “then 3” ham undan oldin.',
        },
      },
      {
        title: 'async / await',
        body: '`await` funksiyani to‘xtatadi va qolgan qismini microtask sifatida keyinga qoldiradi. Call stack bo‘shaydi.',
        state: { sample: 'async-await' },
      },
      {
        title: 'Bloklovchi kod',
        body: 'Sinxron og‘ir ish (500ms) stack’ni band qiladi. Shu vaqt ichida taymerlar ham, UI ham ishlamaydi.',
        state: { sample: 'blocking' },
        question: {
          kind: 'what-if',
          question: 'setTimeout(…, 0) callback’i qachon bajariladi?',
          options: ['Darhol, 0ms keyin', 'Taxminan 500ms dan keyin, og‘ir ish tugagach', '300ms taymerdan keyin', 'Hech qachon'],
          answer: 1,
          explain: 'Taymer muddati o‘tgan bo‘lsa ham, callback stack bo‘shamaguncha bajarila olmaydi. Kechikish ≥ 0ms, aniq 0 emas.',
        },
      },
    ],
  },

  {
    id: 'js-memory',
    vizId: 'js-stepper',
    title: 'JavaScript: call stack, havolalar va closure',
    summary: 'Rekursiya stack’da qanday ko‘rinadi, massiv havolalari va closure qanday ishlaydi.',
    level: 'boshlang‘ich',
    minutes: 8,
    steps: [
      {
        title: 'Rekursiya va call stack',
        body: 'Har `factorial(n)` chaqiruvi stack’ga yangi **frame** qo‘shadi. ▶ yoki “Keyingi chaqiruv” bilan kuzating.',
        state: { sample: 'factorial' },
        question: {
          kind: 'quiz',
          question: 'factorial(4) eng chuqur nuqtada stack’da nechta factorial frame bo‘ladi?',
          options: ['1', '3', '4', '5'],
          answer: 2,
          explain: 'factorial(4) → (3) → (2) → (1). n ≤ 1 da rekursiya to‘xtaydi: jami 4 ta frame.',
        },
      },
      {
        title: 'Havolalar',
        body: 'Massiv **heap**’da yashaydi. `const b = a` nusxa emas, o‘sha massivga ikkinchi strelka.',
        state: { sample: 'references' },
        question: {
          kind: 'what-if',
          question: '`b.push(4)` dan keyin `a` nimaga teng?',
          options: ['[1, 2, 3]', '[1, 2, 3, 4]', '[4]', 'Xato beradi, chunki a — const'],
          answer: 1,
          explain: 'a va b bitta massivni ko‘rsatadi. const faqat o‘zgaruvchini qayta tayinlashni taqiqlaydi, massiv ichini emas.',
        },
      },
      {
        title: 'Closure',
        body: '`increment` tashqi `count`’ni eslab qoladi: makeCounter tugagan bo‘lsa ham, uning muhiti (environment) heap’da yashayveradi.',
        state: { sample: 'closure' },
        question: {
          kind: 'quiz',
          question: 'Oxirgi console.log nima chiqaradi?',
          options: ['0', '1', '3', 'undefined'],
          answer: 2,
          explain: 'counter() uch marta chaqirildi, har safar bir xil count oshdi: 1, 2, 3.',
        },
      },
    ],
  },

  {
    id: 'code-graph-flow',
    vizId: 'code-graph',
    title: 'Koddan diagramma: shartlar, sikllar va rekursiya',
    summary: 'Flowchart va call graph orqali kod tuzilishini o‘qish.',
    level: 'boshlang‘ich',
    minutes: 5,
    steps: [
      {
        title: 'If/else va sikl',
        body:
          'Romb — shart, undan “ha” va “yo‘q” chiqadi. Sikl oxiridan boshiga qaytuvchi **orqa strelka** bo‘ladi.\n\n' +
          'Kod qatorini bossangiz, unga mos tugun yonadi.',
        state: { sample: 'fizzbuzz', tab: 'flow' },
      },
      {
        title: 'Call graph',
        body: 'Call graph funksiyalar bir-birini qanday chaqirishini ko‘rsatadi. O‘zini chaqiruvchi funksiyada o‘ziga qaytuvchi strelka bo‘ladi.',
        state: { sample: 'recursion', tab: 'calls' },
        question: {
          kind: 'quiz',
          question: 'Call graph’da fib tuguni o‘ziga strelka bilan qaytadi. Bu nimani bildiradi?',
          options: ['Cheksiz sikl', 'Rekursiya', 'Xato', 'Funksiya hech qachon chaqirilmaydi'],
          answer: 1,
          explain: 'Funksiya o‘z tanasida o‘zini chaqiradi — bu rekursiya. To‘xtash sharti (n < 2) bo‘lmasa, cheksiz bo‘lardi.',
        },
      },
    ],
  },
  {
    id: 'load-balancer-basics',
    vizId: 'load-balancer',
    title: 'Nginx: load balancing va health check',
    summary: 'Algoritmlar, sekin va osilib qolgan serverlar, slow start va limit_req.',
    level: 'o‘rta',
    minutes: 10,
    steps: [
      {
        title: 'Round-robin va sekin server',
        body:
          'Nginx so‘rovlarni `upstream` dagi serverlarga taqsimlaydi. **Round-robin** navbat bilan beradi va serverlar tezligini hisobga olmaydi.\n\n' +
          'O‘ynating: 3-soniyada web-3 sekinlashadi. Taqsimot va p99 grafigini kuzating.',
        state: { sc: 'rr-vs-least-conn' },
        question: {
          kind: 'what-if',
          question: 'web-3 besh baravar sekin. Round-robin unga qancha trafik yuboradi?',
          options: ['Umuman yubormaydi', 'Kamroq (~10%)', 'Hamon teng ulush (25%)', 'Ko‘proq, chunki navbati bor'],
          answer: 2,
          explain: 'Round-robin faqat navbatni biladi: har serverga teng ulush. Sekin serverda navbat o‘sadi va p99 ko‘tariladi. 20-soniyada least_conn yoqilganda uning ulushi keskin kamayadi.',
        },
      },
      {
        title: 'Osilib qolgan server',
        body:
          'Server ulanishni qabul qiladi, lekin javob bermaydi — eng yomon holat: har so‘rov timeout’gacha kutadi.\n\n' +
          '**Passive** tekshiruv (`max_fails`, `fail_timeout`) serverni faqat xatolardan keyin chiqaradi va vaqti-vaqti bilan yana sinaydi. **Active** tekshiruv o‘zi so‘rov yuborib tekshiradi.',
        state: { sc: 'hung-backend' },
        question: {
          kind: 'quiz',
          question: 'Passive health check yoqilgan bo‘lsa ham nega 504’lar vaqti-vaqti bilan qaytadi?',
          options: [
            'Nginx serverni butunlay unutadi',
            'fail_timeout tugagach Nginx serverni yana sinaydi va yangi so‘rovlar timeout bo‘ladi',
            'Klientlar qayta urinadi',
            'limit_req ularni kechiktiradi',
          ],
          answer: 1,
          explain: 'Passive tekshiruvda “sinov” haqiqiy foydalanuvchi so‘rovlari bilan bo‘ladi. Active health check buni oldini oladi: sog‘ emas server trafik olmaydi.',
        },
      },
      {
        title: 'Yiqilish va slow start',
        body:
          'Yiqilgan server “connection refused” qaytaradi — Nginx so‘rovni darhol keyingi serverga yuboradi (`proxy_next_upstream`), shuning uchun klient xatoni sezmaydi.\n\n' +
          'Server qaytganda **slow start** uning og‘irligini asta-sekin oshiradi.',
        state: { sc: 'crash-and-slow-start' },
        question: {
          kind: 'what-if',
          question: 'Nima bo‘ladi agar slow start bo‘lmasa va algoritm least_conn bo‘lsa?',
          options: [
            'Qaytgan server bir muddat trafik olmaydi',
            'Qaytgan server ulanishlari 0 bo‘lgani uchun birdan juda ko‘p so‘rov oladi',
            'Trafik teng bo‘linadi',
            'Nginx xato beradi',
          ],
          answer: 1,
          explain: 'least_conn eng kam ulanishli serverni tanlaydi — yangi qaytgan serverda ulanish yo‘q. Keshi “sovuq” serverga birdan katta yuk tushadi.',
        },
      },
      {
        title: 'limit_req',
        body:
          '`limit_req` — leaky bucket: so‘rovlar doimiy tezlikda o‘tadi, ortiqchasi `burst` gacha navbatda kutadi, undan ko‘pi **503** oladi. `nodelay` bilan burst ichidagilar kutmaydi.',
        state: { sc: 'limit-req-burst' },
        question: {
          kind: 'quiz',
          question: '`nodelay` nimani o‘zgartiradi?',
          options: ['Limitni o‘chiradi', 'burst ichidagi so‘rovlar kechiktirilmasdan o‘tadi', 'burst’ni nolga tenglaydi', '503 o‘rniga 429 qaytaradi'],
          answer: 1,
          explain: 'Limit va burst hajmi o‘zgarmaydi, faqat burst ichidagi so‘rovlar navbatda kutmaydi — kechikish o‘smaydi, backend’ga yuk esa birdan tushadi.',
        },
      },
    ],
  },
  {
    id: 'resilience-patterns',
    vizId: 'resilience',
    title: 'Ishonchlilik: retry, timeout va circuit breaker',
    summary: 'Retry yukni qanday oshiradi, kaskadli yiqilish, jitter, circuit breaker va fallback.',
    level: 'o‘rta',
    minutes: 12,
    steps: [
      {
        title: 'Retry: foyda va narx',
        body:
          'Xizmatlar zanjiri: foydalanuvchi → A → B → C. B C ni **sinxron** chaqiradi: javob kelguncha worker band.\n\n' +
          'O‘ynating: 5-soniyada C ning yarim javobi xato bo‘ladi, 15-soniyada B→C ga 3 ta retry yoqiladi. “C ga yuk” grafigini kuzating.',
        state: { sc: 'retry-amplifies' },
        question: {
          kind: 'quiz',
          question: 'C butunlay ishlamasa va B 3 ta retry qilsa, C ga yuk necha baravar oshadi?',
          options: ['O‘zgarmaydi', '2 baravar', '4 baravar (1 + 3)', '8 baravar'],
          answer: 2,
          explain: 'Har foydalanuvchi so‘rovi uchun 1 ta asosiy va 3 ta qo‘shimcha urinish. Retry ikki qavatda bo‘lsa, ko‘paytmalar ko‘payadi: 4 × 4 = 16.',
        },
      },
      {
        title: 'Retry storm',
        body:
          'Retry A→B va B→C ikkalasida. C faqat sekinlashadi — lekin worker’lar kutib qotib qoladi va xato yuqoriga ko‘tariladi: **kaskadli yiqilish**.',
        state: { sc: 'retry-storm' },
        question: {
          kind: 'what-if',
          question: 'C to‘liq quvvatda ishlayapti, lekin foydalanuvchilar deyarli javob olmayapti. Nega?',
          options: [
            'C xato qaytaryapti',
            'C bajarayotgan ishlarning ko‘pi allaqachon timeout bilan voz kechilgan so‘rovlar uchun',
            'A o‘chib qolgan',
            'Tarmoq uzilgan',
          ],
          answer: 1,
          explain: 'Timeout’dan keyin chaqiruvchi ketadi, lekin C ishni davom ettiradi. Navbat eski so‘rovlar bilan to‘la: C “behuda ish” bilan band.',
        },
      },
      {
        title: 'Thundering herd va jitter',
        body:
          'Bir vaqtda xato olgan so‘rovlar bir xil backoff bilan bir vaqtda qaytadi. **Jitter** kutish vaqtini tasodifiy qiladi va to‘dani tarqatadi.\n\n' +
          '“C ga cho‘qqi yuk” grafigida ikki yiqilishdan keyingi cho‘qqilarni solishtiring.',
        state: { sc: 'thundering-herd' },
        question: {
          kind: 'quiz',
          question: '“Full jitter” nima?',
          options: [
            'Kutish vaqtiga doimiy 100 ms qo‘shish',
            'Kutish vaqti [0, delay] oralig‘ida tasodifiy tanlanadi',
            'Retry sonini tasodifiy tanlash',
            'Timeout’ni tasodifiy qilish',
          ],
          answer: 1,
          explain: 'Eksponensial delay hisoblanadi, keyin undan [0, delay] oralig‘ida tasodifiy qiymat olinadi. Klientlar turli paytda qaytadi.',
        },
      },
      {
        title: 'Circuit breaker va fallback',
        body:
          'Xatolar chegaradan oshsa breaker **ochiladi**: chaqiruvlar darhol rad etiladi, C nafas oladi, B ning worker’lari bo‘sh qoladi. Vaqt o‘tib **half-open**da bir nechta sinov yuboriladi.\n\n' +
          '**Fallback** bilan foydalanuvchi xato o‘rniga zaxira javob oladi.',
        state: { sc: 'breaker-protects' },
        question: {
          kind: 'what-if',
          question: 'Breaker half-open holatida va sinov chaqiruvi xato bilan tugadi. Nima bo‘ladi?',
          options: ['Breaker yopiladi', 'Breaker yana Open bo‘ladi va kutish qaytadan boshlanadi', 'Barcha so‘rovlar C ga yuboriladi', 'Retry soni oshadi'],
          answer: 1,
          explain: 'Half-open — ehtiyotkor sinov. Bitta xato ham C hali tayyor emasligini bildiradi: breaker yana Open’ga qaytadi.',
        },
      },
    ],
  },
  {
    id: 'rate-limiting',
    vizId: 'rate-limiter',
    title: 'Rate limiting: beshta algoritm',
    summary: 'Fixed va sliding window, token va leaky bucket, har klientga limit va taqsimlangan hisoblagich.',
    level: 'o‘rta',
    minutes: 10,
    steps: [
      {
        title: 'Oyna chegarasi',
        body:
          'Limit: 10 so‘rov / 1 s. Bir xil so‘rovlar oqimi uchta algoritmga bir vaqtda beriladi.\n\n' +
          'O‘ynating: 2.8 va 3.0 soniyada 10 tadan so‘rov keladi. Har yo‘lakdagi **“Eng ko‘p (1 s oynada)”** ko‘rsatkichini solishtiring.',
        state: { sc: 'window-boundary' },
        question: {
          kind: 'quiz',
          question: 'Fixed window (10 / 1 s) qisqa vaqt ichida eng ko‘pi bilan nechta so‘rov o‘tkazishi mumkin?',
          options: ['10', '15', '20 (oyna oxiri + yangi oyna boshi)', 'Cheksiz'],
          answer: 2,
          explain: 'Oyna tugashidan oldin 10 ta va yangi oyna boshida yana 10 ta: bir necha millisekund ichida 20 ta. Sliding log buni aniq 10 bilan cheklaydi.',
        },
      },
      {
        title: 'Token bucket va leaky bucket',
        body:
          '**Token bucket** tokenlarni yig‘ib qo‘yadi va jim turgandan keyin portlashni darhol o‘tkazadi. **Leaky bucket** so‘rovlarni navbatga oladi va bir xil tezlikda chiqaradi.\n\n' +
          'Vaqt chizig‘ida 3-soniyadagi portlashga qarang.',
        state: { sc: 'token-burst' },
        question: {
          kind: 'what-if',
          question: 'Pastdagi xizmat bir vaqtda faqat bitta so‘rovni ko‘tara oladi. Qaysi algoritm uni portlashdan himoya qiladi?',
          options: ['Token bucket', 'Leaky bucket', 'Fixed window', 'Hech biri'],
          answer: 1,
          explain: 'Leaky bucket chiqishni tekislaydi: har 100 ms da bittadan. Token bucket esa to‘plangan tokenlar sonicha so‘rovni birdan o‘tkazadi.',
        },
      },
      {
        title: 'Har klientga limit',
        body:
          '0-klient trafikning 70% ini yuboradi. Umumiy limitda u boshqalarning kvotasini ham yeydi. Har yo‘lak ostidagi klientlar jadvalini solishtiring.',
        state: { sc: 'per-client' },
        question: {
          kind: 'quiz',
          question: 'Umumiy limitda kichik klientlarning ham so‘rovlari rad etilmoqda. Nega?',
          options: [
            'Ular limitdan oshgan',
            'Kvota birinchi kelganga beriladi, shovqinli klient uni tugatib qo‘yadi',
            'Algoritm xato ishlayapti',
            'Kichik klientlar sekin',
          ],
          answer: 1,
          explain: 'Bitta umumiy hisoblagichda kim ko‘p so‘rasa, o‘sha ko‘p oladi. Har klientga kalit (API key, user ID, IP) adolatni tiklaydi.',
        },
      },
      {
        title: 'Taqsimlangan limit',
        body:
          '3 ta API instance. Har biri limitni **o‘zi** hisoblasa, jami limit 3 baravar oshib ketishi mumkin. Umumiy hisoblagich (Redis) aniq, lekin har so‘rovga tarmoq chaqiruvi qo‘shadi.',
        state: { sc: 'distributed' },
        question: {
          kind: 'what-if',
          question: 'Lokal hisoblagichli 5 ta instance bo‘lsa va har birida limit 10 r/s bo‘lsa, eng yomon holatda jami nechta o‘tadi?',
          options: ['10 r/s', '20 r/s', '50 r/s', '2 r/s'],
          answer: 2,
          explain: 'Har instance o‘z 10 r/s ini beradi: 5 × 10 = 50. Bo‘lingan limit (10 / 5 = 2 har biriga) jamini to‘g‘ri saqlaydi, lekin trafik notekis bo‘lsa adolatsiz.',
        },
      },
    ],
  },
  {
    id: 'postgres-isolation',
    vizId: 'postgres-tx',
    title: 'PostgreSQL: MVCC va izolyatsiya darajalari',
    summary: 'Snapshot, non-repeatable read, lost update, write skew va deadlock — qadamma-qadam.',
    level: 'o‘rta',
    minutes: 12,
    steps: [
      {
        title: 'MVCC: qatorning versiyalari',
        body:
          'PostgreSQL qatorni joyida o‘zgartirmaydi: har UPDATE **yangi versiya** yaratadi. `xmin` — versiyani yaratgan, `xmax` — o‘chirgan tranzaksiya.\n\n' +
          '→ tugmasi bilan qadamma-qadam yuring va “Jadval versiyalari”ni kuzating. Read Committed har buyruqda yangi snapshot oladi.',
        state: { sc: 'non-repeatable-read' },
        question: {
          kind: 'quiz',
          question: 'T2 qatorni yangiladi, lekin commit qilmadi. T1 (Read Committed) nima ko‘radi?',
          options: ['Yangi qiymatni (dirty read)', 'Eski qiymatni', 'Xato oladi', 'T2 commit qilguncha kutadi'],
          answer: 1,
          explain: 'Commit qilinmagan versiya boshqa tranzaksiyalarga ko‘rinmaydi va o‘qish qulf kutmaydi. PostgreSQL’da dirty read umuman yo‘q.',
        },
      },
      {
        title: 'Lost update',
        body:
          'Ilova qiymatni o‘qiydi, hisoblaydi va yozadi. Ikki tranzaksiya bir vaqtda shunday qilsa, birining o‘zgarishi yo‘qolishi mumkin.\n\n' +
          'Oxirgi qadamdagi balansni ko‘ring, keyin darajani **Repeatable Read** ga o‘tkazib solishtiring.',
        state: { sc: 'lost-update' },
        question: {
          kind: 'what-if',
          question: 'Nima bo‘ladi agar daraja Repeatable Read bo‘lsa?',
          options: ['Natija baribir 1050', 'T2 kutadi va 1150 yozadi', 'T2 “could not serialize access” xatosini oladi', 'T1 bekor qilinadi'],
          answer: 2,
          explain: 'Repeatable Read’da tranzaksiya o‘z snapshot’idan keyin boshqa tranzaksiya yangilagan qatorni yangilay olmaydi: xato oladi va ilova butun tranzaksiyani qayta urinadi.',
        },
      },
      {
        title: 'Write skew va Serializable',
        body:
          'Ikki shifokor har biri “navbatchilar 2 ta” deb ko‘rib, o‘z qatorini o‘zgartiradi. Qatorlar har xil — qulf to‘qnashuvi yo‘q.\n\n' +
          'Repeatable Read’da qoida buziladi. **Serializable** ni tanlab, ikkinchi COMMIT nima bo‘lishini ko‘ring.',
        state: { sc: 'write-skew' },
        question: {
          kind: 'quiz',
          question: 'Serializable write skew’ni qanday ushlaydi?',
          options: ['Hamma qatorlarni qulflaydi', 'O‘qish-yozish bog‘liqliklarini kuzatib, halqa hosil bo‘lsa bittasini bekor qiladi', 'Tranzaksiyalarni navbat bilan bajaradi', 'Ushlamaydi'],
          answer: 1,
          explain: 'SSI (Serializable Snapshot Isolation) qulfsiz ishlaydi: “T1 o‘qidi, T2 yozdi” bog‘liqliklarini yig‘adi va xavfli tuzilma paydo bo‘lsa, commit’da xato beradi.',
        },
      },
      {
        title: 'Deadlock',
        body: 'Ikki tranzaksiya qulflarni teskari tartibda oladi. Kutish grafida halqa paydo bo‘ladi va PostgreSQL bittasini bekor qiladi.',
        state: { sc: 'deadlock' },
        question: {
          kind: 'quiz',
          question: 'Deadlock’ning eng oddiy oldini olish usuli?',
          options: ['Timeout’ni oshirish', 'Qulflarni doim bir xil tartibda olish', 'Serializable ishlatish', 'Indeks qo‘shish'],
          answer: 1,
          explain: 'Hamma tranzaksiyalar qatorlarni bir xil tartibda (masalan, id o‘sishi bo‘yicha) qulflasa, halqa hosil bo‘lmaydi.',
        },
      },
    ],
  },
  {
    id: 'btree-index',
    vizId: 'btree',
    title: 'B-tree indeks: qanday ishlaydi va qachon yordam bermaydi',
    summary: 'Tugun bo‘linishi, qidiruv yo‘li, diapazon va seq scan bilan taqqoslash.',
    level: 'boshlang‘ich',
    minutes: 10,
    steps: [
      {
        title: 'Bo‘linish va o‘sish',
        body: 'Har tugun — bitta sahifa. To‘lgan tugun ikkiga bo‘linadi va bitta kalit yuqoriga ko‘tariladi. Ildiz bo‘linganda daraxt **yuqoridan** bir qavat o‘sadi.',
        state: { sc: 'sequential' },
        question: {
          kind: 'quiz',
          question: 'Nega B-tree’da barcha barglar doim bir xil chuqurlikda?',
          options: ['Har insert’dan keyin daraxt qayta quriladi', 'Daraxt faqat ildiz bo‘linganda — hamma yo‘l uchun birdan — o‘sadi', 'Barglar soni doim teng', 'Bu faqat ketma-ket kalitlarda shunday'],
          answer: 1,
          explain: 'Yangi qavat faqat ildiz ustiga qo‘shiladi, shuning uchun ildizdan har bir bargacha masofa bir xil oshadi. Bu qidiruvni doim O(log n) qiladi.',
        },
      },
      {
        title: 'Nuqtaviy qidiruv',
        body: 'Qidiruv ildizdan bargacha bitta yo‘l: har sathda bitta sahifa. Oxirgi qadamlarni → bilan yuring va “Oxirgi amal” ko‘rsatkichini kuzating.',
        state: { sc: 'point-lookup', t: 30 },
        question: {
          kind: 'what-if',
          question: 'Kalitlar soni 1000 baravar oshsa (sahifaga ~300 kalit sig‘adi), nuqtaviy qidiruvda o‘qiladigan sahifalar qancha oshadi?',
          options: ['1000 baravar', '~30 baravar', '1–2 ta sahifaga', 'O‘zgarmaydi'],
          answer: 2,
          explain: 'Balandlik log₃₀₀(n) bo‘yicha o‘sadi: 1000 baravar ko‘p kalit — taxminan +1 qavat. Shuning uchun indeks qidiruvi katta jadvalda ham tez.',
        },
      },
      {
        title: 'Diapazon',
        body: 'Diapazon uchun daraxtdan bir marta tushiladi, keyin barglar **zanjiri** bo‘ylab yuriladi.',
        state: { sc: 'range-scan' },
      },
      {
        title: 'Qachon indeks yutqazadi',
        body: 'Planner panelida selektivlikni oshiring. Index scan har topilgan qator uchun jadvalning tasodifiy sahifasini o‘qiydi; seq scan esa hammasini ketma-ket o‘qiydi.',
        state: { sc: 'low-selectivity' },
        question: {
          kind: 'quiz',
          question: '(city, age) indeksi bor. Qaysi so‘rov undan samarali foydalana olmaydi?',
          options: ["WHERE city = 'Toshkent'", "WHERE city = 'Toshkent' AND age = 30", 'WHERE age = 30', "WHERE city = 'Toshkent' AND age > 30"],
          answer: 2,
          explain: 'Composite indeks avval birinchi ustun bo‘yicha tartiblangan. Faqat ikkinchi ustun bo‘yicha shart yozuvlarni ketma-ket diapazonda topa olmaydi — pastdagi panelda ko‘ring.',
        },
      },
    ],
  },
  {
    id: 'replication-failover',
    vizId: 'replication',
    title: 'Replikatsiya: lag, sync/async va failover',
    summary: 'Eskirgan o‘qish, sinxron commit narxi, async’da yo‘qolgan yozuvlar va split-brain.',
    level: 'o‘rta',
    minutes: 12,
    steps: [
      {
        title: 'Eskirgan o‘qish',
        body: 'Async replikatsiyada follower lider ortidan biroz kechikib keladi. Klient yozib, darhol followerdan o‘qisa — o‘z yozuvini ko‘rmasligi mumkin. “Klient ma’lumotlari” jadvalidagi sariq kataklarga qarang.',
        state: { sc: 'async-stale-read', play: true },
        question: {
          kind: 'quiz',
          question: 'Read-your-writes kafolatini qaysi usul beradi?',
          options: ['Followerlar sonini oshirish', 'Yozuv LSN’ini eslab, faqat uni qo‘llagan replikadan (yoki liderdan) o‘qish', 'O‘qishni tasodifiy replikaga yuborish', 'Yozish tezligini kamaytirish'],
          answer: 1,
          explain: 'Klient o‘z yozuvining LSN’ini biladi. Router faqat replay LSN’i shundan katta yoki teng replikani tanlaydi — bo‘lmasa liderga yuboradi.',
        },
      },
      {
        title: 'Sinxron commit narxi',
        body: 'Sync rejimda commit standby WAL’ni diskka yozib javob qaytarguncha kutadi. Uzoq regiondagi standby har commit’ga to‘liq aylanish vaqtini qo‘shadi.',
        state: { sc: 'sync-latency' },
        question: {
          kind: 'what-if',
          question: 'Standby 120 ms uzoqlikda. Sync rejimda commit kechikishi taxminan qancha bo‘ladi?',
          options: ['~2 ms', '~120 ms', '~240 ms va undan ko‘p', 'O‘zgarmaydi'],
          answer: 2,
          explain: 'WAL standby’ga yetib borishi (120 ms) va tasdiq qaytishi (120 ms) — kamida bitta to‘liq aylanish. Kvorum ANY 1 bilan eng yaqin follower javob beradi.',
        },
      },
      {
        title: 'Sync standby o‘lsa',
        body: 'Yagona sync standby ishdan chiqsa, lider ishlayotgan bo‘lsa ham hech bir commit tasdiqlanmaydi.',
        state: { sc: 'sync-blocked' },
      },
      {
        title: 'Async failover va yo‘qolgan yozuvlar',
        body: 'Lider o‘ldi. Unda followerlarga yetib bormagan, lekin klientga “OK” deyilgan yozuvlar qoldi. Failover’dan keyin “Yo‘qolgan yozuvlar” ko‘rsatkichiga qarang.',
        state: { sc: 'leader-crash-async' },
        question: {
          kind: 'quiz',
          question: 'Failover’da hech bir tasdiqlangan yozuv yo‘qolmasligi (RPO = 0) uchun nima kerak?',
          options: ['Followerlarni ko‘paytirish', 'Sync yoki kvorum commit va eng yangi replikani ko‘tarish', 'Failover’ni tezlashtirish', 'Liderni kuchliroq serverga qo‘yish'],
          answer: 1,
          explain: 'Har tasdiqlangan yozuv kamida bitta boshqa tugunda diskda bo‘lsa va o‘sha tugun (eng ko‘p WAL olgan) ko‘tarilsa — yozuv saqlanadi.',
        },
      },
      {
        title: 'Split-brain va fencing',
        body: 'Tarmoqdan ajralgan eski lider o‘zini hali ham lider deb biladi va unga yeta oladigan klientlardan yozuv qabul qiladi.',
        state: { sc: 'split-brain' },
        question: {
          kind: 'what-if',
          question: 'Fencing o‘chirilgan, async rejim. Tarmoq tiklanganda eski liderning bo‘linish paytidagi yozuvlari nima bo‘ladi?',
          options: ['Yangi liderga qo‘shiladi', 'Rewind’da kesiladi — tasdiqlanganlari yo‘qoladi', 'Ikki lider birlashadi', 'Ular avtomatik qayta yuboriladi'],
          answer: 1,
          explain: 'Yangi lider yuqoriroq term’da. Eski lider follower bo‘lib qaytadi va liderda yo‘q yozuvlarini kesadi (pg_rewind). Shuning uchun failover har doim fencing bilan birga bo‘lishi kerak.',
        },
      },
    ],
  },
  {
    id: 'sharding-hashing',
    vizId: 'sharding',
    title: 'Sharding: hash % N, consistent hashing va hot shard',
    summary: 'Tugun qo‘shilganda nechta kalit ko‘chadi, virtual tugunlar, ketma-ket ID va issiq kalit.',
    level: 'o‘rta',
    minutes: 10,
    steps: [
      {
        title: 'hash % N',
        body: 'Kalit egasi = hash(key) % N. Tugun qo‘shilganda “A’zolik o‘zgarishlari” jadvalida nechta kalit ko‘chganiga qarang.',
        state: { sc: 'modulo-vs-consistent', play: true },
        question: {
          kind: 'what-if',
          question: '4 ta shard’dan 5 taga o‘tilsa, hash % N da kalitlarning taxminan qancha qismi ko‘chadi?',
          options: ['~20%', '~50%', '~80%', '100%'],
          answer: 2,
          explain: 'Kalit joyida qolishi uchun hash % 4 va hash % 5 bir xil bo‘lishi kerak — bu taxminan 1/5 ehtimol. Demak ~4/5 = 80% kalit ko‘chadi.',
        },
      },
      {
        title: 'Consistent hashing',
        body: 'Halqada har tugun bir nechta nuqtaga ega. Yangi tugun faqat o‘z nuqtalari oldidagi yoylarni oladi.',
        state: { sc: 'modulo-vs-consistent', t: 470 },
        question: {
          kind: 'quiz',
          question: 'Consistent hashing’da 5 tugundan 6 taga o‘tilsa, qaysi kalitlar ko‘chadi?',
          options: ['Hammasi', 'Taxminan 1/6 qismi va faqat yangi tugunga', 'Faqat eng katta shard’dagilar', 'Hech biri'],
          answer: 1,
          explain: 'Yangi tugun halqadagi yoylarning ~1/6 qismini oladi. Boshqa tugunlar orasida hech narsa ko‘chmaydi.',
        },
      },
      {
        title: 'Virtual tugunlar',
        body: 'Bitta nuqtali halqada yoylar notekis. Virtual tugunlar soni oshganda yuk tekislanadi.',
        state: { sc: 'virtual-nodes' },
      },
      {
        title: 'Hot shard va issiq kalit',
        body: 'Ketma-ket ID’lar diapazon sharding’da oxirgi shard’ni qizdiradi. Bitta mashhur kalit esa hash’da ham bitta shard’da qoladi.',
        state: { sc: 'range-hot-shard' },
        question: {
          kind: 'quiz',
          question: 'Bitta kalitga so‘rovlarning 45% tushmoqda. Qaysi chora yordam beradi?',
          options: ['Shard’lar sonini ikki baravar oshirish', 'Virtual tugunlarni ko‘paytirish', 'Kalitni keshlash yoki bir nechta kalitga bo‘lish (salting)', 'Range sharding’ga o‘tish'],
          answer: 2,
          explain: 'Sharding yukni kalitlar orasida taqsimlaydi. Bitta kalitning yuki bitta shard’da qoladi — uni kesh, replikalar yoki kalitni bo‘lish bilan tarqatish kerak.',
        },
      },
    ],
  },
  {
    id: 'raft-consensus',
    vizId: 'raft',
    title: 'Raft: saylov, replikatsiya va partition',
    summary: 'Lider qanday saylanadi, yozuv qachon commit bo‘ladi va partition’da nima bo‘ladi.',
    level: 'o‘rta',
    minutes: 12,
    steps: [
      {
        title: 'Saylov',
        body: 'Hamma follower. Timeout’i birinchi tugagan tugun nomzod bo‘ladi va RequestVote yuboradi. Xabarlarni kuzating.',
        state: { sc: 'election', play: true },
        question: {
          kind: 'quiz',
          question: 'Nega saylov timeout’i tasodifiy (masalan 1.5–3 s)?',
          options: ['Tarmoq yukini kamaytirish uchun', 'Bir vaqtda bir nechta nomzod chiqib, ovozlar bo‘linishini kamaytirish uchun', 'Liderni tasodifiy tanlash uchun', 'Heartbeat’ni tejash uchun'],
          answer: 1,
          explain: 'Timeout’lar har xil bo‘lsa, odatda bitta tugun boshqalardan oldin nomzod bo‘ladi va ovozlarni oladi. Bir xil bo‘lsa, split vote takrorlanaverardi.',
        },
      },
      {
        title: 'Split vote',
        body: '4 tugunda ikki nomzod bir vaqtda chiqdi. Har biri 2 ovoz oldi — ko‘pchilik (3) yo‘q.',
        state: { sc: 'split-vote' },
      },
      {
        title: 'Commit',
        body: 'Yozuv liderdan followerlarga tarqaladi. Ko‘pchilik tasdiqlagach lider commit index’ni suradi.',
        state: { sc: 'replication' },
        question: {
          kind: 'what-if',
          question: '5 tugunli klasterda 2 tugun yiqildi. Yozuvlar commit bo‘ladimi?',
          options: ['Yo‘q, hamma tugun kerak', 'Ha, 3 tasi — ko‘pchilik — ishlayapti', 'Faqat lider yiqilmagan bo‘lsa ham yo‘q', 'Faqat o‘qish mumkin'],
          answer: 1,
          explain: '5 tugunda ko‘pchilik — 3. Lider va 2 follower ishlasa yozuvlar commit bo‘ladi. 3 tasi yiqilsa — to‘xtaydi.',
        },
      },
      {
        title: 'Partition',
        body: 'Lider ozchilikda qoldi. U yozuvlarni qabul qiladi, lekin commit qila olmaydi; ko‘pchilik yangi lider saylaydi.',
        state: { sc: 'partition-minority' },
        question: {
          kind: 'quiz',
          question: 'Partition’da ikki tugun o‘zini lider deb biladi. Bu Raft xavfsizligini buzadimi?',
          options: ['Ha, ikkalasi ham commit qiladi', 'Yo‘q: ular har xil term’da va faqat ko‘pchilikdagisi commit qila oladi', 'Ha, loglar abadiy ajraladi', 'Yo‘q, chunki ozchilikdagi lider darhol o‘chadi'],
          answer: 1,
          explain: 'Bir term’da faqat bitta lider bo‘lishi mumkin. Eski lider eski term’da qoladi va ko‘pchilik tasdig‘ini ololmaydi, shuning uchun uning yozuvlari commit bo‘lmaydi.',
        },
      },
      {
        title: 'Log moslashuvi',
        body: 'Tarmoq tiklanganda eski lider tushadi, uning commit bo‘lmagan yozuvlari yangi lider logi bilan almashtiriladi.',
        state: { sc: 'partition-heal' },
      },
    ],
  },
  {
    id: 'http-handshakes',
    vizId: 'http',
    title: 'TCP, TLS va HTTP: sahifa nega sekin ochiladi',
    summary: 'Handshake’lar qancha RTT turadi, keep-alive va HTTP/2 nimani tejaydi, paket yo‘qolsa nima bo‘ladi.',
    level: 'o‘rta',
    minutes: 12,
    steps: [
      {
        title: 'Birinchi ulanish',
        body: 'Brauzer GET yuborishdan oldin TCP va TLS handshake qiladi. Paketlarni qadamlab kuzating va RTT’larni sanang.',
        state: { sc: 'first-connection', play: true },
        question: {
          kind: 'quiz',
          question: 'TLS 1.3 bilan HTTPS sahifaning HTML’i (yangi ulanishda) eng kamida necha RTT’da keladi?',
          options: ['1 RTT', '2 RTT', '3 RTT', '4 RTT'],
          answer: 2,
          explain: 'TCP 1 RTT + TLS 1.3 1 RTT + so‘rov va javob 1 RTT = 3 RTT. TLS 1.2 bilan 4 RTT bo‘lardi.',
        },
      },
      {
        title: 'Keep-alive',
        body: 'Bitta ulanishda bir nechta so‘rov. Ikkinchi so‘rovdan boshlab handshake yo‘q.',
        state: { sc: 'keep-alive' },
        question: {
          kind: 'what-if',
          question: 'Keep-alive o‘chirilsa (har javobdan keyin ulanish yopilsa), 5 ta so‘rov qancha vaqt oladi?',
          options: ['Deyarli o‘zgarmaydi', 'Har so‘rov yana TCP + TLS to‘laydi: taxminan 3 barobar sekin', 'Tezlashadi, chunki ulanishlar bo‘shaydi', 'Faqat birinchi so‘rov sekinlashadi'],
          answer: 1,
          explain: 'Har yangi ulanish 2 RTT handshake talab qiladi. Taqqoslash panelida “Keep-alive o‘chiq” variantini ko‘ring.',
        },
      },
      {
        title: 'HTTP/1.1 va HTTP/2',
        body: '30 ta kichik resurs. HTTP/1.1 6 ta ulanish ochadi va har birida bittadan so‘rov kutadi. Keyin HTTP/2 ni tanlang.',
        state: { sc: 'h1-vs-h2' },
        question: {
          kind: 'quiz',
          question: 'HTTP/2 bu sahifani nega tezroq yuklaydi?',
          options: ['Ma’lumotni siqadi', 'Bitta ulanishda barcha so‘rovlarni bir vaqtda yuboradi (multiplexing) va qo‘shimcha handshake’lar yo‘q', 'UDP ishlatadi', 'Server tezroq ishlaydi'],
          answer: 1,
          explain: 'HTTP/1.1 da bitta ulanishda bir vaqtda bitta so‘rov: 30 ta resurs 6 ulanishda ~5 to‘lqin. HTTP/2 hammasini bitta RTT ichida so‘raydi.',
        },
      },
      {
        title: 'Yuqori RTT',
        body: 'Mobil tarmoq: RTT 300 ms. Waterfall’da vaqt qayerga ketayotganini ko‘ring.',
        state: { sc: 'mobile' },
        question: {
          kind: 'what-if',
          question: 'Bu sahifani tezlashtirish uchun nima ko‘proq yordam beradi?',
          options: ['Tezlikni (Mbit/s) 2 barobar oshirish', 'RTT’ni 2 barobar kamaytirish (CDN, yaqinroq server)', 'Server ishlov berishini 10 ms ga qisqartirish', 'Resurslarni kattaroq qilish'],
          answer: 1,
          explain: 'Kichik resurslar uchun vaqtni round-trip’lar belgilaydi. Taqqoslash panelida “RTT 150 ms” va “Tezlik ×2” ni solishtiring.',
        },
      },
      {
        title: 'Paket yo‘qolishi',
        body: 'SYN yo‘qoldi — 1 soniya kutish. Keyin bitta ma’lumot paketi yo‘qoladi va HTTP/2 ning boshqa oqimlari ham uni kutadi.',
        state: { sc: 'packet-loss' },
      },
    ],
  },
  {
    id: 'dns-resolution',
    vizId: 'dns',
    title: 'DNS: nom qanday IP manzilga aylanadi',
    summary: 'Resolver zanjiri, keshlar, TTL, CNAME va DNS o‘zgarishi nega darhol ko‘rinmasligi.',
    level: 'boshlang‘ich',
    minutes: 10,
    steps: [
      {
        title: 'To‘liq zanjir',
        body: 'Keshlar bo‘sh. Resolver root, TLD va authoritative serverlardan navbat bilan so‘raydi.',
        state: { sc: 'cold', play: true },
        question: {
          kind: 'quiz',
          question: 'Root server `www.example.uz` so‘roviga nima deb javob beradi?',
          options: ['IP manzilni', '.uz zonasini boshqaradigan serverlar ro‘yxatini (referral)', 'NXDOMAIN', 'Hech narsa — so‘rov TLD’ga to‘g‘ridan-to‘g‘ri ketadi'],
          answer: 1,
          explain: 'Root faqat TLD serverlarini biladi. U javob o‘rniga “.uz ni a.dns.uz dan so‘rang” deydi — bu referral.',
        },
      },
      {
        title: 'Iliq kesh',
        body: 'Resolver umumiy: boshqa klientlar so‘ragan nomlar keshda turadi.',
        state: { sc: 'warm' },
        question: {
          kind: 'what-if',
          question: 'Resolver `www.example.uz` ni 30 s oldin TTL 300 bilan keshlagan. OS keshiga qanday TTL yoziladi?',
          options: ['300 s', '~270 s (qolgan vaqt)', '60 s', '0 — OS keshlamaydi'],
          answer: 1,
          explain: 'Resolver javobda qolgan TTL’ni beradi. Shuning uchun yozuv hamma joyda bir vaqtda eskiradi.',
        },
      },
      {
        title: 'TTL tugashi',
        body: 'TTL 30 s. Vaqt o‘tishi bilan kesh jadvallaridagi chiziqlar qisqaradi.',
        state: { sc: 'ttl-expiry' },
      },
      {
        title: 'CNAME',
        body: 'Taxallus boshqa zonaga olib boradi — resolver qidiruvni qaytadan boshlaydi.',
        state: { sc: 'cname' },
      },
      {
        title: 'DNS o‘zgarishi',
        body: 'Admin IP’ni o‘zgartirdi, lekin foydalanuvchilar hali eski serverga bormoqda.',
        state: { sc: 'change' },
        question: {
          kind: 'quiz',
          question: 'Serverni ko‘chirishdan oldin nima qilish kerak?',
          options: ['DNS keshlarini hammaga tozalatish', 'Avvaldan TTL’ni kamaytirib qo‘yish (masalan 60 s)', 'TTL’ni oshirish', 'Hech narsa — o‘zgarish darhol tarqaladi'],
          answer: 1,
          explain: 'Keshlar eski yozuvni TTL tugaguncha beradi. TTL’ni oldindan kamaytirsangiz, o‘tish oynasi qisqaradi.',
        },
      },
    ],
  },
  {
    id: 'cdn-caching',
    vizId: 'cdn',
    title: 'CDN: edge kesh, shield va purge',
    summary: 'CDN qanday qiziydi, origin yukini nima kamaytiradi va qaysi xatolar uni foydasiz qiladi.',
    level: 'o‘rta',
    minutes: 10,
    steps: [
      {
        title: 'Sovuq start',
        body: 'Edge keshlar bo‘sh. Hit ratio va origin yuki grafiklarini kuzating.',
        state: { sc: 'cold-start', play: true },
        question: {
          kind: 'quiz',
          question: 'Toshkentdagi foydalanuvchi uchun hit va miss orasidagi farq nimaga bog‘liq?',
          options: ['Obyekt hajmiga', 'Edge’dan origin’gacha masofaga (RTT) va origin javob vaqtiga', 'TTL qiymatiga', 'Foydalanuvchilar soniga'],
          answer: 1,
          explain: 'Hit mahalliy edge’dan (~15 ms). Miss’da edge Frankfurtdagi origin’ga boradi: +RTT va origin’ning o‘z vaqti.',
        },
      },
      {
        title: 'Origin shield',
        body: 'Avval shield’siz, keyin shield bilan sovuq start. Origin yuki cho‘qqilarini solishtiring.',
        state: { sc: 'shield' },
        question: {
          kind: 'what-if',
          question: '4 mintaqa, yangi obyekt hamma joyda so‘ralmoqda. Shield yoqilgan bo‘lsa origin’ga necha so‘rov boradi?',
          options: ['4 ta — har mintaqadan bittadan', '1 ta — qolganlari shield’dan oladi', '0 — CDN o‘zi yaratadi', 'Har bir foydalanuvchi so‘rovi'],
          answer: 1,
          explain: 'Edge’lar origin o‘rniga shield’dan so‘raydi. Shield bitta miss’ni origin’ga yuboradi, qolgan edge’lar uning keshidan yoki kutayotgan so‘rovidan oladi.',
        },
      },
      {
        title: 'Purge',
        body: 'To‘liq purge barcha keshlarni bir vaqtda bo‘shatadi.',
        state: { sc: 'purge' },
        question: {
          kind: 'quiz',
          question: 'Har deploy’da purge qilmaslik uchun nima qilish kerak?',
          options: ['TTL’ni 0 qilish', 'Fayl nomiga versiya yoki hash qo‘shish (app.3f2a.js)', 'no-store qo‘yish', 'Shield’ni o‘chirish'],
          answer: 1,
          explain: 'Yangi versiya — yangi URL: eski kesh o‘zi eskiradi, yangi fayl darhol yuklanadi. Statik fayllarga uzun TTL qo‘yish mumkin.',
        },
      },
      {
        title: 'Noto‘g‘ri sarlavha',
        body: 'Cache-Control: no-store bo‘lsa CDN hech narsa keshlamaydi.',
        state: { sc: 'no-store' },
      },
      {
        title: 'Virusli kontent',
        body: 'Bitta obyekt so‘rovlarning yarmini oldi. Origin’ga nechta so‘rov borganini ko‘ring.',
        state: { sc: 'viral' },
      },
    ],
  },
  {
    id: 'docker-layers',
    vizId: 'docker',
    title: 'Docker: qatlamlar, build kesh va multi-stage',
    summary: 'Dockerfile tartibi build vaqtiga qanday ta’sir qiladi va image’ni qanday kichraytirish mumkin.',
    level: 'boshlang‘ich',
    minutes: 10,
    steps: [
      {
        title: 'Noto‘g‘ri tartib',
        body: '`COPY . .` `npm ci` dan oldin turibdi. Ikkinchi build’da qaysi qatlamlar qayta qurilganini ko‘ring.',
        state: { sc: 'wrong-order' },
        question: {
          kind: 'quiz',
          question: 'Faqat src/app.js o‘zgardi. Nega npm ci qayta ishladi?',
          options: ['npm keshi eskirgan', 'COPY . . qatlami o‘zgardi, undan keyingi hamma qatlam kalitlari ham o‘zgaradi', 'Docker har safar npm ci ni qayta ishlatadi', 'package.json o‘zgargan'],
          answer: 1,
          explain: 'Qatlam kaliti oldingi qatlamga bog‘liq. Bitta qatlam kesh miss bo‘lsa, undan pastdagi hamma qatlamlar ham qayta quriladi.',
        },
      },
      {
        title: 'To‘g‘ri tartib',
        body: 'Avval faqat package*.json, keyin npm ci, oxirida kod. Build vaqtlarini jadvalda solishtiring.',
        state: { sc: 'right-order' },
        question: {
          kind: 'what-if',
          question: 'Endi package.json’ga yangi paket qo‘shilsa nima bo‘ladi?',
          options: ['Hech narsa qayta qurilmaydi', 'COPY package*.json va undan keyingi qatlamlar qayta quriladi', 'Faqat oxirgi COPY . . qayta quriladi', 'FROM qatlami ham qayta yuklanadi'],
          answer: 1,
          explain: 'Bog‘liqliklar o‘zgarganda npm ci qayta ishlashi kerak — bu to‘g‘ri xatti-harakat. FROM va WORKDIR keshdan olinadi.',
        },
      },
      {
        title: 'Multi-stage build',
        body: 'Builder bosqichi katta, yakuniy image esa faqat nginx va dist papkasi.',
        state: { sc: 'multi-stage' },
        question: {
          kind: 'quiz',
          question: 'Yakuniy image’ga nima kiradi?',
          options: ['Ikkala bosqichning barcha qatlamlari', 'Faqat oxirgi bosqich qatlamlari (nginx:alpine + COPY --from bilan olingan dist)', 'Faqat builder bosqichi', 'node_modules va dist'],
          answer: 1,
          explain: 'Oldingi bosqichlar faqat build uchun. Yakuniy image — oxirgi FROM dan boshlangan qatlamlar.',
        },
      },
      {
        title: '.dockerignore',
        body: '.dockerignore yo‘q: kontekst hajmi, image hajmi va maxfiy fayllar sonini kuzating. Keyin katakchani yoqing.',
        state: { sc: 'no-dockerignore' },
      },
      {
        title: 'Bazaviy image yangilanishi',
        body: 'FROM qatlami o‘zgarsa butun zanjir qayta quriladi.',
        state: { sc: 'base-update' },
      },
    ],
  },
  {
    id: 'kubernetes-basics',
    vizId: 'kubernetes',
    title: 'Kubernetes: scheduler, HPA va rolling deploy',
    summary: 'Pod qayerga joylashadi, qachon ko‘payadi va yangi versiya qanday xavfsiz chiqariladi.',
    level: 'o‘rta',
    minutes: 12,
    steps: [
      {
        title: 'Pending pod',
        body: 'Replikalar 8 taga oshirildi, ikkitasi Pending. Pod’ni bosib sababini o‘qing.',
        state: { sc: 'pending', play: true },
        question: {
          kind: 'quiz',
          question: 'Uch node’da jami 1800m bo‘sh CPU bor, pod 700m so‘raydi. Nega joylashmadi?',
          options: ['Scheduler haqiqiy CPU ishlatilishiga qaraydi', 'Pod bitta node’ga sig‘ishi kerak: har node’da atigi 600m bo‘sh', 'Xotira yetmaydi', 'Replikalar soni limitdan oshdi'],
          answer: 1,
          explain: 'Scheduler requests bo‘yicha filtrlaydi va pod bo‘linmaydi. Jami joy emas, bitta node’dagi bo‘sh joy muhim.',
        },
      },
      {
        title: 'HPA',
        body: 'Trafik keskin o‘sadi. Replikalar va CPU grafiklarini kuzating.',
        state: { sc: 'hpa' },
        question: {
          kind: 'what-if',
          question: '10 pod, CPU 15%, maqsad 60%, stabilizatsiya oynasi 15 s. Trafik tushgandan keyin darhol nima bo‘ladi?',
          options: ['Darhol 3 taga kamayadi', '15 s davomida 10 ta qoladi, keyin kamayadi', 'Hech qachon kamaymaydi', 'Ko‘payadi'],
          answer: 1,
          explain: 'Kamaytirishda HPA oyna ichidagi eng katta tavsiyani oladi — trafik tebransa pod’lar behuda o‘chirilib-yoqilmaydi.',
        },
      },
      {
        title: 'Rolling deploy',
        body: 'maxSurge 1, maxUnavailable 1. Xatolar grafigiga qarang.',
        state: { sc: 'rolling' },
        question: {
          kind: 'quiz',
          question: '6 replika, maxSurge 1, maxUnavailable 1. Rollout paytida kamida nechta pod tayyor bo‘ladi?',
          options: ['6', '5', '7', '0'],
          answer: 1,
          explain: 'desired − maxUnavailable = 5. Jami esa desired + maxSurge = 7 dan oshmaydi.',
        },
      },
      {
        title: 'Readiness probe’siz',
        body: 'Xuddi shu deploy, lekin readiness probe yo‘q.',
        state: { sc: 'no-readiness' },
      },
      {
        title: 'CrashLoopBackOff',
        body: 'Buzuq versiya: restart’lar orasidagi kutish qanday o‘sishini kuzating.',
        state: { sc: 'crashloop' },
        question: {
          kind: 'quiz',
          question: 'Nega buzuq deploy foydalanuvchilarga xato ko‘rsatmadi?',
          options: ['Kubernetes buzuq image’ni yuklamaydi', 'Yangi pod’lar readiness’dan o‘tmadi, shuning uchun eski pod’lar o‘chirilmadi va trafik ularda qoldi', 'HPA yangi pod qo‘shdi', 'Rollback avtomatik bo‘ldi'],
          answer: 1,
          explain: 'Rollout tayyor pod’lar sonini maxUnavailable’dan pastga tushirmaydi. Tayyor bo‘lmagan yangi pod’lar Service’ga kirmaydi.',
        },
      },
      {
        title: 'Node yiqilishi',
        body: 'Node yiqiladi: xatolar qancha davom etadi va pod’lar qayerga ko‘chadi?',
        state: { sc: 'node-failure' },
      },
    ],
  },
]

export function lessonsFor(vizId: string): Lesson[] {
  return LESSONS.filter((l) => l.vizId === vizId)
}

export function getLesson(id: string): Lesson | undefined {
  return LESSONS.find((l) => l.id === id)
}
