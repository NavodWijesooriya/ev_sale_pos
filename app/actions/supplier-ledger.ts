"use server"

/**
 * Supplier ledger built from the BIKE payables (the old GRN-level ledger is retired).
 * Debit  = a bike became due (when it was sold): unit price + RMV.
 * Credit = a payment to the supplier.
 * A voided payment (including one voided by a bounced / cancelled cheque) keeps its credit and adds a REVERSAL debit of the
 * same amount, so the history shows both and the balance goes back up.
 * Spare parts / accessories GRNs on credit are added the same way: a GRN is a debit, its payments are credits, and a voided
 * payment or GRN adds a reversal. The `scope` filter picks Bikes, Spare parts, Accessories or All.
 * Balance = debits - credits = what the dealership owes the supplier. Bikes still in stock are "not due" and shown apart.
 */

import { requirePermission } from "@/lib/authorize"
import { colomboDateKey, parseDateKey } from "@/lib/dates"
import { branchFilter } from "@/lib/permissions"
import { prisma } from "@/lib/prisma"
import { activeSale } from "@/lib/sale-status"

export type LedgerEntryType = "DUE" | "PAYMENT" | "REVERSAL"
export type LedgerScope = "ALL" | "BIKES" | "SPARE_PART" | "ACCESSORY"

export interface LedgerEntry {
  key: string
  category: "BIKES" | "SPARE_PART" | "ACCESSORY"
  /** YYYY-MM-DD */
  date: string
  type: LedgerEntryType
  description: string
  reference: string | null
  debit: number
  credit: number
  balance: number
}

