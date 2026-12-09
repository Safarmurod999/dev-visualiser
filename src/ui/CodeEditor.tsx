import { javascript } from '@codemirror/lang-javascript'
import { Decoration, EditorView } from '@codemirror/view'
import CodeMirror from '@uiw/react-codemirror'
import { useEffect, useMemo, useRef } from 'react'
import { useUiStore } from '@/store/uiStore'

/** Qator(lar)ni belgilovchi extension: [from, to] oralig'i (1 dan, ikkala chet ham kiradi). */
function lineHighlight(from: number | null, to: number | null, tone: 'active' | 'error') {
  return EditorView.decorations.of((view) => {
    if (!from || from < 1 || from > view.state.doc.lines) return Decoration.none
    const last = Math.min(view.state.doc.lines, Math.max(from, to ?? from))
    const cls = tone === 'error' ? 'cm-stepper-error' : 'cm-stepper-active'
    const ranges = []
    for (let l = from; l <= last; l++) ranges.push(Decoration.line({ class: cls }).range(view.state.doc.line(l).from))
    return Decoration.set(ranges)
  })
}

const theme = EditorView.theme({
  '&': { fontSize: '13px', height: '100%' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)' },
  '.cm-stepper-active': { backgroundColor: 'rgba(56, 189, 248, 0.22)', boxShadow: 'inset 3px 0 0 #0284c7' },
  '.cm-stepper-error': { backgroundColor: 'rgba(244, 63, 94, 0.2)', boxShadow: 'inset 3px 0 0 #e11d48' },
})

export function CodeEditor({
  value,
  onChange,
  activeLine,
  activeEndLine = null,
  errorLine,
  onCursorLine,
  scrollToActive = false,
  language = 'javascript',
  label = 'JavaScript kodi',
}: {
  value: string
  onChange: (v: string) => void
  activeLine: number | null
  /** Belgilangan oraliqning oxirgi qatori (bo'lmasa faqat activeLine). */
  activeEndLine?: number | null
  errorLine: number | null
  /** Kursor qatori o'zgarganda chaqiriladi. */
  onCursorLine?: (line: number) => void
  /** Belgilangan qator ko'rinmasa, unga aylantirish. */
  scrollToActive?: boolean
  /** `plain` — sintaksis ajratilmaydi (masalan, Dockerfile). */
  language?: 'javascript' | 'plain'
  /** Ekran o'quvchilar uchun nom. */
  label?: string
}) {
  const dark = useUiStore((s) => s.theme === 'dark')
  const viewRef = useRef<EditorView | null>(null)

  const extensions = useMemo(
    () => [
      ...(language === 'javascript' ? [javascript()] : []),
      theme,
      lineHighlight(activeLine, activeEndLine, 'active'),
      lineHighlight(errorLine, errorLine, 'error'),
      EditorView.updateListener.of((u) => {
        if (!u.selectionSet || !u.view.hasFocus) return
        onCursorLine?.(u.state.doc.lineAt(u.state.selection.main.head).number)
      }),
    ],
    [activeLine, activeEndLine, errorLine, onCursorLine, language],
  )

  useEffect(() => {
    const view = viewRef.current
    if (!scrollToActive || !view || !activeLine || activeLine > view.state.doc.lines) return
    view.dispatch({ effects: EditorView.scrollIntoView(view.state.doc.line(activeLine).from, { y: 'nearest' }) })
  }, [activeLine, scrollToActive])

  return (
    <CodeMirror
      value={value}
      onChange={onChange}
      onCreateEditor={(v) => {
        viewRef.current = v
      }}
      extensions={extensions}
      theme={dark ? 'dark' : 'light'}
      height="100%"
      basicSetup={{ highlightActiveLine: false, foldGutter: false, autocompletion: false }}
      aria-label={label}
      className="h-full"
    />
  )
}
