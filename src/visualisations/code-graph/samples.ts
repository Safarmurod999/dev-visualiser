export interface GraphSample {
  id: string
  title: string
  code: string
}

export const GRAPH_SAMPLES: GraphSample[] = [
  {
    id: 'fizzbuzz',
    title: 'FizzBuzz (if/else, sikl)',
    code: `// Klassik misol: sikl ichida bir nechta shart
for (let i = 1; i <= 15; i++) {
  if (i % 15 === 0) {
    console.log('FizzBuzz')
  } else if (i % 3 === 0) {
    console.log('Fizz')
  } else if (i % 5 === 0) {
    console.log('Buzz')
  } else {
    console.log(i)
  }
}
`,
  },
  {
    id: 'binary-search',
    title: 'Ikkilik qidiruv (while, return)',
    code: `function binarySearch(arr, target) {
  let lo = 0
  let hi = arr.length - 1
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (arr[mid] === target) {
      return mid
    }
    if (arr[mid] < target) {
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return -1
}

const nums = [1, 3, 5, 7, 9, 11]
console.log(binarySearch(nums, 7))
console.log(binarySearch(nums, 4))
`,
  },
  {
    id: 'break-continue',
    title: 'break va continue',
    code: `const orders = [120, -5, 40, 0, 300, 999, 15]
let total = 0

for (const amount of orders) {
  if (amount <= 0) {
    continue // noto'g'ri qiymatni o'tkazib yuboramiz
  }
  if (amount > 500) {
    console.log('Shubhali buyurtma, to‘xtaymiz')
    break
  }
  total += amount
}

console.log('Jami:', total)
`,
  },
  {
    id: 'switch',
    title: 'switch va fallthrough',
    code: `function httpStatusText(code) {
  let text
  switch (code) {
    case 200:
    case 201:
      text = 'OK'
      break
    case 404:
      text = 'Topilmadi'
      break
    case 500:
      text = 'Server xatosi'
      break
    default:
      text = 'Noma‘lum'
  }
  return text
}

console.log(httpStatusText(201), httpStatusText(418))
`,
  },
  {
    id: 'pipeline',
    title: 'Funksiyalar zanjiri (call graph)',
    code: `// Call graph tabida kim kimni chaqirishini ko'ring
function parse(line) {
  const [name, score] = line.split(',')
  return { name, score: Number(score) }
}

function isValid(row) {
  return row.name.length > 0 && !Number.isNaN(row.score)
}

const toGrade = (row) => ({ ...row, grade: grade(row.score) })

function grade(score) {
  if (score >= 90) return 'A'
  if (score >= 70) return 'B'
  return 'C'
}

function report(lines) {
  const rows = lines.map(parse).filter(isValid).map(toGrade)
  rows.forEach((r) => console.log(r.name, r.grade))
  return rows.length
}

report(['Ali,95', 'Vali,72', ',10', 'Gani,x'])
`,
  },
  {
    id: 'recursion',
    title: 'Rekursiya (Fibonachchi)',
    code: `function fib(n) {
  if (n < 2) {
    return n
  }
  return fib(n - 1) + fib(n - 2)
}

function memoFib(n, memo = {}) {
  if (n in memo) return memo[n]
  if (n < 2) return n
  memo[n] = memoFib(n - 1, memo) + memoFib(n - 2, memo)
  return memo[n]
}

console.log(fib(10), memoFib(50))
`,
  },
  {
    id: 'try-catch',
    title: 'try / catch / finally',
    code: `function safeDivide(a, b) {
  try {
    if (b === 0) {
      throw new Error('Nolga bo‘lish')
    }
    return a / b
  } catch (err) {
    console.log('Xato:', err.message)
    return null
  } finally {
    console.log('Hisoblash tugadi')
  }
}

safeDivide(10, 2)
safeDivide(1, 0)
`,
  },
]
