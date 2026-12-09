import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { getVisualisation, STATUS_LABELS } from '@/catalog/catalog'
import { getLesson, lessonsFor } from '@/learn/lessons'
import { LessonPanel } from '@/learn/LessonPanel'
import { useLearnStore } from '@/learn/learnStore'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { isRecord, VizBridgeContext, type VizAdapter, type VizBridge } from '@/share/bridge'
import { buildShareUrl, decodeShare, encodeShare, readShareHash } from '@/share/codec'
import { exportPng } from '@/share/exportPng'
import { VISUALISATION_COMPONENTS } from '@/visualisations/registry'

const toolBtn =
  'rounded-md border border-slate-200 px-3 py-1.5 text-sm hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

type Notice = { tone: 'info' | 'error'; text: string; link?: string }

export function VisualisationPage() {
  const { id = '' } = useParams()
  const viz = getVisualisation(id)
  if (!viz) return <NotFoundPage />
  // key: boshqa vizualizatsiyaga o'tilganda butun sahifa holati yangilanadi
  return <VisualisationPageInner key={viz.id} id={viz.id} />
}

function VisualisationPageInner({ id }: { id: string }) {
  const viz = getVisualisation(id)!
  const Component = VISUALISATION_COMPONENTS[viz.id]
  const [adapter, setAdapter] = useState<VizAdapter | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [busy, setBusy] = useState<'share' | 'png' | null>(null)
  const exportRef = useRef<HTMLDivElement>(null)
  const adapterRef = useRef<VizAdapter | null>(null)
  /** Havoladan o'qilgan, lekin vizualizatsiya hali yuklanmagani uchun kutayotgan holat. */
  const pendingRef = useRef<Record<string, unknown> | null>(null)

  const bridge = useMemo<VizBridge & { applyShared(a: VizAdapter, d: Record<string, unknown>): void }>(() => {
    const applyShared = (a: VizAdapter, d: Record<string, unknown>) => {
      try {
        a.apply(d)
        setNotice({ tone: 'info', text: 'Ulashilgan holat yuklandi.' })
      } catch (e) {
        setNotice({ tone: 'error', text: `Holatni yuklab bo‘lmadi: ${errorText(e)}` })
      }
    }
    return {
      register: (a) => {
        adapterRef.current = a
        setAdapter(() => a)
        const pending = pendingRef.current
        pendingRef.current = null
        if (pending) applyShared(a, pending)
        return () => {
          if (adapterRef.current === a) adapterRef.current = null
          setAdapter((cur) => (cur === a ? null : cur))
        }
      },
      applyShared,
    }
  }, [])

  // --- Ulashilgan holat (#s=...) ---
  useEffect(() => {
    const encoded = readShareHash(window.location.hash)
    if (!encoded) return
    let cancelled = false
    decodeShare(encoded)
      .then((p) => {
        if (cancelled) return
        if (p.viz !== id) throw new Error('Bu havola boshqa vizualizatsiyaga tegishli.')
        const d = isRecord(p.d) ? p.d : {}
        if (adapterRef.current) bridge.applyShared(adapterRef.current, d)
        else pendingRef.current = d
      })
      .catch((e: unknown) => !cancelled && setNotice({ tone: 'error', text: errorText(e) }))
    return () => {
      cancelled = true
    }
  }, [id, bridge])

  // --- Darslar (?lesson=...&step=...) ---
  const [params, setParams] = useSearchParams()
  const lessons = lessonsFor(viz.id)
  const completed = useLearnStore((s) => s.completed)
  const lesson = (() => {
    const l = getLesson(params.get('lesson') ?? '')
    return l && l.vizId === viz.id ? l : undefined
  })()
  const step = lesson ? Math.min(Math.max(0, Number(params.get('step')) || 0), lesson.steps.length - 1) : 0
  const [reloadToken, setReloadToken] = useState(0)

  const goStep = (i: number) =>
    setParams(
      (p) => {
        p.set('step', String(i))
        return p
      },
      { replace: true },
    )
  const openLesson = (lessonId: string | null) =>
    setParams((p) => {
      p.delete('step')
      if (lessonId) p.set('lesson', lessonId)
      else p.delete('lesson')
      return p
    })

  const stepState = lesson?.steps[step]?.state
  useEffect(() => {
    if (!adapter || !stepState) return
    try {
      adapter.apply(stepState)
    } catch (e) {
      console.error('Dars holatini yuklab bo‘lmadi', e)
    }
  }, [adapter, stepState, reloadToken])

  // --- Ulashish va eksport ---
  const share = async () => {
    if (!adapter) return
    setBusy('share')
    try {
      const url = buildShareUrl(window.location.href, await encodeShare(viz.id, adapter.capture()))
      let copied = false
      try {
        await navigator.clipboard.writeText(url)
        copied = true
      } catch {
        /* clipboard ruxsat berilmagan bo'lishi mumkin: havolani ko'rsatamiz */
      }
      setNotice({ tone: 'info', text: copied ? 'Havola nusxalandi. Uni ochgan kishi aynan shu holatni ko‘radi.' : 'Havolani nusxalang:', link: url })
    } catch (e) {
      setNotice({ tone: 'error', text: `Havola yaratilmadi: ${errorText(e)}` })
    } finally {
      setBusy(null)
    }
  }

  const png = async () => {
    if (!exportRef.current) return
    setBusy('png')
    try {
      await exportPng(exportRef.current, `${viz.id}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`)
    } catch (e) {
      setNotice({ tone: 'error', text: `PNG eksport bo‘lmadi: ${errorText(e)}` })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className={`mx-auto ${Component ? 'max-w-7xl' : 'max-w-4xl'}`}>
      <Link
        to={viz.category === 'system' ? '/systems' : '/code'}
        className="text-sm text-sky-700 hover:underline dark:text-sky-300"
      >
        ← Orqaga
      </Link>
      <div className="mt-2 mb-2 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-bold">{viz.title}</h1>
        {Component && (
          <div className="flex gap-2" role="toolbar" aria-label="Ulashish va eksport">
            <button className={toolBtn} onClick={share} disabled={!adapter || busy !== null}>
              {busy === 'share' ? 'Yaratilmoqda…' : '🔗 Ulashish'}
            </button>
            <button className={toolBtn} onClick={png} disabled={busy !== null}>
              {busy === 'png' ? 'Tayyorlanmoqda…' : '🖼 PNG'}
            </button>
          </div>
        )}
      </div>
      <p className="mb-4 text-slate-600 dark:text-slate-400">{viz.summary}</p>

      {notice && (
        <div
          role={notice.tone === 'error' ? 'alert' : 'status'}
          className={`mb-4 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
            notice.tone === 'error'
              ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
              : 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
          }`}
        >
          <span>{notice.text}</span>
          {notice.link && (
            <input
              readOnly
              aria-label="Ulashish havolasi"
              value={notice.link}
              onFocus={(e) => e.currentTarget.select()}
              className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            />
          )}
          <button className="ml-auto rounded px-1.5 hover:bg-black/5" aria-label="Yopish" onClick={() => setNotice(null)}>
            ✕
          </button>
        </div>
      )}

      {lesson ? (
        <LessonPanel
          lesson={lesson}
          step={step}
          onStep={goStep}
          onReload={() => setReloadToken((n) => n + 1)}
          onClose={() => openLesson(null)}
        />
      ) : (
        lessons.length > 0 &&
        Component && (
          <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-slate-500">🎓 Darslar:</span>
            {lessons.map((l) => (
              <button
                key={l.id}
                onClick={() => openLesson(l.id)}
                className="rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-sky-800 hover:bg-sky-100 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200"
              >
                {completed[l.id] ? '✓ ' : ''}
                {l.title}
              </button>
            ))}
          </div>
        )
      )}

      {Component ? (
        <VizBridgeContext.Provider value={bridge}>
          <div ref={exportRef}>
            <Suspense fallback={<p className="text-slate-500">Yuklanmoqda…</p>}>
              <Component />
            </Suspense>
          </div>
        </VizBridgeContext.Provider>
      ) : (
        <div className="flex h-80 flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 text-center text-slate-500 dark:border-slate-700">
          <p className="text-lg font-medium">{STATUS_LABELS[viz.status]}</p>
          <p className="text-sm">Bu vizualizatsiya roadmap’ning {viz.roadmapStep}-qadamida qo‘shiladi.</p>
        </div>
      )}
    </div>
  )
}
