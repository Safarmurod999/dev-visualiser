export interface LoopSample {
  id: string
  title: string
  code: string
}

export const LOOP_SAMPLES: LoopSample[] = [
  {
    id: 'basics',
    title: 'Asosiy tartib: sync → micro → macro',
    code: `// Qaysi tartibda chiqadi? Avval o'zingiz taxmin qiling!
console.log('A')

setTimeout(() => {
  console.log('B — setTimeout')
}, 0)

Promise.resolve().then(() => {
  console.log('C — promise.then')
})

console.log('D')
`,
  },
  {
    id: 'async-await',
    title: 'async / await',
    code: `async function loadUser() {
  console.log('2. loadUser boshlandi')
  await delay(200)        // 200ms kutish (Promise qaytaradi)
  console.log('4. foydalanuvchi keldi')
  return 'user'
}

async function main() {
  console.log('1. main boshlandi')
  await loadUser()
  console.log('5. main davom etdi')
}

main().then(() => console.log('6. hammasi tugadi'))
console.log('3. sinxron kod tugadi')
`,
  },
  {
    id: 'fetch',
    title: 'fetch va .then zanjiri',
    code: `console.log('So‘rov yuborilmoqda...')

fetch('/api/users')
  .then((response) => response.json())
  .then((users) => {
    console.log('Ma’lumot keldi')
  })
  .catch((err) => console.log('Xato'))
  .finally(() => console.log('Loader yashirildi'))

setTimeout(() => console.log('100ms o‘tdi'), 100)
console.log('UI javob berishda davom etadi')
`,
  },
  {
    id: 'microtask-priority',
    title: 'Microtask’lar taymerdan oldin',
    code: `setTimeout(() => console.log('timeout (0ms)'), 0)

Promise.resolve()
  .then(() => console.log('then 1'))
  .then(() => {
    console.log('then 2')
    queueMicrotask(() => console.log('then 2 ichidagi microtask'))
  })
  .then(() => console.log('then 3'))

queueMicrotask(() => console.log('queueMicrotask'))
`,
  },
  {
    id: 'blocking',
    title: 'Og‘ir sinxron ish taymerni kechiktiradi',
    code: `setTimeout(() => {
  console.log('setTimeout 0ms — lekin qachon?')
}, 0)

setTimeout(() => console.log('setTimeout 300ms'), 300)

console.log('Og‘ir hisob-kitob boshlandi')
blockFor(500)   // 500ms davomida stack band
console.log('Og‘ir hisob-kitob tugadi')
`,
  },
  {
    id: 'new-promise',
    title: 'new Promise va resolve',
    code: `const timer = new Promise((resolve) => {
  console.log('executor darhol (sinxron) ishlaydi')
  setTimeout(resolve, 300)
})

timer.then(() => console.log('300ms dan keyin'))

const ready = new Promise((resolve) => resolve())
ready.then(() => console.log('allaqachon hal bo‘lgan promise'))

console.log('sinxron kod oxiri')
`,
  },
  {
    id: 'raf',
    title: 'requestAnimationFrame va render',
    code: `requestAnimationFrame(() => {
  console.log('kadr chizishdan oldin (rAF)')
})

setTimeout(() => console.log('setTimeout 0'), 0)
Promise.resolve().then(() => console.log('microtask'))
setTimeout(() => console.log('setTimeout 30'), 30)
`,
  },
  {
    id: 'errors',
    title: 'Xatolar: catch va unhandled',
    code: `Promise.resolve()
  .then(() => {
    throw new Error('then ichida xato')
  })
  .then(() => console.log('bu o‘tkazib yuboriladi'))
  .catch(() => console.log('catch ushladi'))

Promise.reject('hech kim ushlamaydi')

setTimeout(() => {
  throw new Error('taymer ichida xato')
}, 0)
setTimeout(() => console.log('keyingi taymer baribir ishlaydi'), 10)
`,
  },
]
