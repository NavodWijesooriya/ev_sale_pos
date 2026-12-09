export function printDocumentA4(element: HTMLElement) {
  element.classList.add("pdf-export")

  const maxHeightInPixels = (280 * 96) / 25.4
  const scale = Math.min(1, maxHeightInPixels / element.scrollHeight)
  element.style.zoom = String(scale)

  try {
    window.print()
  } finally {
    element.style.removeProperty("zoom")
    element.classList.remove("pdf-export")
  }
}

export async function downloadDocumentPdf(
  element: HTMLElement,
  filename: string,
  /** paginate: a document taller than one A4 page flows onto more pages instead of shrinking to fit one. */
  options: { paginate?: boolean } = {},
) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import("html2canvas"),
    import("jspdf"),
  ])

  const canvas = await html2canvas(element, {
    backgroundColor: "#ffffff",
    logging: false,
    scale: 2,
    useCORS: true,
    onclone: (clonedDocument) => {
      // 1. Remove stylesheets with modern oklch/lab definitions that crash html2canvas's parser
      const styles = Array.from(
        // A <style data-keep> holds a document's own plain CSS (the invoice), so it stays.
        clonedDocument.querySelectorAll("style:not([data-keep]), link[rel='stylesheet']")
      )
      styles.forEach((style) => {
        style.remove()
      })

      // 2. Clear root and body background/color variables
      if (clonedDocument.documentElement) {
        clonedDocument.documentElement.style.backgroundColor = "#ffffff"
        clonedDocument.documentElement.style.color = "#0f172a"
      }
      if (clonedDocument.body) {
        clonedDocument.body.style.backgroundColor = "#ffffff"
        clonedDocument.body.style.color = "#0f172a"
      }

      // 3. Mark the target pdf document
      clonedDocument
        .querySelector("[data-pdf-document]")
        ?.classList.add("pdf-export")
    },
  })

  if (!canvas.width || !canvas.height) {
    throw new Error("The document could not be rendered for PDF download.")
  }

  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  })
  const pageWidth = 210
  const pageHeight = 297
  // A4 is 1:1.414. A document up to ~12% taller still shrinks onto one page; a longer one is cut into pages.
  const fitsOnePage = canvas.height / canvas.width <= (pageHeight / pageWidth) * 1.12
  if (options.paginate && !fitsOnePage) {
    const pageCanvasHeight = Math.floor((canvas.width * pageHeight) / pageWidth)
    const marginMm = 0
    const totalPages = Math.ceil(canvas.height / pageCanvasHeight)
    for (let offset = 0, page = 0; offset < canvas.height; offset += pageCanvasHeight, page++) {
      const slice = document.createElement("canvas")
      slice.width = canvas.width
      slice.height = Math.min(pageCanvasHeight, canvas.height - offset)
      const context = slice.getContext("2d")
      if (!context) throw new Error("The document could not be rendered for PDF download.")
      context.fillStyle = "#ffffff"
      context.fillRect(0, 0, slice.width, slice.height)
      context.drawImage(canvas, 0, offset, canvas.width, slice.height, 0, 0, canvas.width, slice.height)
      if (page > 0) pdf.addPage()
      pdf.addImage(slice.toDataURL("image/jpeg", 0.98), "JPEG", marginMm, marginMm, pageWidth, (slice.height * pageWidth) / slice.width)
      // "Page x of y" only exists on a document of more than one page.
      pdf.setFontSize(8)
      pdf.setTextColor(120, 130, 145)
      pdf.text(`Page ${page + 1} of ${totalPages}`, pageWidth / 2, pageHeight - 4, { align: "center" })
    }
    pdf.save(`${filename}.pdf`)
    return
  }
  const scale = Math.min(
    pageWidth / canvas.width,
    pageHeight / canvas.height,
  )
  const imageWidth = canvas.width * scale
  const imageHeight = canvas.height * scale

  pdf.addImage(
    canvas.toDataURL("image/jpeg", 0.98),
    "JPEG",
    (pageWidth - imageWidth) / 2,
    (pageHeight - imageHeight) / 2,
    imageWidth,
    imageHeight,
  )
  pdf.save(`${filename}.pdf`)
}
