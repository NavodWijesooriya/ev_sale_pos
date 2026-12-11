import * as React from "react"

/**
 * Stylesheet of the classic bike sale invoice (the dealer's paper-invoice look). `data-keep` stops the PDF export
 * (html2canvas) from stripping it with the app's other stylesheets. Plain CSS only (no oklch / lab / color-mix).
 *
 * Print: @page A4 with margin 0 and the sheet's own padding, so a normal sale is exactly one page. The sheet is
 * measured just before printing (useClassicPrintFit): up to 10% too tall it is scaled down to fit; taller than that it
 * flows onto more pages using a second named page that carries the margins, with the summary + signatures kept together.
 */
export function ClassicInvoiceStyles() {
  return (
    <style data-keep="true">{`
.cl-page { box-sizing: border-box; min-height: 100vh; padding: 24px 16px; background: #e5e7eb; color: #111;
  font-family: Arial, Helvetica, sans-serif; }
.cl-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 16px; width: 100%; max-width: 210mm; margin: 0 auto 20px; }
.cl { box-sizing: border-box; width: 210mm; min-height: 297mm; margin: 0 auto; background: #ffffff; color: #111; position: relative;
  padding: 12mm 14mm 10mm; display: flex; flex-direction: column; box-shadow: 0 10px 40px rgba(0,0,0,0.12);
  font-family: Arial, Helvetica, sans-serif; font-size: 11px; line-height: 1.35; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.cl *, .cl *::before, .cl *::after { box-sizing: border-box; }
.cl p, .cl h1, .cl h2, .cl ul { margin: 0; padding: 0; }
.cl .num { white-space: nowrap; text-align: right; font-variant-numeric: tabular-nums; }

.cl .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
.cl .top img { height: 50px; max-width: 70mm; object-fit: contain; }
.cl .top .dealer { font-size: 18px; font-weight: 700; }
.cl .addr { text-align: right; font-size: 10.5px; line-height: 1.5; }
.cl .addr b { font-size: 11.5px; }

.cl .title { display: flex; justify-content: center; align-items: center; gap: 40px; margin: 5mm 0 4mm; }
.cl .title .box { background: #6b7280; color: #fff; font-size: 22px; font-weight: 700; padding: 6px 34px; letter-spacing: 1px; }
.cl .title .no { font-family: "Courier New", monospace; font-size: 20px; font-weight: 700; color: #374151; }

.cl .field { border: 1px solid #333; display: flex; font-size: 11px; }
.cl .field span { padding: 5px 8px; min-width: 110px; color: #333; }
.cl .field b { padding: 5px 8px; font-weight: 600; overflow-wrap: anywhere; }
.cl .date { width: 85mm; }

.cl .grid { display: grid; grid-template-columns: 1.3fr 1fr; gap: 10mm; margin-top: 4mm; align-items: start; }
.cl .stack .field { border-bottom: none; }
.cl .stack .field:last-child { border-bottom: 1px solid #333; }

.cl table { width: 100%; border-collapse: collapse; font-size: 10.5px; margin-top: 4mm; }
.cl th, .cl td { border: 1px solid #333; padding: 4px 6px; vertical-align: top; }
.cl th { font-weight: 600; background: #f3f4f6; text-align: center; }
.cl caption { border: 1px solid #333; border-bottom: none; padding: 5px; font-size: 11px; font-weight: 600; background: #e5e7eb; text-align: center; }
.cl td.c { text-align: center; }
.cl .mono { font-family: "Courier New", monospace; font-size: 10px; overflow-wrap: anywhere; }
.cl .sub { font-size: 9px; color: #444; margin-top: 2px; }
.cl .totrow td { font-weight: 700; }
.cl tr { break-inside: avoid; page-break-inside: avoid; }

.cl .two { display: grid; grid-template-columns: 1fr 1.25fr; gap: 8mm; margin-top: 4mm; align-items: start; }
.cl .two.solo, .cl .two.free-only { grid-template-columns: 1fr; }
.cl .free { border: 1px solid #333; font-size: 10.5px; }
.cl .free .h { background: #e5e7eb; padding: 5px 8px; font-weight: 600; border-bottom: 1px solid #333; }
.cl .free ul { list-style: none; padding: 6px 8px; display: grid; grid-template-columns: 1fr 1fr; gap: 0 10px; }
.cl .free li { padding: 2px 0; }
.cl .free li::before { content: "\\2713 "; color: #15803d; font-weight: 700; }

.cl .end { margin-top: 4mm; flex: 1; display: flex; flex-direction: column; break-inside: avoid; page-break-inside: avoid; }
.cl .summary { margin-left: auto; width: 95mm; border: 1px solid #333; font-size: 11px; }
.cl .summary > div { display: flex; justify-content: space-between; gap: 8px; padding: 5px 8px; border-bottom: 1px solid #d1d5db; }
.cl .summary > div:last-child { border-bottom: none; }
.cl .summary .grand { background: #374151; color: #fff; font-weight: 700; font-size: 13px; }
.cl .summary .owing { font-weight: 700; }

.cl .terms { margin-top: 4mm; font-size: 10px; line-height: 1.5; }
.cl .terms li { margin: 0 0 4px 14px; }

.cl .sign { display: flex; justify-content: space-between; margin-top: auto; padding-top: 8mm; font-size: 11px; }
.cl .sign div { width: 70mm; text-align: center; border-top: 1px dotted #333; padding-top: 5px; }
.cl .foot { text-align: center; font-size: 8px; color: #9ca3af; margin-top: 4mm; }

.cl-watermark { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; z-index: 20; }
.cl-watermark div { transform: rotate(-30deg); color: rgba(220,38,38,0.5); font-size: 110px; font-weight: 800; letter-spacing: 8px; border: 9px solid rgba(220,38,38,0.5); border-radius: 16px; padding: 4px 26px; }

/* html2canvas draws text a few px low: shift the padding up in the PDF export only */
.cl.pdf-export th, .cl.pdf-export td { line-height: 13px; padding: 2px 6px 6px; }
.cl.pdf-export caption { line-height: 13px; padding: 3px 5px 7px; }
.cl.pdf-export .field span, .cl.pdf-export .field b { line-height: 13px; padding: 3px 8px 7px; }
.cl.pdf-export .title .box { line-height: 26px; padding: 2px 34px 10px; }
.cl.pdf-export .free .h { line-height: 13px; padding: 3px 8px 7px; }
.cl.pdf-export .free li { line-height: 13px; padding: 1px 0 3px; }
.cl.pdf-export .summary > div { line-height: 14px; padding: 3px 8px 7px; }
.cl.pdf-export .sub { line-height: 11px; }

@media print {
  @page { size: A4; margin: 0; }
  @page cl-multi {
    size: A4;
    margin: 12mm 14mm 14mm 14mm;
    @bottom-center { content: "Page " counter(page) " of " counter(pages); font-size: 9px; color: #6b7280; }
  }
  html, body { height: auto !important; min-height: 0 !important; margin: 0 !important; overflow: visible !important; background: #ffffff !important; }
  .cl-page, .cl-page * { visibility: visible !important; }
  .cl-page { padding: 0 !important; margin: 0 !important; width: auto !important; min-height: 0 !important; height: auto !important; overflow: visible !important; background: #ffffff !important; }
  .cl-toolbar { display: none !important; }
  .cl { margin: 0 !important; box-shadow: none !important; min-height: 296mm; }
  .cl.cl-multi { width: 100% !important; min-height: 0 !important; padding: 0 !important; }
  .cl, .cl * { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
}
`}</style>
  )
}