export interface SupplierLedger {
  supplier: { id: string; name: string }
  scope: LedgerScope
  from: string | null
  to: string | null
  openingBalance: number
  entries: LedgerEntry[]
  totals: { debit: number; credit: number }
  closingBalance: number
  /** Bikes received but not sold yet: nothing is due, but this is the value held. */
  notDue: { bikes: number; value: number; advancesPaid: number }
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const rank: Record<LedgerEntryType, number> = { DUE: 0, PAYMENT: 1, REVERSAL: 2 }
const methodLabel = (m: string) => (m === "CHEQUE" ? "cheque" : m === "BankTransfer" ? "bank transfer" : m.toLowerCase())

export async function getSupplierLedger(input: { supplierId: string; from?: string; to?: string; scope?: LedgerScope }): Promise<SupplierLedger> {
  const user = await requirePermission("MANAGE_SUPPLIER_PAYMENTS")
  const organizationId = user.organizationId
  const supplier = await prisma.supplier.findFirst({ where: { id: input.supplierId, organizationId }, select: { id: true, name: true } })
  if (!supplier) throw new Error("Supplier not found.")
  const from = parseDateKey(input.from) ? input.from! : null
  const to = parseDateKey(input.to) ? input.to! : null

  const scope: LedgerScope = input.scope === "BIKES" || input.scope === "SPARE_PART" || input.scope === "ACCESSORY" ? input.scope : "ALL"
  const includeBikes = scope === "ALL" || scope === "BIKES"
  const partsTypes = scope === "ALL" ? (["SPARE_PART", "ACCESSORY"] as const) : scope === "BIKES" ? ([] as const) : ([scope] as const)

  const payables = !includeBikes ? [] : await prisma.supplierBikePayable.findMany({
    where: { organizationId, supplierId: supplier.id, grn: branchFilter(user) },
    select: {
      id: true,
      unitPrice: true,
      rmvCharge: true,
      vehicleId: true,
      vehicle: { select: { chassisNumber: true, vehicleModel: { select: { brand: true, modelName: true } } } },
      payments: {
        select: {
          id: true,
          amount: true,
          method: true,
          paymentDate: true,
          referenceNo: true,
          status: true,
          voidedAt: true,
          voidReason: true,
          wasAdvance: true,
          cheque: { select: { chequeNumber: true } },
        },
      },
    },
  })

  // "Sold" means the same thing as on the payments page: a sale of the bike that is not cancelled (latest one).
  const sales = await prisma.sale.findMany({
    where: { organizationId, vehicleId: { in: payables.map((p) => p.vehicleId) }, ...activeSale },
    select: { vehicleId: true, invoiceNumber: true, saleDate: true },
    orderBy: { saleDate: "asc" },
  })
  const saleOf = new Map(sales.map((x) => [x.vehicleId, x]))

  const partsGrns = partsTypes.length === 0 ? [] : await prisma.partsGrn.findMany({
    where: { organizationId, supplierId: supplier.id, paymentMode: "CREDIT", type: { in: [...partsTypes] }, ...branchFilter(user) },
    include: { payments: { include: { cheque: { select: { chequeNumber: true } } } } },
  })

  type Raw = Omit<LedgerEntry, "balance"> & { at: number }
  const raw: Raw[] = []
  let notDueBikes = 0
  let notDueValue = 0
  let advancesPaid = 0

  for (const p of payables) {
    const bike = `${p.vehicle.vehicleModel ? `${p.vehicle.vehicleModel.brand} ${p.vehicle.vehicleModel.modelName}` : "Bike"} ${p.vehicle.chassisNumber}`
    const total = round2(p.unitPrice + p.rmvCharge)
    const sale = saleOf.get(p.vehicleId)
    const activePaid = p.payments.filter((x) => x.status === "ACTIVE").reduce((sum, x) => sum + x.amount, 0)
    if (sale) {
      raw.push({
        key: `due-${p.id}`,
        category: "BIKES",
        date: colomboDateKey(sale.saleDate),
        type: "DUE",
        description: `Bike due (sold): ${bike}`,
        reference: sale.invoiceNumber,
        debit: total,
        credit: 0,
        at: sale.saleDate.getTime(),
      })
    } else {
      notDueBikes += 1
      notDueValue += total
      advancesPaid += activePaid
    }
    for (const pay of p.payments) {
      const payDate = pay.paymentDate.toISOString().slice(0, 10)
      const ref = pay.cheque ? `Cheque ${pay.cheque.chequeNumber}` : pay.referenceNo
      raw.push({
        key: `pay-${pay.id}`,
        category: "BIKES",
        date: payDate,
        type: "PAYMENT",
        description: `Payment by ${methodLabel(pay.method)}: ${bike}${pay.wasAdvance ? " (advance)" : ""}`,
        reference: ref,
        debit: 0,
        credit: pay.amount,
        at: pay.paymentDate.getTime(),
      })
      if (pay.status === "VOIDED") {
        const voidKey = pay.voidedAt ? colomboDateKey(pay.voidedAt) : payDate
        // A cheque cancelled before its (post-dated) date: the reversal is dated no earlier than the payment itself.
        const date = voidKey < payDate ? payDate : voidKey
        raw.push({
          key: `rev-${pay.id}`,
          category: "BIKES",
          date,
          type: "REVERSAL",
          description: `Reversal: ${bike}${pay.voidReason ? `. ${pay.voidReason}` : ""}`,
          reference: ref,
          debit: pay.amount,
          credit: 0,
          at: (pay.voidedAt ?? pay.paymentDate).getTime(),
        })
      }
    }
  }

  for (const g of partsGrns) {
    const label = g.type === "SPARE_PART" ? "Spare parts" : "Accessories"
    const category = g.type
    raw.push({ key: `pg-due-${g.id}`, category, date: g.grnDate.toISOString().slice(0, 10), type: "DUE", description: `${label} GRN ${g.grnNumber}${g.status === "VOIDED" ? " (voided)" : ""}`, reference: g.invoiceNo, debit: g.total, credit: 0, at: g.grnDate.getTime() })
    if (g.status === "VOIDED" && g.voidedAt) {
      const payDates = g.grnDate.toISOString().slice(0, 10)
      const voidKey = colomboDateKey(g.voidedAt)
      raw.push({ key: `pg-void-${g.id}`, category, date: voidKey < payDates ? payDates : voidKey, type: "REVERSAL", description: `Reversal: ${label} GRN ${g.grnNumber} voided${g.voidReason ? `. ${g.voidReason}` : ""}`, reference: g.invoiceNo, debit: 0, credit: g.total, at: g.voidedAt.getTime() })
    }
    for (const pay of g.payments) {
      const payDate = pay.paymentDate.toISOString().slice(0, 10)
      const ref = pay.cheque ? `Cheque ${pay.cheque.chequeNumber}` : pay.referenceNo
      raw.push({ key: `pg-pay-${pay.id}`, category, date: payDate, type: "PAYMENT", description: `Payment by ${methodLabel(pay.method)}: ${label} GRN ${g.grnNumber}`, reference: ref, debit: 0, credit: pay.amount, at: pay.paymentDate.getTime() })
      if (pay.status === "VOIDED") {
        const voidKey = pay.voidedAt ? colomboDateKey(pay.voidedAt) : payDate
        raw.push({ key: `pg-rev-${pay.id}`, category, date: voidKey < payDate ? payDate : voidKey, type: "REVERSAL", description: `Reversal: ${label} GRN ${g.grnNumber}${pay.voidReason ? `. ${pay.voidReason}` : ""}`, reference: ref, debit: pay.amount, credit: 0, at: (pay.voidedAt ?? pay.paymentDate).getTime() })
      }
    }
  }

  raw.sort((a, b) => a.date.localeCompare(b.date) || rank[a.type] - rank[b.type] || a.at - b.at || a.key.localeCompare(b.key))

  let openingBalance = 0
  let running = 0
  let debit = 0
  let credit = 0
  const entries: LedgerEntry[] = []
  for (const r of raw) {
    if (from && r.date < from) {
      openingBalance = round2(openingBalance + r.debit - r.credit)
      running = openingBalance
      continue
    }
    if (to && r.date > to) continue
    running = round2(running + r.debit - r.credit)
    debit += r.debit
    credit += r.credit
    const { at: _at, ...entry } = r
    void _at
    entries.push({ ...entry, balance: running })
  }

  return {
    supplier,
    scope,
    from,
    to,
    openingBalance,
    entries,
    totals: { debit: round2(debit), credit: round2(credit) },
    closingBalance: round2(openingBalance + debit - credit),
    notDue: { bikes: notDueBikes, value: round2(notDueValue), advancesPaid: round2(advancesPaid) },
  }
}

/** The suppliers a viewer can open a ledger for (Supplier Reports). */
export async function getLedgerSuppliers(): Promise<Array<{ id: string; name: string }>> {
  const user = await requirePermission("MANAGE_SUPPLIER_PAYMENTS")
  return prisma.supplier.findMany({ where: { organizationId: user.organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } })
}
