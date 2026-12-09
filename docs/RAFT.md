# Raft consensus (19-qadam) — `/viz/raft`

Kod: `src/visualisations/raft`. Tick modeli (`SimulationEngine`, 20 ms tick; pleyer 1× = 25 tick/s, ya'ni
haqiqiy vaqtning yarmi). Vaqtlar ataylab sekin: heartbeat 500 ms, saylov timeout 1.5–3 s, xabar ~150 ms —
xabarlarni ko'z bilan kuzatish uchun (haqiqiy tizimlarda taxminan 10 baravar tezroq).

## Model (`model.ts`)

Raft maqolasining 5-bo'limi (Ongaro & Ousterhout, "In Search of an Understandable Consensus Algorithm"):

- **Holat:** har tugunda `term`, `votedFor`, `log` (`{ term, cmd }`), `commitIndex`; liderda `nextIndex`,
  `matchIndex`. Rollar: follower / candidate / leader.
- **Saylov:** follower `electionDeadline` gacha heartbeat olmasa — nomzod: `term++`, o'ziga ovoz,
  hammaga `RequestVote { lastLogIndex, lastLogTerm }`. Ovoz faqat term'da birinchi so'raganga va nomzod logi
  kamida o'zinikidek yangi bo'lsa beriladi. Ko'pchilik ovozi → lider; lider darhol `no-op` yozadi (§8) va
  AppendEntries yuboradi. Timeout har reset'da seed'li RNG bilan tasodifiy tanlanadi.
- **AppendEntries:** `prevLogIndex/prevLogTerm` mos kelmasa rad etiladi (javobda maslahat indeks), lider
  `nextIndex` ni kamaytirib qayta yuboradi. Mos kelsa — ziddiyatli yozuvlar kesiladi, yangilari qo'shiladi,
  `commitIndex = min(leaderCommit, oxirgi yangi indeks)`. Bitta xabarda ko'pi 5 yozuv.
- **Commit:** lider `N` ni commit qiladi, agar `log[N].term == currentTerm` va ko'pchilikda `matchIndex ≥ N`.
- **Term qoidasi:** har xabarda kattaroq term ko'rilsa — follower'ga tushish.
- **Klient:** yozuv o'zini lider deb biladigan **har** ishlayotgan tugunga tushadi (partition'da eski lider ham
  yozuv oladi, lekin commit qila olmaydi). `writeEveryMs` — avtomatik yozuvlar.
- **Tarmoq:** tugunlar doira bo'ylab; kechikish = `delayMs × (0.6 + 0.4 × vatar)` + `jitter`. Yo'qotish
  ehtimoli `loss`. Partition — har tugunda `group`; xabar faqat yetib kelgan paytda bir guruhda bo'lsa
  qabul qilinadi.
- **Yiqilish:** tugun o'chadi, rol follower'ga tushadi; `term`, `votedFor`, `log` saqlanadi (diskda).

## Xavfsizlik tekshiruvlari

Model o'zi yozadi (`violations`): bir term'da ikki lider (`leaders[term]`), commit qilingan indeksda boshqa
qiymat, commit qilingan yozuvni kesish. `logMatching(a, b)` — Log Matching xossasi.

Testlar (`model.test.ts`):

- 5 seed'da bitta lider, ko'pchilik ovozi, `no-op` hamma joyda commit.
- Heartbeat bor ekan yangi saylov yo'q; lider yiqilsa yangi term'da yangi lider.
- Split vote: 4 tugun, ikki nomzod bir vaqtda — term 1 lidersiz, keyin tasodifiy timeout hal qiladi.
- Ozchilikdagi lider commit qila olmaydi; ko'pchilik yangi lider saylaydi; tiklangach loglar mos keladi.
- **Chaos, 25 seed:** 40 s davomida tasodifiy yiqilish/tiklanish/partition/majburiy timeout, 10% xabar
  yo'qotish, har 300 ms yozuv. Har 4 s da: `violations` bo'sh, istalgan ikki log Log Matching'ga bo'ysunadi,
  har tugunning commit qismi klaster commit tarixi bilan bir xil. Oxirida: bitta lider va commit qilingan
  hamma yozuv uning logida. (Ovoz berishdagi "log up-to-date" tekshiruvini olib tashlasak, test yiqiladi.)

## Ssenariylar (`presets.ts`)

| id | Nima ko'rsatadi |
| --- | --- |
| `election` | Timeout, nomzod, ovozlar, lider, heartbeat |
| `leader-crash` | Lider yiqiladi, yangi term'da qayta saylov, eski lider follower bo'lib qaytadi |
| `split-vote` | 4 tugun, ikki nomzod: 2:2, keyingi term'da hal bo'ladi |
| `partition-minority` | Ozchilikdagi lider yozuv oladi, commit qilolmaydi; ko'pchilikda yangi lider |
| `partition-heal` | Tiklangach eski lider tushadi, commit bo'lmagan yozuvlari almashtiriladi |
| `replication` | Klient yozuvlari, follower yiqilishi va yetib olishi (`nextIndex` orqaga) |

Ssenariy skriptlari tugun indeksiga bog'liq bo'lmasligi uchun `crashLeader` va `isolateLeader` input'lari bor.

## Ko'rinish (`view/`)

- **Klaster** (SVG): tugunlar doirada, rol (lider — term rangida to'liq, nomzod — qalin chegara), timeout
  halqasi, uchayotgan xabarlar (RequestVote — sariq, AppendEntries — ko'k, javoblar — bo'sh doira, yozuvlar
  soni xabar ichida, yo'qolgan — uzuq va yarim yo'lda yo'qoladi), partition — qizil uzuq chiziqlar.
- **Loglar:** har tugun uchun oxirgi 22 indeks, katakda term (rang + raqam), commit qilingan — to'liq rang,
  qalin chiziq — `commitIndex`.
- Boshqaruv: klient yozuvi, avtomatik yozuv, tugun yiqitish/yoqish/timeout, liderni yiqitish, liderni
  ozchilikka ajratish, tarmoqni tiklash, kechikish/jitter/yo'qotish.

## Bog'liq tizimlar

Kafka **KRaft** (ZooKeeper o'rniga controller kvorumi), etcd (Kubernetes), Consul, CockroachDB va TiKV
(har diapazon — alohida Raft guruhi) shu algoritmni ishlatadi.

## Soddalashtirishlar

Snapshot/log compaction, a'zolik o'zgarishi (joint consensus), pre-vote va leader lease yo'q; klient
so'rovlari dublikatlari tekshirilmaydi; log 300 yozuv bilan cheklangan.
