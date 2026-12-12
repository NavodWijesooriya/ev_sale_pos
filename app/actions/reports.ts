"use server"

import { activeSale } from "@/lib/sale-status"
import { prisma } from "@/lib/prisma"
import { getAuthSession } from "@/lib/auth"
import { batchVehicleWhere } from "@/lib/batch"
import { branchFilter, hasPermission, isOwner } from "@/lib/permissions"
import { summarizePartsSales, type PartsSalesSummary } from "@/lib/parts-report-server"
import { VehicleStatus } from "@prisma/client"
import {
  colomboDayRange,
  colomboParts,
  daysInMonth,
  monthLabel,
  parseDateKey,
  parseMonthKey,
} from "@/lib/dates"

/**
 * Ensures session authentication and extracts organizationId.
 * Reports expose margins and purchase costs, so only management roles may run them
 * (server actions are callable directly, hiding the nav link is not enough).
 */
async function requireAuthOrg() {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) {
    throw new Error("Unauthorized. Please log in to your dealership portal.")
  }
  if (!hasPermission(session.user, "VIEW_REPORTS")) {
    throw new Error("You do not have permission to view reports.")
  }
  return {
    organizationId: session.user.organizationId,
    user: session.user,
  }
}

// ==========================================
// Backward-compatible getAnalyticsData
// ==========================================
export interface AnalyticsFilterParams {
  startDate?: string
  endDate?: string
  preset?: string
}

export interface AnalyticsData {
  dateRange: {
    startDate: string
    endDate: string
    preset?: string
  }
  kpis: {
    totalRevenue: number
    totalVehiclesSold: number
    currentAvailableStock: number
    totalServicesCompleted: number
    averageDealSize: number
    totalServiceRevenue: number
  }
  revenueOverTime: {
    date: string
    displayDate: string
    revenue: number
    units: number
    services: number
  }[]
  salesByModel: {
    name: string
    brand: string
    count: number
    revenue: number
    percentage: number
    fill: string
  }[]
  paymentMethodDistribution: {
    method: string
    count: number
    revenue: number
  }[]
  recentSales: {
    id: string
    saleDate: string
    customerName: string
    customerPhone: string
    vehicleSummary: string
    branchName: string
    paymentMethod: string
    status: string
    totalAmount: number
  }[]
  exportableSales: {
    saleId: string
    date: string
    customerName: string
    customerPhone: string
    customerNic: string
    vehicleModels: string
    chassisNumbers: string
    branch: string
    soldBy: string
    paymentMethod: string
    status: string
    additionalCharges: number
    discount: number
    totalAmount: number
  }[]
}

const MODEL_COLORS = [
  "#10b981",
  "#06b6d4",
  "#6366f1",
  "#f59e0b",
  "#ec4899",
  "#8b5cf6",
  "#14b8a6",
  "#3b82f6",
]

