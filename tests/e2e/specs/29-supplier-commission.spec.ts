import type { Page } from "@playwright/test"
import { test, expect, loadFixtures, pageAs } from "../fixtures"
import { db } from "../db"
import { callServerAction, createSale } from "../helpers"

const fx = loadFixtures()
const SUPPLIER = fx.commissionSupplier.name
const PAGE_URL = "/dashboard/suppliers/commission"
/** Colombo month of the sales this spec makes (they are made now). */
const MONTH = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 7)

const row = (page: Page) => page.locator(`[data-testid="supplier-commission-row"][data-supplier="${SUPPLIER}"][data-month="${MONTH}"]`)

async function receivedTotal() {
  const receipts = await db.supplierCommissionReceipt.findMany({
    where: { organizationId: fx.orgId, supplierId: fx.commissionSupplier.id, month: MONTH, status: "ACTIVE" },
  })
  return receipts.reduce((sum, r) => sum + r.amount, 0)
}

/** Open Record received for the supplier's month, fill it and save. */
async function record(page: Page, amount: number, reference: string) {
  await row(page).getByTestId("record-received").click()
  const dialog = page.getByRole("dialog", { name: "Record commission received" })
  await dialog.locator("#cr-amount").fill(String(amount))
  await dialog.locator("#cr-method").selectOption("BankTransfer")
  await dialog.locator("#cr-ref").fill(reference)
  await dialog.getByTestId("confirm-receipt").click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })
}

