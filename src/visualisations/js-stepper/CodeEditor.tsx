import { javascript } from '@codemirror/lang-javascript'
import { Decoration, EditorView } from '@codemirror/view'
import CodeMirror from '@uiw/react-codemirror'
import { useMemo } from 'react'
import { useUiStore } from '@/store/uiStore'

/** Joriy (yoki xato) qatorni belgilovchi extension. */
function lineHighlight(line: number | null, tone: 'active' | 'error') {
  return EditorView.decorations.of((view) => {
    if (!line || line < 1 || line > view.state.doc.lines) return Decoration.none
    const from = view.state.doc.line(line).from
    return Decoration.set([Decoration.line({ class: tone === 'error' ? 'cm-stepper-error' : 'cm-stepper-active' }).range(from)])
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
  errorLine,
}: {
  value: string
  onChange: (v: string) => void
  activeLine: number | null
  errorLine: number | null
}) {
  const dark = useUiStore((s) => s.theme === 'dark')
  const extensions = useMemo(
    () => [javascript(), theme, lineHighlight(activeLine, 'active'), lineHighlight(errorLine, 'error')],
    [activeLine, errorLine],
  )
  return (
    <CodeMirror
      value={value}
      onChange={onChange}
      extensions={extensions}
      theme={dark ? 'dark' : 'light'}
      height="100%"
      basicSetup={{ highlightActiveLine: false, foldGutter: false, autocompletion: false }}
      aria-label="JavaScript kodi"
      className="h-full"
    />
  )
}
