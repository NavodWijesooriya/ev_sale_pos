/**
 * One-off: moves the existing spare parts / accessories data to the supplier-commission rule (test data only).
 *
 *   node scripts/recompute-parts-supplier-commission.mjs            dry run: prints what would change, writes nothing
 *   node scripts/recompute-parts-supplier-commission.mjs --apply    does it (one transaction)
 *
 * For every ACTIVE parts GRN from a supplier whose rule is SUPPLIER_COMMISSION (the default now):
 *   - every line: unit cost = selling price = list price (a line without a list price keeps its cost as the list price),
 *     and the commission % / basis in force today are stored on the line
 *   - the GRN total (the payable) becomes qty x list price
 * Then, for every item touched: the weighted average cost is replayed over its stock movements with the new GRN costs.
 * Finally every sold line (not cancelled) is matched to GRN lots, oldest first, to know which supplier it came from.
 * Safe to run twice: the second run finds nothing left to change.
 */
import "dotenv/config"
import { PrismaClient } from "@prisma/client"

const apply = process.argv.includes("--apply")
const prisma = new PrismaClient()
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100
const money = (n) => n.toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function weightedAverage(onHand, avg, qty, cost) {
  const total = onHand + qty
  if (total <= 0) return round2(cost)
  return round2((Math.max(onHand, 0) * avg + qty * cost) / total)
}

