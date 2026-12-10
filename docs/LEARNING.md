# Darslar, kvizlar va ulashish

## Darslar

Dars — vizualizatsiya ustidagi qadamlar ketma-ketligi. Har qadamda matn, ixtiyoriy holat (`state`)
va ixtiyoriy savol bor. Darslar `src/learn/lessons.ts` da, turlari `src/learn/types.ts` da.

- `/learn` — barcha darslar ro'yxati va progress.
- `/viz/<id>?lesson=<darsId>&step=<n>` — dars paneli vizualizatsiya ustida ochiladi.
- Qadamga kirilganda `state` vizualizatsiyaga yuklanadi (pastdagi “Ko'prik” bo'limi).
- Savol turlari: `quiz` (bilimni tekshirish) va `what-if` (“nima bo'ladi agar…?”, avval bashorat).
- Javoblar va yakunlangan darslar brauzerda saqlanadi (`localStorage`, kalit `dev-visualiser:learn`).

Yangi dars qo'shish: `LESSONS` massiviga yozuv qo'shing. `lessons.test.ts` ssenariy va namuna
id'lari haqiqatan mavjudligini, to'g'ri javob indeksi chegarada ekanini tekshiradi.

### `state` formati

| Vizualizatsiya | Holat |
| --- | --- |
| kafka, rabbitmq, redis, queue-demo, load-balancer, resilience, rate-limiter, replication, sharding, raft, cdn, kubernetes | `{ sc: 'ssenariy-id', play?: true }` yoki to'liq: `{ sc, cfg, seed, in, t }` |
| postgres-tx | `{ sc, iso?: 'read-committed' \| 'repeatable-read' \| 'serializable', order?: number[], t? }` |
| btree | `{ sc, t? }` yoki o'z amallari: `{ sc: null, order, ops, t }` |
| http, dns, docker | `{ sc, t?, play? }` yoki o'z sozlamasi: `{ sc: null, cfg, t }` |
| js-stepper, event-loop | `{ sample: 'namuna-id' }` yoki `{ code, t }` |
| code-graph | `{ sample \| code, tab: 'flow' \| 'calls', graph?: 'funksiya-id' }` |

## O'quv yo'llari

`src/learn/paths.ts` — `PATHS`: mavzu bo'yicha darslar tartibi. Har dars aynan bitta yo'lda (test tekshiradi).

| Yo'l | Darslar |
| --- | --- |
| Backend asoslari | http, dns, load-balancer, rate-limiter |
| Ma'lumotlar bazasi | postgres-tx, btree, replication, sharding |
| Ishonchlilik | resilience, raft, cdn |
| Infra | docker, kubernetes |
| JavaScript va navbatlar | event-loop, js-stepper, code-graph, kafka, rabbitmq, redis |

`/learn` sahifasida har yo'l: progress (yakunlangan darslar), darslar ro'yxati va "Davom ettirish" (birinchi
yakunlanmagan dars). Dars yakunlangach `LessonPanel` yo'ldagi keyingi darsga havola ko'rsatadi.
Yangi dars qo'shilsa, uni biror yo'lga ham qo'shing.

## Bog'liq mavzular

`src/catalog/related.ts` — `RELATED[vizId]`: “keyin nimani ko'rish kerak” va bir jumlada nega (masalan, DNS → CDN,
replikatsiya → Raft → Kafka KRaft). Vizualizatsiya sahifasining pastida kartalar bo'lib chiqadi. Har tayyor
vizualizatsiyada kamida bitta havola bo'lishi kerak (test).

## Ko'prik (`src/share/bridge.tsx`)

Vizualizatsiya komponenti `useVizAdapter({ capture, apply })` ni chaqiradi. Sahifa
(`VisualisationPage`) shu adapter orqali holatni oladi (ulashish) va yuklaydi (darslar, havolalar).
Dvigatelga asoslangan modellar uchun umumiy yordamchilar: `captureEngine` / `applyEngine`
(`src/share/engineShare.ts`). Dvigatel deterministik bo'lgani uchun `config + seed + input'lar + tick`
holatni aynan tiklaydi.

## URL orqali ulashish

“🔗 Ulashish” tugmasi havola yaratadi va nusxalaydi: `/viz/kafka#s=<siqilgan holat>`.

- Format: `{ v: 1, viz, d }` → JSON → `deflate-raw` (brauzerning `CompressionStream`) → base64url.
- Holat `#` dan keyin: serverga yuborilmaydi va loglarga tushmaydi.
- Havola ishonchsiz deb qaraladi: config faqat ma'lum kalitlar va turlar bo'yicha birlashtiriladi
  (Kafka uchun qo'shimcha `isKafkaConfig`/`isKafkaInput`), tick ≤ 50 000, input'lar ≤ 5 000, kod ≤ 20 000 belgi.

## PNG eksport

“🖼 PNG” tugmasi vizualizatsiya maydonini 2x o'lchamda PNG sifatida yuklab beradi (`html-to-image`,
faqat bosilganda yuklanadi). `data-export-ignore` atributli elementlar va React Flow boshqaruv
tugmalari rasmga tushmaydi. GIF eksport keyinroqqa qoldirildi.
