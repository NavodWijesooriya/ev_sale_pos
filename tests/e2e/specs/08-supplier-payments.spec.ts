import type { Page } from "@playwright/test"
import { test, expect, loadFixtures, pageAs } from "../fixtures"
import { db } from "../db"
import { callServerAction } from "../helpers"
import { PAYMENTS_URL, balanceOf, bikeRow, chequeRow, fillPayDialog, findBike, money, openBulkPay, paymentsOf, payBike } from "../supplier"

const fx = loadFixtures()
const B = fx.supplierBikes
const TOTAL = B.full.total // unit price + default RMV charge, the same for every seeded bike

/** The status pill of a bike row ("Not due", "Due", "Partly paid", "Paid", "Overpaid"). */
const status = (page: Page, chassis: string) => bikeRow(page, chassis).locator("td:nth-last-child(2)")

const audits = (action: string) => db.auditLog.count({ where: { organizationId: fx.orgId, action } })

test.describe.serial("supplier payments (per bike)", () => {
  test("a bike in stock is Not due; a sold unpaid bike is Due with unit price + RMV as its value", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await findBike(page, B.notDue.chassis)
    await expect(status(page, B.notDue.chassis)).toContainText("Not due")
    await expect(bikeRow(page, B.notDue.chassis)).toContainText("In stock")

    await findBike(page, B.full.chassis)
    const row = bikeRow(page, B.full.chassis)
    await expect(status(page, B.full.chassis)).toContainText("Due")
    await expect(row).toContainText(money(B.full.unitPrice)) // unit price
    await expect(row).toContainText(money(B.full.rmvCharge)) // the default RMV charge from Settings
    await expect(row).toContainText(money(TOTAL)) // total value; balance is the same while nothing is paid
    expect(await balanceOf(B.full.chassis)).toEqual({ total: TOTAL, paid: 0, balance: TOTAL })
    await close()
  })

  test("a full payment makes the bike Paid with a zero balance", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await payBike(page, B.full.chassis, { method: "BankTransfer", reference: "TRF-SB-FULL" })
    expect(await balanceOf(B.full.chassis)).toEqual({ total: TOTAL, paid: TOTAL, balance: 0 })
    const [payment] = await paymentsOf(B.full.chassis)
    expect(payment).toMatchObject({ amount: TOTAL, method: "BankTransfer", referenceNo: "TRF-SB-FULL", status: "ACTIVE", wasAdvance: false, wasOverpay: false })
    expect(payment.batchId).toBeNull()

    await findBike(page, B.full.chassis)
    await expect(status(page, B.full.chassis)).toContainText("Paid")
    // Paid bikes leave the default "Due" view.
    await page.goto(PAYMENTS_URL)
    await page.locator("#f-search").fill(B.full.chassis)
    await expect(page.getByText("No bikes match these filters.")).toBeVisible({ timeout: 60_000 })
    await close()
  })

  test("a partial payment leaves the bike Partly paid with the right balance", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await payBike(page, B.partial.chassis, { method: "Cash", amounts: { [B.partial.chassis]: 40000 } })
    expect(await balanceOf(B.partial.chassis)).toEqual({ total: TOTAL, paid: 40000, balance: TOTAL - 40000 })

    await findBike(page, B.partial.chassis)
    await expect(status(page, B.partial.chassis)).toContainText("Partly paid")
    await expect(bikeRow(page, B.partial.chassis)).toContainText(money(TOTAL - 40000))
    // It is still outstanding, so the default view keeps it.
    await page.goto(PAYMENTS_URL)
    await page.locator("#f-search").fill(B.partial.chassis)
    await expect(bikeRow(page, B.partial.chassis)).toBeVisible({ timeout: 60_000 })
    await close()
  })

  test("one bulk payment for 2 sold bikes is saved as one line per bike", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await openBulkPay(page, "E2E-SB-BULK", [B.bulkA.chassis, B.bulkB.chassis])
    const dialog = await fillPayDialog(page, { method: "BankTransfer", reference: "TRF-SB-BULK" })
    await expect(dialog).toContainText(`Total payment: ${money(2 * TOTAL)}`)
    await dialog.getByRole("button", { name: "Record payment" }).click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })

    const [a, b] = [await paymentsOf(B.bulkA.chassis), await paymentsOf(B.bulkB.chassis)]
    expect(a).toHaveLength(1)
    expect(b).toHaveLength(1)
    expect(a[0].batchId).not.toBeNull()
    expect(a[0].batchId).toBe(b[0].batchId)
    expect([a[0].amount, b[0].amount]).toEqual([TOTAL, TOTAL])
    expect((await balanceOf(B.bulkA.chassis)).balance).toBe(0)
    expect((await balanceOf(B.bulkB.chassis)).balance).toBe(0)
    await close()
  })

  test("an overpayment needs a confirmation, then shows as Overpaid", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    const row = await findBike(page, B.over.chassis)
    await row.getByRole("button", { name: "Pay", exact: true }).click()
    const dialog = await fillPayDialog(page, { method: "BankTransfer", amounts: { [B.over.chassis]: TOTAL + 20000 } })
    await expect(dialog).toContainText("This pays more than the balance")
    await expect(dialog.getByRole("button", { name: "Record payment" })).toBeDisabled()
    expect(await paymentsOf(B.over.chassis)).toHaveLength(0)

    await dialog.locator("#sbp-over").check()
    await dialog.getByRole("button", { name: "Record payment" }).click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    const [payment] = await paymentsOf(B.over.chassis)
    expect(payment).toMatchObject({ amount: TOTAL + 20000, wasOverpay: true, wasAdvance: false })

    await findBike(page, B.over.chassis)
    await expect(status(page, B.over.chassis)).toContainText("Overpaid")
    await close()
  })

  test("paying a bike that is not sold yet is an advance: confirmed first, and the bike stays Not due", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    const row = await findBike(page, B.advance.chassis)
    await row.getByRole("button", { name: "Pay", exact: true }).click()
    const dialog = await fillPayDialog(page, { method: "Cash", amounts: { [B.advance.chassis]: 30000 } })
    await expect(dialog).toContainText("has not been sold yet")
    await expect(dialog.getByRole("button", { name: "Record payment" })).toBeDisabled()
    expect(await paymentsOf(B.advance.chassis)).toHaveLength(0)

    await dialog.locator("#sbp-advance").check()
    await dialog.getByRole("button", { name: "Record payment" }).click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    const [payment] = await paymentsOf(B.advance.chassis)
    expect(payment).toMatchObject({ amount: 30000, wasAdvance: true, wasOverpay: false })

    await findBike(page, B.advance.chassis)
    await expect(status(page, B.advance.chassis)).toContainText("Not due")
    await expect(status(page, B.advance.chassis)).toContainText(`Advance paid ${money(30000)}`)
    await close()
  })

  test("a payment can be edited and voided with a reason; the bike's balance follows", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await payBike(page, B.editVoid.chassis, { method: "BankTransfer", reference: "TRF-SB-EV", amounts: { [B.editVoid.chassis]: 50000 } })
    expect((await balanceOf(B.editVoid.chassis)).paid).toBe(50000)

    const row = await findBike(page, B.editVoid.chassis)
    await row.getByRole("button", { name: `Payment history of ${B.editVoid.chassis}` }).click()
    await page.getByRole("button", { name: "Edit", exact: true }).click()
    const edit = page.getByRole("dialog", { name: "Edit payment" })
    await edit.locator("#ep-amount").fill("60000")
    await edit.locator("#ep-reason").fill("Amount typed wrong")
    await edit.getByRole("button", { name: "Save changes" }).click()
    await expect(edit).toBeHidden({ timeout: 60_000 })
    const [edited] = await paymentsOf(B.editVoid.chassis)
    expect(edited.amount).toBe(60000)
    expect(edited.editReason).toBe("Amount typed wrong")
    expect((await balanceOf(B.editVoid.chassis)).balance).toBe(TOTAL - 60000)

    await page.getByRole("button", { name: "Void", exact: true }).click()
    const voiding = page.getByRole("dialog", { name: "Void payment" })
    await voiding.locator("#vp-reason").fill("Paid twice by mistake")
    await voiding.getByRole("button", { name: "Void payment" }).click()
    await expect(voiding).toBeHidden({ timeout: 60_000 })
    const [voided] = await paymentsOf(B.editVoid.chassis)
    expect(voided).toMatchObject({ status: "VOIDED", voidReason: "Paid twice by mistake" })
    // The voided line stays in the history, but no longer counts as paid.
    expect(await balanceOf(B.editVoid.chassis)).toEqual({ total: TOTAL, paid: 0, balance: TOTAL })
    expect(await audits("SUPPLIER_BIKE_PAYMENT_VOIDED")).toBeGreaterThanOrEqual(1)
    await close()
  })

  test("one cheque for 2 bikes: Bounced voids both payments and both balances go back up", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    const CHEQUE = "CHQ-TWO-001"
    await openBulkPay(page, "E2E-SB-CHEQUE", [B.chequeA.chassis, B.chequeB.chassis])
    const dialog = await fillPayDialog(page, { method: "CHEQUE", reference: CHEQUE, bank: "E2E Bank" })
    await dialog.getByRole("button", { name: "Record payment" }).click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })

    // One cheque, one payment line per bike, both bikes paid.
    const cheque = await db.supplierBikeCheque.findFirstOrThrow({
      where: { organizationId: fx.orgId, chequeNumber: CHEQUE },
      include: { payments: true },
    })
    expect(cheque.status).toBe("ISSUED")
    expect(cheque.amount).toBe(2 * TOTAL)
    expect(cheque.payments).toHaveLength(2)
    expect((await balanceOf(B.chequeA.chassis)).balance).toBe(0)
    expect((await balanceOf(B.chequeB.chassis)).balance).toBe(0)

    // Issued -> Presented -> Bounced (a reason is required).
    let row = await chequeRow(page, CHEQUE)
    await expect(row).toContainText("2 bike(s)")
    await row.locator('[data-action="present"]').click()
    await expect.poll(async () => (await db.supplierBikeCheque.findUniqueOrThrow({ where: { id: cheque.id } })).status, { timeout: 60_000 }).toBe("PRESENTED")
    row = await chequeRow(page, CHEQUE)
    await row.locator('[data-action="bounce"]').click()
    const reason = page.getByRole("dialog")
    await expect(reason.getByTestId("confirm-cheque-change")).toBeDisabled()
    await reason.locator("#ch-reason").fill("Insufficient funds")
    await reason.getByTestId("confirm-cheque-change").click()
    await expect.poll(async () => (await db.supplierBikeCheque.findUniqueOrThrow({ where: { id: cheque.id } })).status, { timeout: 60_000 }).toBe("BOUNCED")

    // Both payment lines are voided, and the balances are back to what they owed before.
    const after = await db.supplierBikeCheque.findUniqueOrThrow({ where: { id: cheque.id }, include: { payments: true } })
    expect(after.statusReason).toBe("Insufficient funds")
    expect(after.payments.map((p) => p.status)).toEqual(["VOIDED", "VOIDED"])
    expect(await balanceOf(B.chequeA.chassis)).toEqual({ total: TOTAL, paid: 0, balance: TOTAL })
    expect(await balanceOf(B.chequeB.chassis)).toEqual({ total: TOTAL, paid: 0, balance: TOTAL })
    expect(
      (await db.supplierBikeChequeEvent.findMany({ where: { chequeId: cheque.id }, orderBy: { createdAt: "asc" } })).map((e) => `${e.fromStatus}>${e.toStatus}`),
    ).toEqual(["null>ISSUED", "ISSUED>PRESENTED", "PRESENTED>BOUNCED"])

    // The payments screen shows the bikes as Due again, flagged "Cheque bounced".
    await findBike(page, B.chequeA.chassis)
    await expect(status(page, B.chequeA.chassis)).toContainText("Due")
    await expect(bikeRow(page, B.chequeA.chassis).getByTestId("cheque-flag")).toContainText("Cheque bounced")
    await expect(bikeRow(page, B.chequeA.chassis)).toContainText(money(TOTAL))

    // Bounced is final: no action buttons, and a reload changes nothing.
    row = await chequeRow(page, CHEQUE)
    await expect(row.getByTestId("cheque-status")).toContainText("Bounced")
    await expect(row.locator("[data-action]")).toHaveCount(0)
    expect((await balanceOf(B.chequeB.chassis)).balance).toBe(TOTAL)
    await close()
  })

  test("the supplier ledger shows the payments and the reversals, and its closing balance matches the bikes", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await page.goto(`/dashboard/suppliers/reports?supplier=${fx.supplier.id}`)
    await expect(page.getByTestId("ledger-table")).toBeVisible({ timeout: 60_000 })
    // The bounced cheque left a payment line and a reversal for each of its 2 bikes.
    const reversals = page.locator('[data-testid="ledger-row"][data-type="REVERSAL"]')
    await expect(reversals.filter({ hasText: "Cheque CHQ-TWO-001" })).toHaveCount(2)

    // Closing balance = what sold bikes are worth minus every active payment to the supplier.
    const payables = await db.supplierBikePayable.findMany({
      where: { organizationId: fx.orgId, supplierId: fx.supplier.id },
      include: { payments: { where: { status: "ACTIVE" } } },
    })
    const soldIds = new Set(
      (await db.sale.findMany({ where: { organizationId: fx.orgId, vehicleId: { in: payables.map((p) => p.vehicleId) }, status: { not: "CANCELLED" } }, select: { vehicleId: true } })).map((s) => s.vehicleId),
    )
    const expected = payables.reduce(
      (sum, p) => sum + (soldIds.has(p.vehicleId) ? p.unitPrice + p.rmvCharge : 0) - p.payments.reduce((s, x) => s + x.amount, 0),
      0,
    )
    await expect(page.getByTestId("ledger-closing")).toHaveText(money(expected))
    await close()
  })

  test("permissions: no commission column without the owner; users without the permission are kept out", async ({ browser }) => {
    // The owner sees the supplier commission (information) column...
    const owner = await pageAs(browser, "owner")
    await owner.page.goto(PAYMENTS_URL)
    await expect(owner.page.getByRole("columnheader", { name: /Commission/ })).toBeVisible({ timeout: 60_000 })

    // ...a manager who may pay suppliers does not.
    const manager = await pageAs(browser, "branchManager")
    await manager.page.goto(PAYMENTS_URL)
    await expect(manager.page.getByRole("heading", { name: "Supplier Payments" })).toBeVisible({ timeout: 60_000 })
    await expect(manager.page.getByRole("columnheader", { name: /Commission/ })).toHaveCount(0)
    await expect(manager.page.getByText(/supplier commission/i)).toHaveCount(0)
    await manager.close()

    // A cashier and a user who only manages the supplier list (MANAGE_SUPPLIERS) cannot open the page.
    for (const role of ["cashier", "supplierViewer"] as const) {
      const other = await pageAs(browser, role)
      await other.page.goto(PAYMENTS_URL)
      await expect.poll(() => new URL(other.page.url()).pathname, { timeout: 30_000 }).not.toBe(PAYMENTS_URL)
      await other.close()
    }

    // The server refuses too (a hand-made request from a user without MANAGE_SUPPLIER_PAYMENTS).
    const viewer = await pageAs(browser, "supplierViewer")
    await viewer.page.goto("/dashboard/suppliers/list")
    await expect(viewer.page.getByRole("heading", { name: /Suppliers/ }).first()).toBeVisible({ timeout: 60_000 })
    const before = await db.supplierBikePayment.count({ where: { organizationId: fx.orgId } })
    const refused = await callServerAction(
      viewer.page,
      "recordSupplierBikePayments",
      [{ items: [{ payableId: B.viewer.payableId, amount: 1000 }], paymentDate: new Date().toISOString().slice(0, 10), method: "Cash", confirmAdvance: true }],
      owner.page,
    )
    expect(refused).toContain('"success":false')
    expect(refused).toMatch(/permission/i)
    expect(await db.supplierBikePayment.count({ where: { organizationId: fx.orgId } })).toBe(before)
    await viewer.close()
    await owner.close()
  })

  test("tenant isolation: another dealership's owner sees none of this supplier's bikes and cannot pay them", async ({ browser }) => {
    const other = await pageAs(browser, "otherOwner")
    await other.page.goto(PAYMENTS_URL)
    await expect(other.page.getByRole("heading", { name: "Supplier Payments" })).toBeVisible({ timeout: 60_000 })
    await other.page.locator("#f-status").selectOption("ALL")
    await other.page.locator("#f-search").fill("E2E-SB-")
    await expect(other.page.getByText("No bikes match these filters.")).toBeVisible({ timeout: 60_000 })
    await expect(other.page.getByText(fx.supplier.name)).toHaveCount(0)

    // Our supplier's page is not available to them, and a hand-made payment of our bike is refused.
    await other.page.goto(`/dashboard/suppliers/${fx.supplier.id}`)
    await expect(other.page.getByText(fx.supplier.name)).toHaveCount(0)
    await other.page.goto(PAYMENTS_URL)
    const owner = await pageAs(browser, "owner")
    await owner.page.goto(PAYMENTS_URL)
    const before = await db.supplierBikePayment.count({ where: { organizationId: fx.orgId } })
    const refused = await callServerAction(
      other.page,
      "recordSupplierBikePayments",
      [{ items: [{ payableId: B.viewer.payableId, amount: 1000 }], paymentDate: new Date().toISOString().slice(0, 10), method: "Cash", confirmAdvance: true }],
      owner.page,
    )
    expect(refused).toContain('"success":false')
    expect(await db.supplierBikePayment.count({ where: { organizationId: fx.orgId } })).toBe(before)
    await owner.close()
    await other.close()
  })
})