export async function getAnalyticsData(
  params?: AnalyticsFilterParams
): Promise<AnalyticsData> {
  const { organizationId, user } = await requireAuthOrg()

  const now = new Date()
  let start: Date
  let end: Date

  if (params?.startDate && params?.endDate) {
    start = new Date(params.startDate)
    start.setHours(0, 0, 0, 0)
    end = new Date(params.endDate)
    end.setHours(23, 59, 59, 999)
  } else {
    const preset = params?.preset || "30d"
    end = new Date()
    end.setHours(23, 59, 59, 999)

    if (preset === "7d") {
      start = new Date()
      start.setDate(now.getDate() - 6)
      start.setHours(0, 0, 0, 0)
    } else if (preset === "month") {
      start = new Date(now.getFullYear(), now.getMonth(), 1)
      start.setHours(0, 0, 0, 0)
    } else if (preset === "ytd") {
      start = new Date(now.getFullYear(), 0, 1)
      start.setHours(0, 0, 0, 0)
    } else if (preset === "all") {
      start = new Date(2020, 0, 1)
      start.setHours(0, 0, 0, 0)
    } else {
      start = new Date()
      start.setDate(now.getDate() - 29)
      start.setHours(0, 0, 0, 0)
    }
  }

  const salesAggregate = await prisma.sale.aggregate({
    where: {
      organizationId,
      ...branchFilter(user),
      ...activeSale,
      saleDate: { gte: start, lte: end },
    },
    _sum: {
      totalAmount: true,
      discount: true,
      additionalCharges: true,
    },
    _count: {
      id: true,
    },
  })

  const totalRevenue = salesAggregate._sum.totalAmount || 0
  const totalSalesCount = salesAggregate._count.id || 0

  const totalVehiclesSold = await prisma.saleItem.count({
    where: {
      sale: {
        organizationId,
        ...activeSale,
        saleDate: { gte: start, lte: end },
      },
    },
  })

  const currentAvailableStock = await prisma.vehicle.count({
    where: {
      organizationId,
      ...branchFilter(user),
      status: VehicleStatus.AVAILABLE,
    },
  })

  const totalServicesCompleted = await prisma.serviceRecord.count({
    where: {
      organizationId,
      ...branchFilter(user),
      serviceDate: { gte: start, lte: end },
    },
  })

  const serviceAggregate = await prisma.serviceRecord.aggregate({
    where: {
      organizationId,
      ...branchFilter(user),
      serviceDate: { gte: start, lte: end },
    },
    _sum: {
      totalCost: true,
    },
  })
  const totalServiceRevenue = serviceAggregate._sum.totalCost || 0

  const averageDealSize =
    totalSalesCount > 0 ? Math.round(totalRevenue / totalSalesCount) : 0

  const salesInRange = await prisma.sale.findMany({
    where: {
      organizationId,
      ...branchFilter(user),
      ...activeSale,
      saleDate: { gte: start, lte: end },
    },
    select: {
      id: true,
      saleDate: true,
      totalAmount: true,
      paymentMethod: true,
      items: { select: { id: true } },
    },
    orderBy: { saleDate: "asc" },
  })

  const servicesInRange = await prisma.serviceRecord.findMany({
    where: {
      organizationId,
      ...branchFilter(user),
      serviceDate: { gte: start, lte: end },
    },
    select: {
      id: true,
      serviceDate: true,
      totalCost: true,
    },
  })

  const timelineMap = new Map<
    string,
    { date: string; displayDate: string; revenue: number; units: number; services: number }
  >()

  const iterDate = new Date(start)
  while (iterDate <= end) {
    const key = iterDate.toISOString().split("T")[0]
    const displayDate = iterDate.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    })
    timelineMap.set(key, {
      date: key,
      displayDate,
      revenue: 0,
      units: 0,
      services: 0,
    })
    iterDate.setDate(iterDate.getDate() + 1)
  }

  for (const s of salesInRange) {
    const key = s.saleDate.toISOString().split("T")[0]
    const bucket = timelineMap.get(key)
    if (bucket) {
      bucket.revenue += s.totalAmount
      bucket.units += s.items.length
    }
  }

  for (const s of servicesInRange) {
    const key = s.serviceDate.toISOString().split("T")[0]
    const bucket = timelineMap.get(key)
    if (bucket) {
      bucket.services += 1
    }
  }

  const revenueOverTime = Array.from(timelineMap.values())

  const saleItems = await prisma.saleItem.findMany({
    where: {
      sale: {
        organizationId,
        ...activeSale,
        saleDate: { gte: start, lte: end },
      },
    },
    include: {
      vehicle: {
        include: {
          vehicleModel: {
            select: { id: true, brand: true, modelName: true },
          },
        },
      },
    },
  })

  const modelMap = new Map<
    string,
    { name: string; brand: string; count: number; revenue: number }
  >()

  for (const item of saleItems) {
    const model = item.vehicle.vehicleModel
    const fullName = `${model.brand} ${model.modelName}`
    const existing = modelMap.get(fullName) || {
      name: fullName,
      brand: model.brand,
      count: 0,
      revenue: 0,
    }
    existing.count += 1
    existing.revenue += item.price
    modelMap.set(fullName, existing)
  }

  const totalSoldUnits = saleItems.length
  const salesByModel = Array.from(modelMap.values())
    .sort((a, b) => b.count - a.count)
    .map((item, index) => ({
      ...item,
      percentage: totalSoldUnits > 0 ? Math.round((item.count / totalSoldUnits) * 100) : 0,
      fill: MODEL_COLORS[index % MODEL_COLORS.length],
    }))

  const paymentMethodAggregate = await prisma.sale.groupBy({
    by: ["paymentMethod"],
    where: {
      organizationId,
      ...branchFilter(user),
      ...activeSale,
      saleDate: { gte: start, lte: end },
    },
    _count: { id: true },
    _sum: { totalAmount: true },
  })

  const paymentMethodDistribution = paymentMethodAggregate.map((p) => ({
    method: p.paymentMethod ?? "N/A",
    count: p._count.id,
    revenue: p._sum.totalAmount || 0,
  }))

  const recentSalesRaw = await prisma.sale.findMany({
    where: { organizationId, ...branchFilter(user), ...activeSale },
    include: {
      customer: { select: { name: true, phone: true } },
      branch: { select: { name: true } },
      items: {
        include: {
          vehicle: {
            include: {
              vehicleModel: { select: { brand: true, modelName: true } },
            },
          },
        },
      },
    },
    orderBy: { saleDate: "desc" },
    take: 5,
  })

  const recentSales = recentSalesRaw.map((s) => ({
    id: s.id,
    saleDate: s.saleDate.toISOString(),
    customerName: s.customer.name,
    customerPhone: s.customer.phone,
    vehicleSummary: s.items
      .map((i) => `${i.vehicle.vehicleModel.brand} ${i.vehicle.vehicleModel.modelName}`)
      .join(", ") || "Vehicle",
    branchName: s.branch.name,
    paymentMethod: s.paymentMethod ?? "N/A",
    status: s.status,
    totalAmount: s.totalAmount,
  }))

  const allFilteredSales = await prisma.sale.findMany({
    where: {
      organizationId,
      ...branchFilter(user),
      ...activeSale,
      saleDate: { gte: start, lte: end },
    },
    include: {
      customer: { select: { name: true, phone: true, nic: true } },
      branch: { select: { name: true } },
      soldBy: { select: { name: true } },
      items: {
        include: {
          vehicle: {
            include: {
              vehicleModel: { select: { brand: true, modelName: true } },
            },
          },
        },
      },
    },
    orderBy: { saleDate: "desc" },
  })

  const exportableSales = allFilteredSales.map((s) => ({
    saleId: s.id,
    date: s.saleDate.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    }),
    customerName: s.customer.name,
    customerPhone: s.customer.phone,
    customerNic: s.customer.nic || "N/A",
    vehicleModels: s.items
      .map((i) => `${i.vehicle.vehicleModel.brand} ${i.vehicle.vehicleModel.modelName}`)
      .join("; "),
    chassisNumbers: s.items.map((i) => i.vehicle.chassisNumber).join("; "),
    branch: s.branch.name,
    soldBy: s.soldBy.name,
    paymentMethod: s.paymentMethod ?? "N/A",
    status: s.status,
    additionalCharges: s.additionalCharges,
    discount: s.discount,
    totalAmount: s.totalAmount,
  }))

  return {
    dateRange: {
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      preset: params?.preset || "30d",
    },
    kpis: {
      totalRevenue,
      totalVehiclesSold,
      currentAvailableStock,
      totalServicesCompleted,
      averageDealSize,
      totalServiceRevenue,
    },
    revenueOverTime,
    salesByModel,
    paymentMethodDistribution,
    recentSales,
    exportableSales,
  }
}

