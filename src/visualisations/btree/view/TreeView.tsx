import { levels, type BNode, type BTree } from '../btree'
import type { OpResult } from '../model'

const SLOT = 26
const PAD = 4
const GAP = 14
const LEVEL_H = 78
const NODE_H = 30

interface Placed {
  node: BNode
  x: number
  y: number
  w: number
}

function layout(t: BTree): { placed: Map<number, Placed>; width: number; height: number } {
  const lv = levels(t)
  const w = t.order * SLOT + PAD * 2
  const placed = new Map<number, Placed>()
  const leaves = lv[lv.length - 1]
  leaves.forEach((n, i) => placed.set(n.id, { node: n, x: i * (w + GAP), y: (lv.length - 1) * LEVEL_H, w }))
  for (let d = lv.length - 2; d >= 0; d--) {
    for (const n of lv[d]) {
      const first = placed.get(n.children[0])
      const last = placed.get(n.children[n.children.length - 1])
      const cx = first && last ? (first.x + last.x + last.w) / 2 : 0
      placed.set(n.id, { node: n, x: cx - w / 2, y: d * LEVEL_H, w })
    }
  }
  const xs = [...placed.values()].map((p) => p.x)
  const minX = Math.min(0, ...xs)
  for (const p of placed.values()) p.x -= minX
  const width = Math.max(...[...placed.values()].map((p) => p.x + p.w)) + 2
  return { placed, width, height: (lv.length - 1) * LEVEL_H + NODE_H + 2 }
}

export function TreeView({ tree, last }: { tree: BTree; last: OpResult | null }) {
  const { placed, width, height } = layout(tree)
  const path = new Set(last?.path ?? [])
  const visitedLeaves = new Set(last?.leaves ?? [])
  const created = new Set<number>()
  for (const sp of last?.splits ?? []) created.add(sp.right)
  if (last?.newRoot) created.add(tree.root)
  const opKey = last && last.op.kind !== 'range' ? last.op.key : null
  const rangeKeys = new Set(last?.op.kind === 'range' ? last.keys : [])
  const leafIds = [...placed.values()].filter((p) => p.node.leaf).sort((a, b) => a.x - b.x)

  return (
    <div className="overflow-x-auto">
      <svg
        viewBox={`-1 -1 ${width + 2} ${height + 10}`}
        style={{ width: '100%', maxWidth: width + 2, minWidth: Math.min(width + 2, 560) }}
        className="mx-auto block"
        role="img"
        aria-label={`B-tree: ${tree.size} kalit, ${placed.size} sahifa`}
      >
        <defs>
          <marker id="bt-next" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0,0 L10,5 L0,10 z" className="fill-slate-400 dark:fill-slate-500" />
          </marker>
        </defs>
        {/* ota → bola chiziqlari: ko'rsatkich joyidan */}
        {[...placed.values()].flatMap((p) =>
          p.node.leaf
            ? []
            : p.node.children.map((c, i) => {
                const child = placed.get(c)
                if (!child) return null
                const onPath = path.has(p.node.id) && path.has(c)
                return (
                  <line
                    key={`${p.node.id}-${c}`}
                    x1={p.x + PAD + i * SLOT}
                    y1={p.y + NODE_H}
                    x2={child.x + child.w / 2}
                    y2={child.y}
                    strokeWidth={onPath ? 2.5 : 1}
                    className={onPath ? 'stroke-sky-500' : 'stroke-slate-300 dark:stroke-slate-600'}
                  />
                )
              }),
        )}
        {/* barglar zanjiri */}
        {leafIds.slice(0, -1).map((p, i) => {
          const q = leafIds[i + 1]
          const walked = visitedLeaves.has(p.node.id) && visitedLeaves.has(q.node.id)
          return (
            <line
              key={`n${p.node.id}`}
              x1={p.x + p.w + 1}
              y1={p.y + NODE_H / 2}
              x2={q.x - 2}
              y2={q.y + NODE_H / 2}
              strokeWidth={walked ? 2.5 : 1}
              markerEnd="url(#bt-next)"
              className={walked ? 'stroke-violet-500' : 'stroke-slate-300 dark:stroke-slate-600'}
            />
          )
        })}
        {[...placed.values()].map((p) => {
          const onPath = path.has(p.node.id)
          const visited = visitedLeaves.has(p.node.id)
          const isNew = created.has(p.node.id)
          const frame = isNew
            ? 'stroke-amber-500'
            : visited
              ? 'stroke-violet-500'
              : onPath
                ? 'stroke-sky-500'
                : 'stroke-slate-300 dark:stroke-slate-600'
          return (
            <g key={p.node.id} className="animate-fade-in">
              <rect
                x={p.x}
                y={p.y}
                width={p.w}
                height={NODE_H}
                rx={6}
                strokeWidth={onPath || visited || isNew ? 2 : 1}
                className={`${frame} ${p.node.leaf ? 'fill-white dark:fill-slate-900' : 'fill-slate-50 dark:fill-slate-800'}`}
              />
              {Array.from({ length: tree.order }, (_, i) => {
                const k = p.node.keys[i]
                const hit = k !== undefined && p.node.leaf && (k === opKey || rangeKeys.has(k))
                return (
                  <g key={i}>
                    {i > 0 && <line x1={p.x + PAD + i * SLOT} x2={p.x + PAD + i * SLOT} y1={p.y + 6} y2={p.y + NODE_H - 6} className="stroke-slate-200 dark:stroke-slate-700" />}
                    {hit && <rect x={p.x + PAD + i * SLOT + 2} y={p.y + 4} width={SLOT - 4} height={NODE_H - 8} rx={4} className="fill-emerald-500/20" />}
                    <text
                      x={p.x + PAD + i * SLOT + SLOT / 2}
                      y={p.y + NODE_H / 2 + 4}
                      textAnchor="middle"
                      className={`font-mono text-[12px] ${k === undefined ? 'fill-slate-300 dark:fill-slate-700' : hit ? 'fill-emerald-700 font-semibold dark:fill-emerald-300' : p.node.leaf ? 'fill-slate-800 dark:fill-slate-100' : 'fill-slate-500 dark:fill-slate-400'}`}
                    >
                      {k ?? '·'}
                    </text>
                  </g>
                )
              })}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
