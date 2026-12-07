# Kafka modeli

`src/visualisations/kafka/model` — UI'siz Kafka simulyatsiyasi (dvigatel ustida `SimulationModel`).
1 tick = 100 ms. Tezliklar xabar/soniya bilan beriladi.

## Nimalar modellashtirilgan

| Tushuncha | Qanday ishlaydi |
| --- | --- |
| Broker | tirik / yiqilgan / sekin (replikatsiya ~20 marta sekinlashadi) |
| Partition | leader logi, replikalar LEO'si, ISR, high watermark (HW = ISR'dagi eng kichik LEO) |
| Replikatsiya | follower har tick leader'dan `replicaFetchRate` tagacha xabar oladi; `replicaLagMaxTicks` orqada qolsa ISR'dan chiqadi, yetib olsa qaytadi |
| Leader saylovi | leader yiqilsa ISR'dagi tirik replika leader bo'ladi; uning LEO'sidan keyingi xabarlar **yo'qoladi**. ISR'da hech kim qolmasa partition **offline** |
| Producer | tezlik, key rejimi (`none` round-robin, `uniform`, `hot`), `acks` 0/1/all, `maxInFlight` (backpressure), request timeout |
| `acks=all` | ISR < `minInsyncReplicas` bo'lsa `NotEnoughReplicas`; ack faqat HW xabardan o'tganda |
| Retention | partition'da `retentionMessages` dan ortig'i o'chiriladi; o'qilmagan bo'lsa consumer ularni **o'tkazib yuboradi** |
| Consumer group | `range` / `roundrobin` assignor, faqat HW gacha o'qish, auto-commit, lag = HW − committed |
| Rebalance | consumer qo'shilsa/chiqsa/timeout bo'lsa, partition qo'shilsa; `rebalanceTicks` davomida guruh to'xtaydi (eager) |
| Consumer xatolari | crash → `sessionTimeoutTicks` dan keyin chiqariladi; muzlash → `maxPollIntervalTicks` dan keyin. Commit qilinmagan xabarlar qayta o'qiladi (**dublikatlar**) |

## Input'lar (slider va chaos tugmalari uchun)

`setProducer`, `addProducer`, `removeProducer`, `setGroup`, `addConsumer`, `removeConsumer`,
`killConsumer`, `freezeConsumer`, `killBroker`, `restartBroker`, `setBrokerSlow`, `addPartitions`.

## Metrikalar

Har tick `history` ga yoziladi (oxirgi 600 tick): yuborilgan/o'qilgan xabarlar, guruh lag'i,
ack kechikishi, produce→consume kechikishi. Qo'shimcha hisob-kitoblar `selectors.ts` da
(broker diski, offline/under-replicated partition'lar, bo'sh consumer'lar).

## Soddalashtirishlar

Kafka'ning to'liq protokoli emas, o'rganish uchun model: batch/linger yo'q, retention vaqt emas
xabar soni bo'yicha, controller va ZooKeeper/KRaft alohida modellashtirilmagan, unclean leader
election o'chiq, cooperative rebalance yo'q (eager).

## Ssenariylar

`src/visualisations/kafka/scenarios` — tayyor ssenariylar (`presets.ts`), JSON formati va tekshiruvi
(`validate.ts`), localStorage va fayl eksporti (`storage.ts`).

Format (`dev-visualiser/scenario@1`):

```json
{
  "format": "dev-visualiser/scenario@1",
  "model": "kafka",
  "id": "my-scenario",
  "title": "Mening ssenariym",
  "seed": "abc",
  "config": { "brokers": 3, "topics": [ ... ], "producers": [ ... ], "groups": [ ... ], ... },
  "script": [{ "tick": 80, "input": { "type": "killBroker", "brokerId": 0 } }],
  "narrative": [{ "tick": 80, "text": "Broker 0 yiqildi..." }],
  "durationTicks": 450
}
```

`script` dagi input'lar o'z tick'ida avtomatik qo'llanadi; foydalanuvchi aralashsa ham skript o'chmaydi.
Har bir tayyor ssenariyning asosiy natijasi `presets.test.ts` da tekshiriladi.