// ==========================================
// 5. Daily & Monthly Sales Reports
// ==========================================

export interface SalesReportItem {
  id: string
  saleDate: string
  invoiceNumber: string
  customerName: string
  customerPhone: string
  customerNic: string
  vehicleModel: string
  unitGrnNumber: string | null
  chassisNumber: string
  color: string | null
  paymentType: string
  paymentMethod: string
  financeCompany: string | null
  advanceDeducted: number
  totalAmount: number
  grossPrice: number
  status: string
  soldByName: string
  branchName: string
}

export interface SalesReportKPIs {
  /** Customers' additional down payments (after a lower Delivery Order) received in the period; included in netCashCollected. */
  additionalDownPayments?: number
  totalSalesCount: number
  totalRevenue: number
  cashSalesTotal: number
  financeSalesTotal: number
  totalAdvancesDeducted: number
  netCashCollected: number
}

export interface DailySalesReportData {
  selectedDate: string
  kpis: SalesReportKPIs
  /** Spare parts & accessories sold that day (separate from the bikes above; the cash collected on them is in netCashCollected). */
  parts: PartsSalesSummary
  sales: SalesReportItem[]
}

export interface MonthlySalesReportData {
  selectedYearMonth: string // "2026-11"
  selectedYearMonthLabel: string // "Nov 2026"
  kpis: SalesReportKPIs
  parts: PartsSalesSummary
  dailyTrend: Array<{
    date: string
    dayLabel: string
    salesCount: number
    revenue: number
    cashTotal: number
    financeTotal: number
  }>
  sales: SalesReportItem[]
}

