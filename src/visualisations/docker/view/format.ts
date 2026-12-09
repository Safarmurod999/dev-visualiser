/** Hajm: MB → KB / MB / GB. */
export const mb = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)} GB` : v >= 1 ? `${Math.round(v)} MB` : v > 0 ? `${Math.round(v * 1000)} KB` : '0')
