import type { ReactNode } from "react"

/** Every page under /reports prints on its own: the print stylesheet shows only this block, on A4 landscape. */
export default function ReportsLayout({ children }: { children: ReactNode }) {
  return <div className="report-print-root w-full space-y-6">{children}</div>
}