/**
 * Cash actually received at the till for a sale, excluding the customer advance
 * (collected earlier) and the finance company's loan (paid later, if at all).
 * For finance sales that is the down payment; for cash sales the invoiced amount.
 */
function cashCollectedOnSale(
  sale: {
    totalAmount: number
    downPayment: number | null
    advanceDeducted?: number | null
    financeAmount?: number | null
  },
  isFinance: boolean,
): number {
  const invoiced = Math.max(0, sale.totalAmount)
  // Finance sale: the customer pays everything except the finance company's loan at the desk (down payment, extended
  // warranty, RMV, insurance). totalAmount is net of the advance, which was collected earlier, so add it back.
  return isFinance ? Math.min(invoiced, Math.max(0, invoiced + (sale.advanceDeducted || 0) - (sale.financeAmount || 0))) : invoiced
}

/** Additional down payments received from customers in a period (counted on the day they were paid, not on the sale date). */
async function additionalDownPaymentsReceived(organizationId: string, user: Parameters<typeof branchFilter>[0], start: Date, end: Date) {
  const result = await prisma.downPaymentPayment.aggregate({
    where: { organizationId, paymentDate: { gte: start, lte: end }, sale: { ...branchFilter(user), ...activeSale } },
    _sum: { amount: true },
  })
  return result._sum.amount ?? 0
}

/** Parts & accessories sold in a period. A bike batch filter is about bikes, so it leaves the parts line empty. */
async function loadPartsSummary(organizationId: string, user: Parameters<typeof branchFilter>[0], start: Date, end: Date, batch?: string): Promise<PartsSalesSummary> {
  if (batch?.trim()) return { total: 0, sparePartsTotal: 0, accessoriesTotal: 0, collected: 0, invoices: 0, profit: null }
  const owner = isOwner(user)
  return summarizePartsSales(prisma, organizationId, { start, end }, { branchId: branchFilter(user).branchId ?? null, includeProfit: owner })
}

