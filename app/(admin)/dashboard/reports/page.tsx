import Link from "next/link"
import { redirect } from "next/navigation"
import {
  AlertTriangle, ArrowRight, BarChart3, Bike, Boxes, CalendarDays, ClipboardCheck, ClipboardList, Coins, FileCheck, FileText, Hourglass,
  Landmark, Package, PackageCheck, Percent, Receipt, ScrollText, ShieldCheck, TrendingUp, Truck, Users, Wallet, Wrench,
  type LucideIcon,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { getAuthSession } from "@/lib/auth"
import { hasPermission } from "@/lib/permissions"
import { LEGACY_REPORT_TABS, visibleReportGroups, type ReportIcon } from "@/lib/reports-catalog"

export const instant = false

export const metadata = {
  title: "Reports | Ev Sale Pos",
  description: "Every report in one place, grouped by category",
}

const ICONS: Record<ReportIcon, LucideIcon> = {
  overview: BarChart3, calendar: CalendarDays, bike: Bike, staff: Users, parts: Package, stock: Boxes, aging: Hourglass, grn: ClipboardList,
  low: AlertTriangle, receivable: Wallet, advance: Coins, bank: Landmark, payable: Truck, cheque: Receipt, vendor: PackageCheck,
  document: FileText, rmv: FileCheck, handover: ClipboardCheck, commission: Percent, service: Wrench, tool: Wrench, income: TrendingUp,
  expense: Receipt, profit: TrendingUp, audit: ScrollText,
}

export default async function ReportsHubPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/reports")
  if (!hasPermission(session.user, "VIEW_REPORTS")) redirect("/dashboard")

  // Old tabbed page: /dashboard/reports?tab=… now opens the report that tab became.
  const { tab } = await searchParams
  if (tab && Object.prototype.hasOwnProperty.call(LEGACY_REPORT_TABS, tab)) redirect(LEGACY_REPORT_TABS[tab])

  const groups = visibleReportGroups(session.user)

  return (
    <div className="space-y-8">
      <header className="border-b pb-5">
        <h1 className="text-2xl font-semibold tracking-tight">Reports</h1>
        <p className="mt-1 text-sm text-muted-foreground">Pick a report. Each one has its own date range and branch filter, and can be exported to CSV or printed.</p>
      </header>
      {groups.length === 0 && <p className="text-sm text-muted-foreground">No reports are available for your account.</p>}
      {groups.map((group) => (
        <section key={group.category} aria-labelledby={`cat-${group.category}`} className="space-y-3" data-testid={`report-category-${group.category}`}>
          <h2 id={`cat-${group.category}`} className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            {group.category}
            {group.cards.every((c) => c.ownerOnly) && (
              <Badge variant="outline" className="gap-1 text-[10px] normal-case"><ShieldCheck className="size-3" /> Owner only</Badge>
            )}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {group.cards.map((card) => {
              const Icon = ICONS[card.icon]
              return (
                <Link key={card.id} href={card.href} data-testid={`report-card-${card.id}`} className="group block">
                  <Card className="h-full transition-colors group-hover:border-primary/40 group-hover:bg-muted/30">
                    <CardContent className="flex items-start gap-3 p-4">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <Icon className="size-4.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-medium leading-tight">{card.title}</p>
                        <p className="mt-1 text-sm text-muted-foreground">{card.description}</p>
                      </div>
                      <ArrowRight className="mt-1 size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                    </CardContent>
                  </Card>
                </Link>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
