/**
 * Bosh sahifadagi bezak: producer → topic (partition'lar) → consumer'lar oqimining
 * soddalashtirilgan sxemasi. Faqat bezak (aria-hidden), animatsiya
 * `prefers-reduced-motion` yoqilganda o'chadi.
 */
const ROWS = [70, 120, 170]

export function HeroIllustration({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 400 240" className={className} aria-hidden="true" focusable="false">
      <style>{`
        @keyframes hero-flow { from { transform: translateX(0); opacity: 0 } 12% { opacity: 1 } 88% { opacity: 1 } to { transform: translateX(96px); opacity: 0 } }
        @keyframes hero-in { from { transform: translateX(0); opacity: 0 } 15% { opacity: 1 } 85% { opacity: 1 } to { transform: translateX(62px); opacity: 0 } }
        @media (prefers-reduced-motion: no-preference) {
          .hero-dot { animation: hero-flow 2.4s linear infinite; }
          .hero-in { animation: hero-in 1.6s linear infinite; }
        }
      `}</style>
      {/* producer */}
      <g>
        <rect x="8" y="96" width="78" height="48" rx="10" className="fill-white stroke-slate-200 dark:fill-slate-900 dark:stroke-slate-700" />
        <text x="20" y="116" className="fill-violet-600 text-[9px] font-semibold tracking-wider dark:fill-violet-400">PRODUCER</text>
        <text x="20" y="132" className="fill-slate-700 font-mono text-[10px] dark:fill-slate-300">orders-api</text>
      </g>
      {ROWS.map((y) => (
        <path key={y} d={`M86 120 C 108 120, 104 ${y}, 128 ${y}`} className="fill-none stroke-slate-300 dark:stroke-slate-700" strokeWidth="1.5" />
      ))}
      {ROWS.map((y, i) => (
        <circle key={y} cx="92" cy="120" r="3.5" className="hero-in fill-violet-500" style={{ animationDelay: `${i * 0.5}s` }} />
      ))}

      {/* topic */}
      <rect x="128" y="40" width="132" height="160" rx="12" className="fill-white stroke-slate-200 dark:fill-slate-900 dark:stroke-slate-700" />
      <text x="142" y="60" className="fill-slate-500 text-[9px] font-semibold tracking-wider dark:fill-slate-400">TOPIC · orders</text>
      {ROWS.map((y, i) => (
        <g key={y}>
          <text x="142" y={y + 20} className="fill-slate-400 font-mono text-[9px] dark:fill-slate-500">P{i}</text>
          <rect x="160" y={y + 12} width="88" height="12" rx="3" className="fill-slate-100 dark:fill-slate-800" />
          {Array.from({ length: [6, 4, 5][i] }, (_, k) => (
            <rect
              key={k}
              x={162 + k * 12}
              y={y + 14}
              width="10"
              height="8"
              rx="2"
              fill={`var(--series-${(i % 3) + 1})`}
              opacity={0.35 + k * 0.1}
            />
          ))}
        </g>
      ))}

      {/* consumer'lar */}
      {ROWS.map((y, i) => (
        <g key={y}>
          <path d={`M260 ${y + 18} H 300`} className="stroke-slate-300 dark:stroke-slate-700" strokeWidth="1.5" />
          <circle cx="262" cy={y + 18} r="3.5" fill={`var(--series-${i + 1})`} className="hero-dot" style={{ animationDelay: `${i * 0.7}s`, transformBox: 'fill-box' }} />
          <rect x="300" y={y} width="92" height="36" rx="9" className="fill-white stroke-slate-200 dark:fill-slate-900 dark:stroke-slate-700" />
          <text x="312" y={y + 16} className="fill-slate-700 font-mono text-[10px] dark:fill-slate-300">consumer-{i + 1}</text>
          <text x="312" y={y + 28} className="fill-emerald-600 font-mono text-[8px] dark:fill-emerald-400">lag 0</text>
        </g>
      ))}
    </svg>
  )
}