/** `batch` limits the report to sales of bikes from one round / batch (e.g. "JM 01" or "JM0102"). */
export async function getDailySalesReport(dateStr?: string, batch?: string): Promise<DailySalesReportData> {
  const { organizationId, user } = await requireAuthOrg()

  // Day boundaries are Colombo calendar days, independent of the server's timezone.
  const target = parseDateKey(dateStr) ?? colomboParts(new Date())
  const { start: startOfDay, end: endOfDay } = colomboDayRange(target.year, target.month, target.day)

  const salesRaw = await prisma.sale.findMany({
    where: {
      organizationId,
      ...branchFilter(user),
      ...activeSale,
      saleDate: { gte: startOfDay, lte: endOfDay },
      ...(batch?.trim() ? { items: { some: { vehicle: batchVehicleWhere(batch) } } } : {}),
    },
    include: {
      customer: { select: { id: true, name: true, phone: true, nic: true } },
      branch: { select: { id: true, name: true } },
      soldBy: { select: { id: true, name: true } },
      financeCompany: { select: { id: true, name: true } },
      items: {
        include: {
          vehicle: {
            include: {
              vehicleModel: { select: { brand: true, modelName: true, defaultPrice: true } },
            },
          },
        },
      },
    },
    orderBy: { saleDate: "desc" },
  })

  let totalRevenue = 0
  let cashSalesTotal = 0
  let financeSalesTotal = 0
  let totalAdvancesDeducted = 0
  let netCashCollected = 0

  const sales: SalesReportItem[] = salesRaw.map((s) => {
    const v = s.items[0]?.vehicle
    const m = v?.vehicleModel
    const isFinance = Boolean(s.financeCompanyId || s.paymentType === "FINANCE" || s.paymentMethod === "Leasing")
    const grossPrice = s.totalAmount + (s.advanceDeducted || 0)
    const advDeducted = s.advanceDeducted || 0

    totalRevenue += grossPrice
    totalAdvancesDeducted += advDeducted

    if (isFinance) {
      financeSalesTotal += grossPrice
    } else {
      cashSalesTotal += grossPrice
    }
    netCashCollected += cashCollectedOnSale(s, isFinance)

    return {
      id: s.id,
      saleDate: s.saleDate.toISOString(),
      invoiceNumber: s.invoiceNumber,
      customerName: s.customer.name,
      customerPhone: s.customer.phone,
      customerNic: s.customer.nic || "N/A",
      vehicleModel: m ? `${m.brand} ${m.modelName}` : "EV Bike",
      unitGrnNumber: v?.unitGrnNumber || null,
      chassisNumber: v?.chassisNumber || "N/A",
      color: v?.color || null,
      paymentType: isFinance ? "FINANCE" : "CASH",
      paymentMethod: s.paymentMethod || (isFinance ? "Leasing" : "Cash"),
      financeCompany: s.financeCompany?.name || null,
      advanceDeducted: advDeducted,
      totalAmount: s.totalAmount,
      grossPrice,
      status: s.status,
      soldByName: s.soldBy.name,
      branchName: s.branch.name,
    }
  })

  // Additional down payments paid today (customers whose Delivery Order was lower than the finance amount).
  const topUps = await additionalDownPaymentsReceived(organizationId, user, startOfDay, endOfDay)
  netCashCollected += topUps
  // Spare parts & accessories are reported on their own line; the money taken for them joins the cash collected.
  const parts = await loadPartsSummary(organizationId, user, startOfDay, endOfDay, batch)
  netCashCollected += parts.collected

  const formattedDateStr = `${target.year}-${String(target.month + 1).padStart(2, "0")}-${String(target.day).padStart(2, "0")}`

  return {
    selectedDate: formattedDateStr,
    parts,
    kpis: {
      totalSalesCount: sales.length,
      totalRevenue,
      cashSalesTotal,
      financeSalesTotal,
      totalAdvancesDeducted,
      netCashCollected,
      additionalDownPayments: topUps,
    },
    sales,
  }
}