async function run(tx) {
  const report = { grns: [], items: [], allocations: 0, lines: 0 }
  const orgs = await tx.organization.findMany({ select: { id: true, businessName: true, partsMarginRule: true, partsMarginPercent: true, partsCommissionBasis: true } })
  for (const org of orgs) {
    const suppliers = await tx.supplier.findMany({ where: { organizationId: org.id }, select: { id: true, name: true, partsMarginRule: true, partsMarginPercent: true, partsCommissionBasis: true } })
    const effective = new Map(
      suppliers.map((s) => {
        let rule = s.partsMarginRule ?? org.partsMarginRule
        if (rule === "DISCOUNT_OFF_LIST") rule = "SUPPLIER_COMMISSION"
        return [s.id, { name: s.name, rule, percent: s.partsMarginPercent ?? org.partsMarginPercent, basis: s.partsCommissionBasis ?? org.partsCommissionBasis }]
      }),
    )

    // 1. GRNs
    const grns = await tx.partsGrn.findMany({ where: { organizationId: org.id, supplierId: { not: null } }, include: { lines: true, payments: { where: { status: "ACTIVE" }, select: { amount: true } } }, orderBy: { createdAt: "asc" } })
    const newCostOf = new Map() // `${grnId}|${itemId}` -> unit cost
    const touchedItems = new Set()
    for (const grn of grns) {
      const eff = effective.get(grn.supplierId)
      if (!eff || eff.rule !== "SUPPLIER_COMMISSION") continue
      let total = 0
      const changes = []
      for (const line of grn.lines) {
        const list = round2(line.listPrice ?? line.unitCost)
        total += line.quantity * list
        newCostOf.set(`${grn.id}|${line.itemId}`, list)
        const same = Math.abs(line.unitCost - list) < 0.005 && Math.abs(line.sellingPrice - list) < 0.005 && line.commissionPercent === eff.percent && line.commissionBasis === eff.basis && line.listPrice != null
        if (same) continue
        changes.push({ itemId: line.itemId, before: line.unitCost, after: list })
        touchedItems.add(line.itemId)
        await tx.partsGrnLine.update({ where: { id: line.id }, data: { listPrice: list, unitCost: list, sellingPrice: list, commissionPercent: eff.percent, commissionBasis: eff.basis } })
      }
      total = round2(total)
      if (changes.length > 0 || Math.abs(total - grn.total) > 0.004) {
        const paid = round2(grn.payments.reduce((s, p) => s + p.amount, 0))
        report.grns.push({ grn: grn.grnNumber, supplier: eff.name, status: grn.status, totalBefore: grn.total, totalAfter: total, paid, balanceAfter: grn.paymentMode === "CREDIT" ? round2(total - paid) : 0, lines: changes.length })
        if (Math.abs(total - grn.total) > 0.004) await tx.partsGrn.update({ where: { id: grn.id }, data: { total } })
      }
    }

    // 2. Average cost of the touched items, replayed over their stock movements
    for (const itemId of touchedItems) {
      const item = await tx.sparePart.findUnique({ where: { id: itemId }, select: { sku: true, name: true, avgCost: true } })
      const moves = await tx.partStockMovement.findMany({ where: { itemId, organizationId: org.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] })
      let onHand = 0
      let avg = 0
      for (const m of moves) {
        if (m.type === "GRN_IN") {
          const cost = newCostOf.get(`${m.refId}|${itemId}`) ?? m.unitCost ?? avg
          if (newCostOf.has(`${m.refId}|${itemId}`) && m.unitCost !== cost) await tx.partStockMovement.update({ where: { id: m.id }, data: { unitCost: cost } })
          avg = weightedAverage(onHand, avg, m.quantity, cost)
        } else if (m.type === "GRN_VOID") {
          const remaining = onHand + m.quantity
          const cost = newCostOf.get(`${m.refId}|${itemId}`) ?? m.unitCost ?? avg
          if (newCostOf.has(`${m.refId}|${itemId}`) && m.unitCost !== cost) await tx.partStockMovement.update({ where: { id: m.id }, data: { unitCost: cost } })
          avg = remaining > 0 ? Math.max(0, round2((onHand * avg + m.quantity * cost) / remaining)) : avg
        }
        onHand += m.quantity
      }
      if (Math.abs(avg - item.avgCost) > 0.004) {
        report.items.push({ sku: item.sku, name: item.name, avgBefore: item.avgCost, avgAfter: avg })
        await tx.sparePart.update({ where: { id: itemId }, data: { avgCost: avg } })
      }
    }

    // 3. Which supplier each sold unit came from (FIFO over the GRN lots of the item)
    await tx.partSaleAllocation.deleteMany({ where: { organizationId: org.id, active: true } })
    const lots = await tx.partsGrnLine.findMany({
      where: { grn: { organizationId: org.id, status: "ACTIVE" } },
      select: { id: true, itemId: true, quantity: true, unitCost: true, commissionPercent: true, commissionBasis: true, grn: { select: { supplierId: true, grnDate: true, createdAt: true } } },
    })
    lots.sort((a, b) => a.grn.grnDate - b.grn.grnDate || a.grn.createdAt - b.grn.createdAt || a.id.localeCompare(b.id))
    const lotsByItem = new Map()
    for (const l of lots) lotsByItem.set(l.itemId, [...(lotsByItem.get(l.itemId) ?? []), { ...l, left: l.quantity }])
    const soldLines = await tx.partSaleLine.findMany({
      where: { organizationId: org.id, OR: [{ sale: { status: { not: "CANCELLED" } } }, { partsSale: { status: { not: "CANCELLED" } } }] },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    })
    for (const line of soldLines) {
      report.lines += 1
      let need = line.quantity
      const data = []
      for (const lot of lotsByItem.get(line.itemId) ?? []) {
        if (need <= 0) break
        if (lot.left <= 0) continue
        const take = Math.min(lot.left, need)
        lot.left -= take
        need -= take
        const commission = lot.commissionPercent != null && lot.commissionBasis != null && lot.grn.supplierId
        data.push({
          organizationId: org.id,
          saleLineId: line.id,
          grnLineId: lot.id,
          supplierId: commission ? lot.grn.supplierId : null,
          itemType: line.itemType,
          quantity: take,
          unitCost: lot.unitCost,
          soldValue: round2((line.lineTotal * take) / line.quantity),
          soldAt: line.createdAt,
          commissionPercent: commission ? lot.commissionPercent : null,
          commissionBasis: commission ? lot.commissionBasis : null,
        })
      }
      if (data.length > 0) await tx.partSaleAllocation.createMany({ data })
      report.allocations += data.length
    }
  }
  return report
}

async function main() {
  console.log(apply ? "APPLYING..." : "DRY RUN (nothing is written; pass --apply to do it)")
  class Rollback extends Error {}
  let report
  try {
    await prisma.$transaction(
      async (tx) => {
        report = await run(tx)
        if (!apply) throw new Rollback()
      },
      { maxWait: 20000, timeout: 120000 },
    )
  } catch (error) {
    if (!(error instanceof Rollback)) throw error
  }
  console.log(`\nGRNs changed: ${report.grns.length}`)
  for (const g of report.grns) {
    console.log(`  ${g.grn} (${g.supplier}, ${g.status}): total ${money(g.totalBefore)} -> ${money(g.totalAfter)}; paid ${money(g.paid)}; balance now ${money(g.balanceAfter)}; ${g.lines} line(s) re-priced`)
  }
  console.log(`\nItem average cost changed: ${report.items.length}`)
  for (const i of report.items) console.log(`  ${i.sku} ${i.name}: ${money(i.avgBefore)} -> ${money(i.avgAfter)}`)
  console.log(`\nSold lines matched to GRN lots: ${report.lines} line(s), ${report.allocations} lot slice(s)`)
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
