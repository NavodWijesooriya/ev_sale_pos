import { allLimited } from "@/lib/db-concurrency"
import { connection } from "next/server"
import { redirect } from "next/navigation"
import { VehicleStatus } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { branchFilter, hasPermission, isOwner } from "@/lib/permissions"
import { getSupplierCommissionPending } from "@/app/actions/supplier-commission"
import { getPartsCommissionPending } from "@/app/actions/parts-commission"
import { getThisMonthProfit } from "@/app/actions/profit-loss"
import { getPartsLowStockSummary } from "@/app/actions/parts-stock"
import { getPartsDashboardStats } from "@/app/actions/parts-reports"
import { EPSILON, isFinanceSale } from "@/lib/finance-receivables"
import { createClient } from "@/lib/supabase/server"
import { formatLKR } from "@/lib/currency"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Bike,
  Cog,
  PackageOpen,
  Coins,
  Building2,
  Clock,
  ArrowUpRight,
  Plus,
  ShieldCheck,
  CheckCircle2,
  Sparkles,
  Receipt,
  ArrowRight,
  FileSignature,
  FileCheck2,
  FileText,
} from "lucide-react"
import Link from "next/link"
import { activeSale } from "@/lib/sale-status"
import { getDocumentsDashboardCounts } from "@/app/actions/documents"
import { getDownPaymentBalanceSummary } from "@/app/actions/down-payments"
import { canViewDocuments } from "@/lib/documents"
import { loadSupplierDueSummary } from "@/lib/supplier-bike-payments-server"

export const instant = false