export async function getMonthlySalesReport(yearMonthStr?: string, batch?: string): Promise<MonthlySalesReportData> {
  const { organizationId, user } = await requireAuthOrg()

  const selected = parseMonthKey(yearMonthStr) ?? colomboParts(new Date())
  const { year, month } = selected

  // Month boundaries are Colombo calendar days, independent of the server's timezone.
  const startOfMonth = colomboDayRange(year, month, 1).start
  const endOfMonth = colomboDayRange(year, month, daysInMonth(year, month)).end

  const salesRaw = await prisma.sale.findMany({
    where: {
      organizationId,
      ...branchFilter(user),
      ...activeSale,
      saleDate: { gte: startOfMonth, lte: endOfMonth },
      ...(batch?.trim() ? { items: { some: { vehicle: batchVehicleWhere(batch) } } } : {}),
    },
    include: {
      customer: { select: { id: true, name: true, phone: true, nic: true } },
      branch: { select: { id: true, name: true } },
      soldBy: { select: { id: true, name: true } },
      financeCompany: { select: { id: true, name: true } },
      items: {
        include: {
          vehicle: {
            include: {
              vehicleModel: { select: { brand: true, modelName: true, defaultPrice: true } },
            },
          },
        },
      },
    },
    orderBy: { saleDate: "desc" },
  })

  let totalRevenue = 0
  let cashSalesTotal = 0
  let financeSalesTotal = 0
  let totalAdvancesDeducted = 0
  let netCashCollected = 0

  // Map for daily breakdown within month
  const dayCount = daysInMonth(year, month)
  const dailyMap = new Map<number, { date: string; dayLabel: string; salesCount: number; revenue: number; cashTotal: number; financeTotal: number }>()

  for (let day = 1; day <= dayCount; day++) {
    const dStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    dailyMap.set(day, {
      date: dStr,
      dayLabel: `Day ${day}`,
      salesCount: 0,
      revenue: 0,
      cashTotal: 0,
      financeTotal: 0,
    })
  }

  const sales: SalesReportItem[] = salesRaw.map((s) => {
    const v = s.items[0]?.vehicle
    const m = v?.vehicleModel
    const isFinance = Boolean(s.financeCompanyId || s.paymentType === "FINANCE" || s.paymentMethod === "Leasing")
    const grossPrice = s.totalAmount + (s.advanceDeducted || 0)
    const advDeducted = s.advanceDeducted || 0

    totalRevenue += grossPrice
    totalAdvancesDeducted += advDeducted

    if (isFinance) {
      financeSalesTotal += grossPrice
    } else {
      cashSalesTotal += grossPrice
    }
    netCashCollected += cashCollectedOnSale(s, isFinance)

    const dayNumber = colomboParts(s.saleDate).day
    const dayBucket = dailyMap.get(dayNumber)
    if (dayBucket) {
      dayBucket.salesCount += 1
      dayBucket.revenue += grossPrice
      if (isFinance) {
        dayBucket.financeTotal += grossPrice
      } else {
        dayBucket.cashTotal += grossPrice
      }
    }

    return {
      id: s.id,
      saleDate: s.saleDate.toISOString(),
      invoiceNumber: s.invoiceNumber,
      customerName: s.customer.name,
      customerPhone: s.customer.phone,
      customerNic: s.customer.nic || "N/A",
      vehicleModel: m ? `${m.brand} ${m.modelName}` : "EV Bike",
      unitGrnNumber: v?.unitGrnNumber || null,
      chassisNumber: v?.chassisNumber || "N/A",
      color: v?.color || null,
      paymentType: isFinance ? "FINANCE" : "CASH",
      paymentMethod: s.paymentMethod || (isFinance ? "Leasing" : "Cash"),
      financeCompany: s.financeCompany?.name || null,
      advanceDeducted: advDeducted,
      totalAmount: s.totalAmount,
      grossPrice,
      status: s.status,
      soldByName: s.soldBy.name,
      branchName: s.branch.name,
    }
  })

  const monthTopUps = await additionalDownPaymentsReceived(organizationId, user, startOfMonth, endOfMonth)
  netCashCollected += monthTopUps
  const parts = await loadPartsSummary(organizationId, user, startOfMonth, endOfMonth, batch)
  netCashCollected += parts.collected

  const ymString = `${year}-${String(month + 1).padStart(2, "0")}`
  const ymLabel = monthLabel(year, month)

  return {
    selectedYearMonth: ymString,
    selectedYearMonthLabel: ymLabel,
    parts,
    kpis: {
      totalSalesCount: sales.length,
      totalRevenue,
      cashSalesTotal,
      financeSalesTotal,
      totalAdvancesDeducted,
      netCashCollected,
      additionalDownPayments: monthTopUps,
    },
    dailyTrend: Array.from(dailyMap.values()),
    sales,
  }
}
