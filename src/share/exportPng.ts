/**
 * DOM elementni PNG sifatida yuklab olish. html-to-image faqat kerak bo'lganda yuklanadi
 * (alohida chunk). `data-export-ignore` atributli elementlar rasmga tushmaydi.
 */
export async function exportPng(node: HTMLElement, filename: string): Promise<void> {
  const { toPng } = await import('html-to-image')
  const bg = getComputedStyle(document.body).backgroundColor || '#ffffff'
  const dataUrl = await toPng(node, {
    pixelRatio: 2,
    backgroundColor: bg,
    cacheBust: true,
    // ReactFlow boshqaruv tugmalari va shunga o'xshashlar rasmda kerak emas
    filter: (el) => !(el instanceof HTMLElement && (el.dataset.exportIgnore !== undefined || el.classList?.contains('react-flow__controls'))),
  })
  const a = document.createElement('a')
  a.href = dataUrl
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
}
