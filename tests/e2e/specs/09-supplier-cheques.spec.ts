import { test, expect, loadFixtures, pageAs } from "../fixtures"
import { db } from "../db"
import { CHEQUES_URL, balanceOf, bikeRow, chequeRow, findBike, payBike } from "../supplier"

const fx = loadFixtures()
const B = fx.supplierBikes

const chequeByNumber = (chequeNumber: string) =>
  db.supplierBikeCheque.findFirstOrThrow({ where: { organizationId: fx.orgId, chequeNumber }, include: { payments: true } })

const events = async (chequeId: string) =>
  (await db.supplierBikeChequeEvent.findMany({ where: { chequeId }, orderBy: { createdAt: "asc" } })).map((e) => `${e.fromStatus}>${e.toStatus}`)

const statusOf = async (chequeNumber: string) => (await chequeByNumber(chequeNumber)).status

test.describe.serial("supplier cheques (bike payments)", () => {
  test("lifecycle: Issued -> Presented -> Cleared, with history and audit entries", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await payBike(page, B.chequeLife.chassis, { method: "CHEQUE", reference: "CHQ-LIFE-001", bank: "E2E Bank" })

    // A cheque payment counts against the bike as soon as it is issued.
    const cheque = await chequeByNumber("CHQ-LIFE-001")
    expect(cheque).toMatchObject({ status: "ISSUED", amount: B.chequeLife.total, bankName: "E2E Bank" })
    expect(cheque.payments).toHaveLength(1)
    expect(cheque.payments[0]).toMatchObject({ status: "ACTIVE", method: "CHEQUE", chequeId: cheque.id })
    expect((await balanceOf(B.chequeLife.chassis)).balance).toBe(0)

    let row = await chequeRow(page, "CHQ-LIFE-001")
    await expect(row.getByTestId("cheque-status")).toContainText(/issued/i)
    await row.locator('[data-action="present"]').click()
    await expect.poll(() => statusOf("CHQ-LIFE-001"), { timeout: 60_000 }).toBe("PRESENTED")

    row = await chequeRow(page, "CHQ-LIFE-001")
    await expect(row.getByTestId("cheque-status")).toContainText(/presented/i)
    await row.locator('[data-action="clear"]').click()
    await expect.poll(() => statusOf("CHQ-LIFE-001"), { timeout: 60_000 }).toBe("CLEARED")

    const done = await chequeByNumber("CHQ-LIFE-001")
    expect(done.clearedAt).not.toBeNull()
    expect(done.payments[0].status).toBe("ACTIVE") // clearing never changes the balance
    expect((await balanceOf(B.chequeLife.chassis)).balance).toBe(0)
    expect(await events(done.id)).toEqual(["null>ISSUED", "ISSUED>PRESENTED", "PRESENTED>CLEARED"])
    expect(await db.auditLog.count({ where: { organizationId: fx.orgId, action: "SUPPLIER_BIKE_CHEQUE_STATUS_CHANGED", entityId: done.id } })).toBe(2)

    // Cleared is final: no actions are offered.
    row = await chequeRow(page, "CHQ-LIFE-001")
    await expect(row.getByTestId("cheque-status")).toContainText(/cleared/i)
    await expect(row.locator("[data-action]")).toHaveCount(0)

    // A payment made by cheque is changed through the cheque, never edited or voided by hand.
    const bike = await findBike(page, B.chequeLife.chassis)
    await bike.getByRole("button", { name: `Payment history of ${B.chequeLife.chassis}` }).click()
    await expect(page.getByText("change it through the cheque")).toBeVisible()
    await expect(page.getByRole("button", { name: "Void", exact: true })).toHaveCount(0)
    await close()
  })

  test("cancelled: the payment is voided and the bike owes the full amount again", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await payBike(page, B.chequeCancel.chassis, { method: "CHEQUE", reference: "CHQ-CAN-001", bank: "E2E Bank" })
    expect((await balanceOf(B.chequeCancel.chassis)).balance).toBe(0)

    const row = await chequeRow(page, "CHQ-CAN-001")
    await row.locator('[data-action="cancel"]').click()
    const dialog = page.getByRole("dialog")
    await expect(dialog.getByTestId("confirm-cheque-change")).toBeDisabled() // a reason is required
    await dialog.locator("#ch-reason").fill("Cheque written in error")
    await dialog.getByTestId("confirm-cheque-change").click()
    await expect.poll(() => statusOf("CHQ-CAN-001"), { timeout: 60_000 }).toBe("CANCELLED")

    const cancelled = await chequeByNumber("CHQ-CAN-001")
    expect(cancelled.statusReason).toBe("Cheque written in error")
    expect(cancelled.payments[0].status).toBe("VOIDED")
    expect(await balanceOf(B.chequeCancel.chassis)).toEqual({ total: B.chequeCancel.total, paid: 0, balance: B.chequeCancel.total })
    expect(await events(cancelled.id)).toEqual(["null>ISSUED", "ISSUED>CANCELLED"])

    await findBike(page, B.chequeCancel.chassis)
    await expect(bikeRow(page, B.chequeCancel.chassis).getByTestId("cheque-flag")).toContainText("Cheque cancelled")
    await close()
  })

  test("a cheque number already issued to the supplier on the same bank is refused", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    const before = await db.supplierBikeCheque.count({ where: { organizationId: fx.orgId } })
    // CHQ-LIFE-001 (E2E Bank) was cleared above; reusing it must fail and leave no payment behind.
    const row = await findBike(page, B.advance.chassis)
    await row.getByRole("button", { name: "Pay", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "Pay supplier" })
    await dialog.locator("#sbp-method").selectOption("CHEQUE")
    await dialog.locator("#sbp-ref").fill("CHQ-LIFE-001")
    await dialog.locator("#sbp-bank").fill("E2E Bank")
    await dialog.locator("#sbp-advance").check()
    await dialog.getByRole("button", { name: "Record payment" }).click()
    await expect(page.getByText(/already issued to this supplier/i).first()).toBeVisible({ timeout: 60_000 })
    await expect(dialog).toBeVisible()
    expect(await db.supplierBikeCheque.count({ where: { organizationId: fx.orgId } })).toBe(before)
    await close()
  })

  test("only people with the supplier-payment permission can open Cheque Management", async ({ browser }) => {
    for (const role of ["cashier", "supplierViewer"] as const) {
      const { page, close } = await pageAs(browser, role)
      await page.goto(CHEQUES_URL)
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).not.toBe(CHEQUES_URL)
      await close()
    }
    const manager = await pageAs(browser, "branchManager")
    await manager.page.goto(CHEQUES_URL)
    await expect(manager.page.getByRole("heading", { name: "Cheque Management" })).toBeVisible({ timeout: 60_000 })
    await manager.close()
  })
})