/**
 * Keeps the classic invoice on one printed page. Just before the browser prints it measures the sheet at A4 width: up
 * to 10% too tall it is scaled down to fit; taller still, it flows onto more pages (page numbers in the margin).
 */
export function useClassicPrintFit(ref: React.RefObject<HTMLElement | null>) {
  React.useEffect(() => {
    const MM = 96 / 25.4
    const reset = (el: HTMLElement) => {
      el.classList.remove("cl-multi")
      el.style.removeProperty("zoom")
      el.style.removeProperty("width")
      el.style.removeProperty("min-height")
      document.body.style.removeProperty("page")
    }
    const onBefore = () => {
      const el = ref.current
      if (!el) return
      reset(el)
      el.style.width = "210mm"
      el.style.minHeight = "0"
      const height = el.scrollHeight
      el.style.removeProperty("min-height")
      el.style.removeProperty("width")
      const avail = 296 * MM - 2
      if (height <= avail) return
      const scale = avail / height
      if (scale >= 0.9) {
        el.style.zoom = String(scale)
        el.style.width = `${(210 / scale).toFixed(2)}mm`
        el.style.minHeight = `${(296 / scale).toFixed(2)}mm`
      } else {
        el.classList.add("cl-multi")
        document.body.style.setProperty("page", "cl-multi")
      }
    }
    const onAfter = () => {
      if (ref.current) reset(ref.current)
    }
    window.addEventListener("beforeprint", onBefore)
    window.addEventListener("afterprint", onAfter)
    return () => {
      window.removeEventListener("beforeprint", onBefore)
      window.removeEventListener("afterprint", onAfter)
    }
  }, [ref])
}
