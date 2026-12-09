export const SIZE = 420
export const C = SIZE / 2
export const R = 150

/** Term rangi: term → kategorik palitra (raqam ham yoziladi, rang yagona belgi emas). */
export const termColor = (term: number) => (term <= 0 ? 'var(--chart-text)' : `var(--series-${((term - 1) % 8) + 1})`)

export function nodePos(i: number, n: number): [number, number] {
  const a = (i / n) * Math.PI * 2 - Math.PI / 2
  return [C + R * Math.cos(a), C + R * Math.sin(a)]
}
