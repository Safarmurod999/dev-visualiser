export interface CodeSample {
  id: string
  title: string
  code: string
}

export const SAMPLES: CodeSample[] = [
  {
    id: 'factorial',
    title: 'Faktorial (rekursiya)',
    code: `// Har chaqiruv call stack'ga yangi frame qo'shadi
function factorial(n) {
  if (n <= 1) {
    return 1
  }
  return n * factorial(n - 1)
}

const result = factorial(4)
console.log('4! =', result)
`,
  },
  {
    id: 'references',
    title: 'Massiv va havolalar',
    code: `// Massiv heap'da saqlanadi, o'zgaruvchi faqat unga havola
const a = [1, 2, 3]
const b = a          // nusxa emas, o'sha massivga havola!
b.push(4)
console.log(a)       // a ham o'zgardi

const c = a.slice()  // slice() haqiqiy nusxa yaratadi
c.push(5)
console.log(a, c)
`,
  },
  {
    id: 'closure',
    title: 'Closure: hisoblagich',
    code: `// Ichki funksiya tashqi o'zgaruvchini "eslab qoladi"
function makeCounter() {
  let count = 0
  return function increment() {
    count = count + 1
    return count
  }
}

const counter = makeCounter()
counter()
counter()
console.log(counter())
`,
  },
  {
    id: 'bubble-sort',
    title: 'Bubble sort',
    code: `const arr = [5, 2, 4, 1, 3]

for (let i = 0; i < arr.length - 1; i++) {
  for (let j = 0; j < arr.length - 1 - i; j++) {
    if (arr[j] > arr[j + 1]) {
      const tmp = arr[j]
      arr[j] = arr[j + 1]
      arr[j + 1] = tmp
    }
  }
}
console.log(arr)
`,
  },
  {
    id: 'array-methods',
    title: 'map / filter / reduce',
    code: `const orders = [
  { id: 1, total: 120 },
  { id: 2, total: 40 },
  { id: 3, total: 300 },
]

const big = orders.filter(o => o.total > 100)
const ids = big.map(o => o.id)
const sum = orders.reduce((acc, o) => acc + o.total, 0)
console.log(ids, sum)
`,
  },
  {
    id: 'linked-list',
    title: 'Bog‘langan ro‘yxat',
    code: `// Har tugun keyingisiga havola saqlaydi
let head = null
for (const value of [3, 2, 1]) {
  head = { value, next: head }
}

let node = head
let total = 0
while (node !== null) {
  total += node.value
  node = node.next
}
console.log('jami:', total)
`,
  },
  {
    id: 'errors',
    title: 'Xatolar va try/catch',
    code: `function divide(a, b) {
  if (b === 0) {
    throw 'Nolga bo‘lib bo‘lmaydi'
  }
  return a / b
}

try {
  console.log(divide(10, 2))
  console.log(divide(1, 0))
} catch (e) {
  console.log('Xato ushlandi:', e)
} finally {
  console.log('finally har doim ishlaydi')
}
`,
  },
]
