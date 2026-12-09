# PostgreSQL tranzaksiyalari (15-qadam) — `/viz/postgres-tx`

Chekli model (`FiniteEngine`): config'dagi qadamlar ro'yxati tick'ma-tick bajariladi. Kod:
`src/visualisations/postgres-tx`. SQL matn sifatida tahlil qilinmaydi: buyruqlar tuzilgan obyektlar
(`Stmt`), ekranda `sqlOf` bilan SQL ko'rinishida chiqadi.

## Model

- **Seanslar:** T1–T3 va `V` (VACUUM). Qadam: `{ tx, stmt }`. Buyruqlar: `BEGIN`, `SELECT`
  (`count`/`sum`, `FOR UPDATE`, natijani `:var` ga), `UPDATE` (literal, `col ± n`, `:var ± n`),
  `INSERT`, `DELETE`, `COMMIT`, `ROLLBACK`, `VACUUM`.
- **Rejalashtiruvchi** (har tick bitta harakat): 1) qulf egasi tugagan kutayotgan seans o'z buyrug'ini
  davom ettiradi; 2) kutish paytida navbatga tushgan buyruqlar; 3) ro'yxatdagi keyingi qadam
  (seansi band bo'lsa — navbatga).
- **MVCC:** har versiya `xmin`/`xmax`, `next` (ctid zanjiri), `lockedBy` (FOR UPDATE). Snapshot
  `xmin:xmax:[xip]`. Ko'rinish: `xmin` ko'rinadigan commit (yoki o'zi) va `xmax` yo'q/bekor/ko'rinmas.
  xid `BEGIN` da beriladi (PostgreSQL'da birinchi yozuvda — soddalashtirish).
- **Izolyatsiya:** Read Committed — har buyruqda yangi snapshot; qulf kutib davom etganda o'sha
  snapshot bilan, eng yangi versiyaga o'tib shartni qayta tekshiradi (EvalPlanQual). Repeatable Read
  va Serializable — birinchi buyruqdagi snapshot; parallel yangilangan qatorni yangilash/qulflash —
  `could not serialize access due to concurrent update`.
- **SSI (soddalashtirilgan):** o'qishlar jadval + shart darajasida yoziladi. rw-bog'liqlik `R → W`:
  R o'qigan shartga W yozgan versiya mos kelsa (yoki R ko'rmagan parallel versiya bo'lsa). COMMIT'da
  tranzaksiyaning chiquvchi rw-bog'liqligi commit qilinganga va kiruvchi rw-bog'liqligi bo'lsa —
  `read/write dependencies` xatosi.
- **Deadlock:** seans bloklanganda kutish grafida halqa qidiriladi; halqani yopgan tranzaksiya bekor
  qilinadi (PostgreSQL'da `deadlock_timeout`dan keyin).
- **VACUUM:** ufq = faol tranzaksiyalarning eng kichik xid/snapshot xmin'i. O'lik versiya (bekor
  qilingan yaratish yoki `xmax` commit va ufqdan kichik) o'chiriladi, qolganlari sanaladi.

## Ko'rinish

Ketma-ketlik diagrammasi (seanslar ustunlarda, harakatlar bajarilish tartibida, kutish/xato ranglari,
keyingi qadamlar xira), jadval versiyalari (xmin/xmax, holat, har tranzaksiya ko'radimi), tranzaksiyalar
(xid, snapshot, o'zgaruvchilar, xato), kutish grafi (+ Serializable'da rw-bog'liqliklar), qadamlar
tartibi muharriri. Izolyatsiya darajasi va tartib o'zgarsa model qayta hisoblanadi, izohlar asl qadamga
bog'langani uchun to'g'ri joyda chiqadi.

## Ssenariylar (8)

`non-repeatable-read`, `repeatable-read`, `phantom`, `lost-update`, `lost-update-for-update`,
`write-skew`, `deadlock`, `vacuum-long-tx`. Dars: `postgres-isolation` (4 qadam).
Ulashish: `{ sc, iso?, order?, t }`.