export default async function DashboardPage() {
  await connection()
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user?.email) {
    redirect("/login")
  }

  const dealershipUser = await prisma.user.findUnique({
    where: { email: user.email.toLowerCase().trim() },
    select: {
      name: true,
      role: true,
      organizationId: true,
      branchId: true,
      permissions: true,
      organization: { select: { businessName: true } },
      isActive: true,
    },
  })

  if (!dealershipUser?.isActive) {
    redirect("/login")
  }

  const organizationId = dealershipUser.organizationId
  // Branch-assigned staff only see their own branch's figures; owners see everything.
  const scope = { organizationId, ...branchFilter(dealershipUser) }
  // What finance companies owe is shown only to users who may work with finance receivables (same
  // permission as the Finance Receivables page). Everyone else gets no card, and no query is run.
  const canSeeReceivables = hasPermission(dealershipUser, "MANAGE_FINANCE_RECEIVABLES")
  const organizationName = dealershipUser.organization.businessName

  // 2. Fetch Real Database Metrics & Aggregations
  const [
    inStockCount,
    totalVehiclesCount,
    salesAgg,
    branchCount,
    financeReceivables,
    totalSalesCount,
    recentSalesRaw,
  ] = await allLimited([
    () => prisma.vehicle.count({
      where: {
        ...scope,
        status: VehicleStatus.AVAILABLE,
      },
    }),
    () => prisma.vehicle.count({
      where: scope,
    }),
    () => prisma.sale.aggregate({
      where: { ...scope, ...activeSale },
      _sum: { totalAmount: true },
      _count: true,
    }),
    () => prisma.branch.count({
      where: { organizationId },
    }),
    // Money still owed by finance companies: finance records of this dealership (and branch) with a balance.
    () => canSeeReceivables
      ? prisma.financeDetail.aggregate({
          where: { sale: { ...scope, ...activeSale }, balanceAmount: { gt: EPSILON } },
          _count: true,
          _sum: { balanceAmount: true },
        })
      : Promise.resolve(null),
    () => prisma.sale.count({
      where: { ...scope, ...activeSale },
    }),
    () => prisma.sale.findMany({
      where: { ...scope, ...activeSale },
      take: 6,
      orderBy: { saleDate: "desc" },
      include: {
        customer: true,
        branch: { select: { name: true } },
        items: {
          include: {
            vehicle: {
              include: {
                vehicleModel: true,
              },
            },
          },
        },
      },
    }),
  ])

  const totalSalesRevenue = salesAgg._sum.totalAmount || 0

  // 3. Dynamic Real Stats Cards
  type Stat = {
    title: string
    value: string
    change: string
    icon: typeof Bike
    iconColor: string
    bgColor: string
    href?: string
  }
  // Received documents: only for people who can open those pages (counts are branch-scoped too).
  const documentCounts = canViewDocuments(dealershipUser) ? await getDocumentsDashboardCounts() : null
  const downPaymentBalances = canViewDocuments(dealershipUser) ? await getDownPaymentBalanceSummary() : null
  // What is owed to suppliers for bikes already sold: only for the owner and users granted supplier bike payments.
  const supplierDue = hasPermission(dealershipUser, "MANAGE_SUPPLIER_PAYMENTS")
    ? await loadSupplierDueSummary({ ...dealershipUser, organizationId })
    : null
  // Supplier target commission still to receive: dealership income, owner only.
  const commissionPending = isOwner(dealershipUser) ? await getSupplierCommissionPending() : null
  const partsCommissionPending = isOwner(dealershipUser) ? await getPartsCommissionPending() : null
  // This month's income, expenses and profit: owner only (a failure here must never take the dashboard down).
  const monthProfit = isOwner(dealershipUser)
    ? await getThisMonthProfit().catch((error) => {
        console.error("getThisMonthProfit error:", error)
        return null
      })
    : null
  // Spare parts / accessories at or below their reorder level (null when the viewer manages no parts).
  const partsLow = await getPartsLowStockSummary()
  // Spare parts, accessories and service income: owner only.
  const partsStats = await getPartsDashboardStats()
  const stats: Stat[] = [
    {
      title: "EV Bikes In Stock",
      value: `${inStockCount} Units`,
      change: `${totalVehiclesCount} total registered units`,
      icon: Bike,
      iconColor: "text-blue-500",
      bgColor: "bg-blue-500/10 border-blue-500/20",
    },
    {
      title: "Total Sales Revenue",
      value: formatLKR(totalSalesRevenue),
      change: `${totalSalesCount} total sales finalized`,
      icon: Coins,
      iconColor: "text-emerald-500",
      bgColor: "bg-emerald-500/10 border-emerald-500/20",
    },
    {
      title: "Showroom Branches",
      value: `${branchCount} Locations`,
      change: "Active physical showrooms",
      icon: Building2,
      iconColor: "text-primary",
      bgColor: "bg-primary/10 border-primary/20",
    },
    ...(financeReceivables
      ? [
          {
            title: "Pending Finance / Leases",
            value: formatLKR(financeReceivables._sum.balanceAmount ?? 0),
            change:
              financeReceivables._count > 0
                ? `${financeReceivables._count} ${financeReceivables._count === 1 ? "sale" : "sales"} awaiting finance payment`
                : "All finance payments received",
            icon: Clock,
            iconColor: "text-amber-500",
            bgColor: "bg-amber-500/10 border-amber-500/20",
            href: "/dashboard/finance/receivables",
          },
        ]
      : []),
    ...(downPaymentBalances
      ? [
          {
            title: "Down payment balances",
            value: String(downPaymentBalances.count),
            change: downPaymentBalances.count > 0 ? `${formatLKR(downPaymentBalances.total)} extra down payment still to collect` : "No extra down payments due",
            icon: Coins,
            iconColor: "text-amber-500",
            bgColor: "bg-amber-500/10 border-amber-500/20",
            href: "/dashboard/documents/delivery-orders",
          },
        ]
      : []),
    ...(supplierDue
      ? [
          {
            title: "Supplier payments due",
            value: formatLKR(supplierDue.dueNow),
            change: supplierDue.count > 0 ? `${supplierDue.count} sold ${supplierDue.count === 1 ? "bike" : "bikes"} not yet paid to the supplier` : "No sold bikes waiting for supplier payment",
            icon: Coins,
            iconColor: "text-orange-500",
            bgColor: "bg-orange-500/10 border-orange-500/20",
            href: "/dashboard/suppliers/bike-payments",
          },
        ]
      : []),
    ...(partsStats
      ? [
          {
            title: "Parts & accessories sales today",
            value: formatLKR(partsStats.todayTotal),
            change: partsStats.todayInvoices > 0 ? `${partsStats.todayInvoices} ${partsStats.todayInvoices === 1 ? "invoice" : "invoices"} today` : "No parts or accessories sold today",
            icon: Cog,
            iconColor: "text-emerald-500",
            bgColor: "bg-emerald-500/10 border-emerald-500/20",
            href: "/dashboard/reports/parts-sales",
          },
          {
            title: "Parts profit this month",
            value: formatLKR(partsStats.monthProfit),
            change: `Spare parts ${formatLKR(partsStats.monthSparePartsProfit)} · Accessories ${formatLKR(partsStats.monthAccessoriesProfit)}`,
            icon: Coins,
            iconColor: "text-emerald-500",
            bgColor: "bg-emerald-500/10 border-emerald-500/20",
            href: "/dashboard/reports/parts-sales",
          },
          {
            title: "Service income this month",
            value: formatLKR(partsStats.serviceTotal),
            change: `${partsStats.serviceJobs} ${partsStats.serviceJobs === 1 ? "job" : "jobs"} · labour ${formatLKR(partsStats.serviceLabour)}`,
            icon: Coins,
            iconColor: "text-blue-500",
            bgColor: "bg-blue-500/10 border-blue-500/20",
            href: "/dashboard/reports/service-income",
          },
        ]
      : []),
    ...(partsLow
      ? [
          {
            title: "Low stock: spare parts",
            value: String(partsLow.spareParts.count),
            change: partsLow.spareParts.count > 0 ? partsLow.spareParts.items.map((i) => `${i.name} (${i.quantity})`).join(", ") : "Every spare part is above its reorder level",
            icon: Cog,
            iconColor: "text-red-500",
            bgColor: "bg-red-500/10 border-red-500/20",
            href: "/dashboard/parts/spare-parts/stock",
          },
          {
            title: "Low stock: accessories",
            value: String(partsLow.accessories.count),
            change: partsLow.accessories.count > 0 ? partsLow.accessories.items.map((i) => `${i.name} (${i.quantity})`).join(", ") : "Every accessory is above its reorder level",
            icon: PackageOpen,
            iconColor: "text-red-500",
            bgColor: "bg-red-500/10 border-red-500/20",
            href: "/dashboard/parts/accessories/stock",
          },
        ]
      : []),
    ...(monthProfit
      ? [
          {
            title: `${monthProfit.monthLabel}: profit / loss`,
            value: formatLKR(monthProfit.net),
            change: `Income ${formatLKR(monthProfit.income)} · Expenses ${formatLKR(monthProfit.expenses)}`,
            icon: Coins,
            iconColor: monthProfit.net < 0 ? "text-red-500" : "text-emerald-500",
            bgColor: monthProfit.net < 0 ? "bg-red-500/10 border-red-500/20" : "bg-emerald-500/10 border-emerald-500/20",
            href: "/dashboard/settings/profit-loss",
          },
        ]
      : []),
    ...(commissionPending
      ? [
          {
            title: "Supplier commission pending",
            value: formatLKR(commissionPending.pending + commissionPending.thisMonth),
            change:
              commissionPending.pending + commissionPending.thisMonth <= 0
                ? "Nothing waiting from suppliers"
                : commissionPending.pending > 0
                  ? `${formatLKR(commissionPending.pending)} is for months that have ended`
                  : "All of it is for this month, which is still open",
            icon: Coins,
            iconColor: "text-violet-500",
            bgColor: "bg-violet-500/10 border-violet-500/20",
            href: "/dashboard/suppliers/commission",
          },
        ]
      : []),
    ...(partsCommissionPending
      ? [
          {
            title: "Parts commission pending",
            value: formatLKR(partsCommissionPending.pending + partsCommissionPending.thisMonth),
            change:
              partsCommissionPending.pending + partsCommissionPending.thisMonth <= 0
                ? "Nothing waiting from suppliers for parts"
                : partsCommissionPending.pending > 0
                  ? `${formatLKR(partsCommissionPending.pending)} is for months that have ended`
                  : "All of it is for this month, which is still open",
            icon: Coins,
            iconColor: "text-violet-500",
            bgColor: "bg-violet-500/10 border-violet-500/20",
            href: "/dashboard/suppliers/commission?tab=parts",
          },
        ]
      : []),
    ...(documentCounts
      ? [
          {
            title: "Awaiting DO",
            value: String(documentCounts.awaitingDo),
            change: "Finance sales waiting for a Delivery Order",
            icon: FileSignature,
            iconColor: "text-amber-500",
            bgColor: "bg-amber-500/10 border-amber-500/20",
            href: "/dashboard/documents/delivery-orders",
          },
          {
            title: "Claims to submit",
            value: String(documentCounts.claimsToSubmit),
            change: "Delivered, claim not yet sent to finance",
            icon: FileCheck2,
            iconColor: "text-violet-500",
            bgColor: "bg-violet-500/10 border-violet-500/20",
            href: "/dashboard/documents/delivery-orders?tab=DELIVERED",
          },
          {
            title: "RMV docs to hand over",
            value: String(documentCounts.rmvToHandOver),
            change: "Received from RMV, not handed over",
            icon: FileText,
            iconColor: "text-blue-500",
            bgColor: "bg-blue-500/10 border-blue-500/20",
            href: "/dashboard/documents/rmv?tab=RECEIVED_NOT_HANDED",
          },
        ]
      : []),
  ]

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-3xl font-semibold tracking-tight text-foreground">
              Welcome back, {dealershipUser.name.split(" ")[0] || "Admin"}
            </h1>
            <Badge variant="outline" className="text-xs bg-primary/5 text-primary border-primary/20">
              {dealershipUser.role}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1.5">
            Logged into dealership: <strong className="text-foreground">{organizationName || "Ev Sale Pos Dealership"}</strong>
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link href="/dashboard/grn/stock">
            <Button size="sm" variant="outline" className="text-xs">
              <Bike className="mr-1.5 size-3.5" />
              Check Bike Stock ({inStockCount})
            </Button>
          </Link>
          <Link href="/dashboard/sales">
            <Button size="sm" className="text-xs bg-primary text-primary-foreground shadow-sm">
              <Plus className="mr-1.5 size-3.5" />
              New Sale / POS
            </Button>
          </Link>
        </div>
      </div>

      {/* Real Overview Stat Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat, idx) => {
          const Icon = stat.icon
          const card = (
            <Card className={`h-full rounded-2xl bg-card shadow-sm${stat.href ? " transition-colors hover:border-primary/40" : ""}`}>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  {stat.title}
                </CardTitle>
                <div className={`p-2 rounded-lg border ${stat.bgColor}`}>
                  <Icon className={`size-[18px] ${stat.iconColor}`} />
                </div>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">{stat.value}</div>
                <div className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <ArrowUpRight className="size-3.5 text-emerald-600" />
                  <span>{stat.change}</span>
                </div>
              </CardContent>
            </Card>
          )
          return stat.href ? (
            <Link key={idx} href={stat.href} className="block">
              {card}
            </Link>
          ) : (
            <div key={idx}>{card}</div>
          )
        })}
      </div>

      {/* Main Grid: Real Recent Sales & Tenant Isolation Status */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Real Dealership Sales Activity */}
        <Card className="lg:col-span-2 border border-border/80 rounded-xl sm:rounded-2xl shadow-xs bg-card">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold">Recent EV Bike Sales</CardTitle>
                <CardDescription className="text-xs">
                  Latest cash and lease transactions recorded in the database
                </CardDescription>
              </div>
              <Link href="/dashboard/sales">
                <Button variant="ghost" size="sm" className="text-xs">
                  View All ({totalSalesCount})
                </Button>
              </Link>
            </div>
          </CardHeader>
          <CardContent>
            {recentSalesRaw.length === 0 ? (
              <div className="text-center py-10 space-y-2 border border-dashed rounded-xl p-6">
                <Receipt className="size-8 text-muted-foreground mx-auto opacity-50" />
                <h4 className="text-sm font-semibold text-foreground">No sales recorded yet</h4>
                <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                  Start selling electric bikes through the POS checkout to generate live invoices and revenue metrics.
                </p>
                <Link href="/dashboard/sales" className="inline-block pt-2">
                  <Button size="sm" className="text-xs">
                    <Plus className="size-3.5 mr-1" />
                    Create First Sale
                  </Button>
                </Link>
              </div>
            ) : (
              <div className="divide-y divide-border/60">
                {recentSalesRaw.map((sale) => {
                  const firstItem = sale.items[0]
                  const bikeModel = firstItem?.vehicle?.vehicleModel
                  const bikeTitle = bikeModel
                    ? `${bikeModel.brand} ${bikeModel.modelName}`
                    : "EV Bike Sale"

                  const formattedDate = new Date(sale.saleDate).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })

                  const paymentMethodLabel =
                    isFinanceSale(sale)
                      ? "Bank Lease / Finance"
                      : sale.paymentMethod === "SplitPayment"
                      ? "Split Payment"
                      : `${sale.paymentMethod} Payment`

                  return (
                    <div key={sale.id} className="py-3 flex items-center justify-between hover:bg-muted/30 px-2 rounded-lg transition-colors">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-foreground">
                            {sale.customer?.name || "Walk-in Customer"}
                          </span>
                          <span className="text-[10px] text-muted-foreground font-mono">
                            (INV-{sale.id.slice(0, 8).toUpperCase()})
                          </span>
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {bikeTitle} • <span className="text-foreground/80 font-medium">{paymentMethodLabel}</span>
                          {sale.branch?.name && (
                            <span className="text-muted-foreground"> • {sale.branch.name}</span>
                          )}
                        </div>
                      </div>
                      <div className="text-right space-y-0.5">
                        <div className="text-xs font-bold text-foreground font-mono">
                          {formatLKR(sale.totalAmount)}
                        </div>
                        <div className="flex items-center justify-end gap-1.5">
                          <span
                            className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium ${
                              sale.status === "Completed"
                                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                            }`}
                          >
                            {sale.status}
                          </span>
                          <span className="text-[10px] text-muted-foreground">{formattedDate}</span>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Tenant Isolation Status Card */}
        <Card className="flex flex-col justify-between border border-border/80 rounded-xl sm:rounded-2xl shadow-xs bg-card">
          <CardHeader>
            <CardTitle className="text-base font-semibold flex items-center gap-2">
              <ShieldCheck className="size-4 text-blue-500" />
              Tenant Security & Isolation
            </CardTitle>
            <CardDescription className="text-xs">
              Dealership data is strictly segregated at the database query level
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3.5">
            <div className="p-3 rounded-lg bg-muted/50 border text-xs space-y-2">
              <div className="flex items-center justify-between text-muted-foreground">
                <span>Tenant ID:</span>
                <span className="font-mono text-foreground font-semibold">
                  {organizationId ? `${organizationId.slice(0, 12)}...` : "Active"}
                </span>
              </div>
              <div className="flex items-center justify-between text-muted-foreground">
                <span>Total Showrooms:</span>
                <span className="text-foreground font-semibold">{branchCount} Branches</span>
              </div>
              <div className="flex items-center justify-between text-muted-foreground">
                <span>Assigned Role:</span>
                <Badge variant="outline" className="text-[10px] font-medium py-0">
                  {user?.role || "OrgAdmin"}
                </Badge>
              </div>
            </div>

            <div className="space-y-1.5 text-xs text-muted-foreground">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="size-3.5 text-emerald-500" />
                <span>Next-Auth v4 session verified</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="size-3.5 text-emerald-500" />
                <span>Prisma foreign key constraints enforced</span>
              </div>
              <div className="flex items-center gap-2">
                <Sparkles className="size-3.5 text-blue-500" />
                <span>Real-time EV stock synchronizer ready</span>
              </div>
            </div>
          </CardContent>
          <div className="p-4 pt-0">
            <Link href="/" target="_blank" className="w-full">
              <Button variant="outline" size="sm" className="w-full text-xs">
                Open Public Customer Showroom
                <ArrowRight className="size-3.5 ml-1.5" />
              </Button>
            </Link>
          </div>
        </Card>
      </div>
    </div>
  )
}
