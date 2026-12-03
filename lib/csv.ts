/**
 * CSV export helpers shared by every report.
 *
 * - RFC 4180 quoting (commas, quotes and line breaks inside values stay in their cell)
 * - UTF-8 BOM so Excel opens Sinhala / Tamil text and the Rs. sign correctly
 * - spreadsheet formula-injection guard for text cells (=, +, -, @ at the start)
 * - downloads through a Blob, not a data: URL, so a "#" in a value cannot truncate the file
 */

export type CsvCell = string | number | boolean | null | undefined

function cellToText(value: CsvCell): string {
  if (value === null || value === undefined) return ""
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : ""
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE"
  // Text starting with a formula character would be executed by Excel / Sheets: defuse it.
  const guarded = /^[\t\r ]*[=+\-@]/.test(value) ? `'${value}` : value
  return `"${guarded.replaceAll('"', '""')}"`
}

/** Builds CSV text (with BOM and CRLF line endings) from rows of cells. */
export function toCsv(rows: ReadonlyArray<ReadonlyArray<CsvCell>>): string {
  return `﻿${rows.map((row) => row.map(cellToText).join(",")).join("\r\n")}`
}

/** Triggers a browser download of the rows as a .csv file. */
export function downloadCsv(filename: string, rows: ReadonlyArray<ReadonlyArray<CsvCell>>) {
  const blob = new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8;" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename.endsWith(".csv") ? filename : `${filename}.csv`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

/** Parses CSV text (quoted cells, commas and line breaks inside quotes, UTF-8 BOM) into rows of strings. */
export function parseCsv(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, "")
  const rows: string[][] = []
  let row: string[] = []
  let cell = ""
  let quoted = false
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"'
          i++
        } else quoted = false
      } else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ",") {
      row.push(cell)
      cell = ""
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") i++
      row.push(cell)
      cell = ""
      if (row.some((c) => c.trim() !== "")) rows.push(row)
      row = []
    } else cell += ch
  }
  row.push(cell)
  if (row.some((c) => c.trim() !== "")) rows.push(row)
  return rows
}
