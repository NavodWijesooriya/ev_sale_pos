import { test, expect, loadFixtures, pageAs } from "../fixtures"
import { db } from "../db"
import { parseMoney } from "../helpers"

const fx = loadFixtures()
const PAGE_URL = "/dashboard/reports/income"
const MONTH = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 7)
const MONTH_START = new Date(`${MONTH}-01T00:00:00+05:30`)

// The default supplier slabs (Settings can change them, the e2e dealership never does).
const SLABS = [
  [1, 20000], [60, 22500], [70, 25000], [80, 27500], [90, 30000], [100, 32500],
] as const
function supplierCommission(units: number, target: number) {
  if (units <= 0 || target <= 0) return 0
  const slab = [...SLABS].reverse().find(([from]) => units * 100 >= from * target)
  return slab ? units * slab[1] : 0
}

/** What the database says this month's income is (the report must show exactly this). */
async function expectedIncome() {
  const suppliers = await db.supplier.findMany({ where: { organizationId: fx.orgId }, select: { id: true } })
  let supplierExpected = 0
  for (const { id } of suppliers) {
    const target = await db.supplierMonthlyTarget.findFirst({ where: { supplierId: id, month: MONTH } })
    const units = await db.saleItem.count({
      where: { sale: { organizationId: fx.orgId, status: "Completed", saleDate: { gte: MONTH_START } }, vehicle: { grn: { supplierId: id } } },
    })
    supplierExpected += supplierCommission(units, target?.targetUnits ?? 0)
  }
  const receipts = await db.supplierCommissionReceipt.findMany({ where: { organizationId: fx.orgId, month: MONTH, status: "ACTIVE" } })
  const supplierReceived = receipts.reduce((sum, r) => sum + r.amount, 0)

  const sales = await db.sale.findMany({
    where: {
      organizationId: fx.orgId,
      status: { not: "CANCELLED" },
      saleDate: { gte: MONTH_START },
      OR: [{ commissionAmount: { gt: 0 } }, { financeCommission: { gt: 0 } }, { insuranceCommission: { gt: 0 } }, { financeDetail: { dealerCommission: { gt: 0 } } }],
    },
    include: { financeDetail: { select: { dealerCommission: true } }, commissionSettlements: { where: { status: "SETTLED" } } },
  })
  let financeExpected = 0
  let insuranceExpected = 0
  let financeReceived = 0
  let insuranceReceived = 0
  for (const s of sales) {
    financeExpected += s.commissionAmount > 0 ? s.commissionAmount : s.financeCommission || s.financeDetail?.dealerCommission || 0
    insuranceExpected += s.insuranceCommission ?? 0
    for (const c of s.commissionSettlements) {
      if (c.type === "FINANCE") financeReceived += c.amount
      if (c.type === "INSURANCE") insuranceReceived += c.amount
    }
  }
  return {
    supplier: { expected: supplierExpected, received: supplierReceived },
    finance: { expected: financeExpected, received: financeReceived },
    insurance: { expected: insuranceExpected, received: insuranceReceived },
  }
}

const amount = async (locator: import("@playwright/test").Locator) => parseMoney(await locator.innerText())

test.describe("income report (owner only)", () => {
  test("the three commission lines and the total equal the database, expected and received", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await page.goto(PAGE_URL)
    await expect(page.getByRole("heading", { name: "Income report" })).toBeVisible({ timeout: 60_000 })
    const totals = page.getByTestId("income-totals")
    await expect(totals).toBeVisible()

    const want = await expectedIncome()
    for (const key of ["supplier", "finance", "insurance"] as const) {
      const line = page.getByTestId(`income-line-${key}`)
      await expect(line).toBeVisible()
      expect(await amount(line.getByTestId("expected")), `${key} expected`).toBe(Math.round(want[key].expected))
      expect(await amount(line.getByTestId("received")), `${key} received`).toBe(Math.round(want[key].received))
    }
    // The total is the sum of the lines.
    const total = page.getByTestId("income-line-total")
    const sumExpected = Math.round(want.supplier.expected) + Math.round(want.finance.expected) + Math.round(want.insurance.expected)
    const sumReceived = Math.round(want.supplier.received) + Math.round(want.finance.received) + Math.round(want.insurance.received)
    expect(await amount(total.getByTestId("expected"))).toBeCloseTo(sumExpected, -1)
    expect(await amount(total.getByTestId("received"))).toBeCloseTo(sumReceived, -1)

    // The month appears in the by-month table, and there is no profit / margin anywhere.
    await expect(page.getByTestId("income-months")).toBeVisible()
    await expect(page.getByRole("columnheader", { name: /profit|margin/i })).toHaveCount(0)
    await expect(page.getByText(/gross profit|net profit|profit margin/i)).toHaveCount(0)
    await close()
  })

  test("a period with no sales shows zero income", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await page.goto(`${PAGE_URL}?from=2020-01-01&to=2020-01-31`)
    await expect(page.getByTestId("income-totals")).toBeVisible({ timeout: 60_000 })
    expect(await amount(page.getByTestId("income-line-total").getByTestId("expected"))).toBe(0)
    expect(await amount(page.getByTestId("income-line-total").getByTestId("received"))).toBe(0)
    await close()
  })

  test("only the owner can open it", async ({ browser }) => {
    for (const role of ["branchManager", "cashier", "supplierViewer"] as const) {
      const { page, close } = await pageAs(browser, role)
      await page.goto(PAGE_URL)
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).not.toBe(PAGE_URL)
      await close()
    }
  })

  test("another dealership's owner gets their own report, without this dealership's income", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "otherOwner")
    await page.goto(PAGE_URL)
    await expect(page.getByRole("heading", { name: "Income report" })).toBeVisible({ timeout: 60_000 })
    expect(await amount(page.getByTestId("income-line-total").getByTestId("expected"))).toBe(0)
    await close()
  })
})
