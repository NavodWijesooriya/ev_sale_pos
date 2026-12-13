import Link from "next/link"
import { redirect } from "next/navigation"
import { getFreeServicesReport, type FreeServicesReport } from "@/app/actions/free-services-report"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { getAuthSession } from "@/lib/auth"
import { hasPermission } from "@/lib/permissions"

export const instant = false

export const metadata = { title: "Free services | Ev Sale Pos" }

const fmt = (iso: string) => new Date(iso).toLocaleDateString("en-LK", { year: "numeric", month: "short", day: "numeric" })

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border p-4">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-bold">{value}</p>
    </div>
  )
}

function Breakdown({ title, rows }: { title: string; rows: FreeServicesReport["byBranch"] }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">{title}</CardTitle></CardHeader>
      <CardContent>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-muted-foreground"><th className="py-1">Name</th><th className="text-right">Bikes</th><th className="text-right">Issued</th><th className="text-right">Used</th><th className="text-right">Remaining</th></tr></thead>
          <tbody>
            {rows.length === 0 ? <tr><td colSpan={5} className="py-3 text-muted-foreground">No data yet.</td></tr> : rows.map((r) => (
              <tr key={r.name} className="border-t"><td className="py-1">{r.name}</td><td className="text-right">{r.bikes}</td><td className="text-right">{r.issued}</td><td className="text-right">{r.used}</td><td className="text-right">{r.remaining}</td></tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  )
}

export default async function FreeServicesReportPage() {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/reports/free-services")
  if (!hasPermission(session.user, "VIEW_REPORTS")) redirect("/dashboard")
  const report = await getFreeServicesReport()

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">Free services</h1>
        <p className="text-sm text-muted-foreground">Free services given with bike sales, how many were used, and what is still left. Expired balances are not counted as remaining.</p>
      </header>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Bikes with free services" value={report.bikes} />
        <Stat label="Issued" value={report.issued} />
        <Stat label="Used" value={report.used} />
        <Stat label="Remaining" value={report.remaining} />
        <Stat label="Bikes expiring in 30 days" value={report.expiring30Bikes} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Breakdown title="By branch" rows={report.byBranch} />
        <Breakdown title="By model" rows={report.byModel} />
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Expiring in the next 30 days</CardTitle>
          <CardDescription>{report.expiring30Remaining} free service(s) across {report.expiring30Bikes} bike(s) will lapse.</CardDescription>
        </CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-muted-foreground"><th className="py-1">Bike</th><th>Customer</th><th>Branch</th><th className="text-right">Remaining</th><th className="text-right">Expires</th></tr></thead>
            <tbody>
              {report.expiring.length === 0 ? <tr><td colSpan={5} className="py-3 text-muted-foreground">Nothing expires in the next 30 days.</td></tr> : report.expiring.map((r) => (
                <tr key={r.vehicleId} className="border-t">
                  <td className="py-1"><Link className="hover:underline" href={`/dashboard/bikes/${r.vehicleId}`}>{r.model} <span className="font-mono text-xs text-muted-foreground">{r.chassisNumber}</span></Link></td>
                  <td>{r.customer}</td><td>{r.branch}</td><td className="text-right">{r.remaining}</td><td className="text-right">{fmt(r.expiresAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  )
}