test.describe.serial("supplier commission (monthly target)", () => {
  test("target 2, sell 2 bikes of the supplier: 100% of the target, Rs. 32,500 per bike, 65,000 expected", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    // Two real POS sales of the supplier's bikes (their GRN names the supplier).
    for (const [chassis, customer] of [
      [fx.commissionBikes[0], fx.customers.commSupplierOne],
      [fx.commissionBikes[1], fx.customers.commSupplierTwo],
    ] as const) {
      const sold = await db.sale.findFirst({ where: { vehicle: { chassisNumber: chassis }, status: { not: "CANCELLED" } } })
      if (!sold) await createSale(page, { customerName: customer.name, chassis, paymentType: "CASH" })
    }

    await page.goto(PAGE_URL)
    await expect(row(page)).toBeVisible({ timeout: 60_000 })
    await expect(row(page).getByTestId("row-units")).toHaveText("2")
    // No target yet: nothing is earned.
    await expect(row(page)).toContainText("No target")
    await expect(row(page).getByTestId("row-expected")).toHaveText("Rs. 0")

    const target = row(page).getByLabel(/^Target for /)
    await target.fill("2")
    await target.press("Enter")
    await expect(row(page).getByTestId("row-expected")).toHaveText("Rs. 65,000", { timeout: 60_000 })
    await expect(row(page)).toContainText("100%")
    await expect(row(page).getByTestId("row-status")).toHaveText("Pending")
    const saved = await db.supplierMonthlyTarget.findFirstOrThrow({ where: { supplierId: fx.commissionSupplier.id, month: MONTH } })
    expect(saved.targetUnits).toBe(2)
    expect(await receivedTotal()).toBe(0)

    // The two bikes behind the row are listed, both counted.
    await row(page).getByRole("button", { name: "Show details" }).click()
    await expect(page.getByTestId("commission-bikes")).toContainText(fx.commissionBikes[0])
    await expect(page.getByTestId("commission-bikes")).toContainText(fx.commissionBikes[1])
    await close()
  })

  test("a partial receipt makes it Partly received; the rest makes it Received", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await page.goto(PAGE_URL)
    await record(page, 30000, "TRF-COM-1")
    await expect(row(page).getByTestId("row-received")).toHaveText("Rs. 30,000", { timeout: 60_000 })
    await expect(row(page).getByTestId("row-status")).toHaveText("Partly received")
    await expect(row(page).getByTestId("row-expected")).toHaveText("Rs. 65,000")
    expect(await receivedTotal()).toBe(30000)

    // The dialog suggests the amount still to receive; take it.
    await row(page).getByTestId("record-received").click()
    const dialog = page.getByRole("dialog", { name: "Record commission received" })
    await expect(dialog.locator("#cr-amount")).toHaveValue("35000")
    await dialog.locator("#cr-ref").fill("TRF-COM-2")
    await dialog.getByTestId("confirm-receipt").click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    await expect(row(page).getByTestId("row-status")).toHaveText("Received", { timeout: 60_000 })
    expect(await receivedTotal()).toBe(65000)

    // Both receipts are kept (several per month are allowed) with their references.
    const receipts = await db.supplierCommissionReceipt.findMany({
      where: { organizationId: fx.orgId, supplierId: fx.commissionSupplier.id, month: MONTH },
      orderBy: { createdAt: "asc" },
    })
    expect(receipts.map((r) => [r.amount, r.reference, r.method])).toEqual([
      [30000, "TRF-COM-1", "BankTransfer"],
      [35000, "TRF-COM-2", "BankTransfer"],
    ])
    await close()
  })

  test("a receipt can be voided with a reason: the row goes back to Partly received", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await page.goto(PAGE_URL)
    await row(page).getByRole("button", { name: "Show details" }).click()
    const receipts = page.getByTestId("commission-receipts")
    await receipts.getByRole("button", { name: /Void/ }).last().click()
    const dialog = page.getByRole("dialog", { name: "Void receipt" })
    await dialog.locator("#cr-reason").fill("Entered against the wrong month")
    await dialog.getByTestId("confirm-receipt").click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    await expect(row(page).getByTestId("row-status")).toHaveText("Partly received", { timeout: 60_000 })
    // The voided receipt stays in the history with its reason, and no longer counts as received.
    const voided = await db.supplierCommissionReceipt.findFirstOrThrow({
      where: { organizationId: fx.orgId, supplierId: fx.commissionSupplier.id, month: MONTH, status: "VOIDED" },
    })
    expect(voided.voidReason).toBe("Entered against the wrong month")
    expect(await receivedTotal()).toBe(65000 - voided.amount)
    await close()
  })

  test("owner only: managers and cashiers cannot open it or record a receipt", async ({ browser }) => {
    for (const role of ["branchManager", "cashier"] as const) {
      const { page, close } = await pageAs(browser, role)
      await page.goto(PAGE_URL)
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).not.toBe(PAGE_URL)
      await expect(page.getByRole("link", { name: "Supplier Commission" })).toHaveCount(0)
      await close()
    }

    const owner = await pageAs(browser, "owner")
    await owner.page.goto(PAGE_URL)
    await expect(row(owner.page)).toBeVisible({ timeout: 60_000 })
    const manager = await pageAs(browser, "branchManager")
    await manager.page.goto("/dashboard")
    const before = await db.supplierCommissionReceipt.count({ where: { organizationId: fx.orgId } })
    const refused = await callServerAction(
      manager.page,
      "recordCommissionReceipt",
      [{ supplierId: fx.commissionSupplier.id, month: MONTH, receivedAt: new Date().toISOString().slice(0, 10), amount: 1000, method: "Cash", reference: "DENIED", note: "", confirmOver: true }],
      owner.page,
    )
    expect(refused).toContain('"success":false')
    expect(await db.supplierCommissionReceipt.count({ where: { organizationId: fx.orgId } })).toBe(before)
    await manager.close()
    await owner.close()
  })

  test("tenant isolation: another dealership's owner does not see this supplier", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "otherOwner")
    await page.goto(PAGE_URL)
    await expect(page.getByRole("heading", { name: "Supplier Commission" })).toBeVisible({ timeout: 60_000 })
    await expect(page.getByText(SUPPLIER)).toHaveCount(0)
    await close()
  })
})
