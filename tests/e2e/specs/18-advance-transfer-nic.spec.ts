import type { Page } from "@playwright/test"
import { test, expect, loadFixtures, pageAs } from "../fixtures"
import { db } from "../db"
import { callServerAction, chooseOption } from "../helpers"

const fx = loadFixtures()
const C = fx.customers

/** A different amount on every run, so the rows and records of this spec never mix with leftovers of an earlier run. */
function uniqueAmount(base: number) {
  return base + 1 + (Date.now() % 900)
}

const money = (n: number) => `Rs. ${n.toLocaleString("en-US")}`

async function seedAdvance(amount: number) {
  const staff = await db.user.findFirstOrThrow({ where: { organizationId: fx.orgId, role: "OrgAdmin" } })
  return db.advancePayment.create({
    data: {
      organizationId: fx.orgId,
      customerId: C.advFrom.id,
      nicNumber: C.advFrom.nic,
      bikeModel: "General advance",
      amount,
      branchId: fx.branchA.id,
      staffId: staff.id,
      paymentMethod: "Cash",
      paymentDetails: "Cash",
      status: "PENDING",
    },
  })
}

async function openTransferDialog(page: Page, customerName: string, amount: number) {
  await page.goto("/dashboard/sales/advances")
  const row = page.getByRole("row").filter({ hasText: customerName }).filter({ hasText: "Pending" }).filter({ hasText: money(amount) })
  await row.getByRole("button", { name: "Open menu" }).click()
  await page.getByRole("menuitem", { name: "Transfer Advance" }).click()
  const dialog = page.getByRole("dialog", { name: "Transfer Advance Balance" })
  await expect(dialog).toBeVisible()
  return dialog
}

const HOLDER_NIC = /Advance holder.s NIC \(full\)/

test.describe.serial("advance transfer from the table dialog needs the holder's full NIC", () => {
  let advanceId = ""
  let amount = 0

  test("the transfer needs the advance holder's full NIC; the receiver's NIC is shown read-only", async ({ browser }) => {
    amount = uniqueAmount(40000)
    const advance = await seedAdvance(amount)
    advanceId = advance.id
    const { page, close } = await pageAs(browser, "owner")
    const dialog = await openTransferDialog(page, C.advFrom.name, amount)
    await chooseOption(page, dialog.getByRole("combobox", { name: "Destination Customer" }), new RegExp(C.advTo.name))
    // The NIC verification appears once the destination is another customer: the holder types their NIC, the
    // receiver's NIC is only shown (nothing to type).
    await expect(dialog.getByLabel(HOLDER_NIC)).toBeVisible()
    await expect(dialog.getByTestId("receiver-nic")).toContainText(C.advTo.nic)
    await expect(dialog.getByLabel("Receiving customer NIC")).toHaveCount(0)

    const submit = dialog.getByRole("button", { name: "Confirm Advance Transfer" })
    const unchanged = async () => {
      const row = await db.advancePayment.findUniqueOrThrow({ where: { id: advanceId } })
      expect(row.status).toBe("PENDING")
      expect(row.amount).toBe(amount)
      expect(await db.advanceTransfer.count({ where: { fromAdvanceId: advanceId } })).toBe(0)
    }

    // The button stays off until the holder's full NIC is typed: nothing, someone else's NIC, a short or partial NIC.
    await expect(submit).toBeDisabled()
    for (const wrong of [C.advTo.nic, "910", C.advFrom.nic.slice(0, -1)]) {
      await dialog.getByLabel(HOLDER_NIC).fill(wrong)
      await expect(submit).toBeDisabled()
    }
    await unchanged()

    // A hand-made request without the right NIC is refused by the server too.
    const refused = await callServerAction(page, "transferAdvancePayment", [
      advanceId,
      { targetCustomerId: C.advTo.id, targetVehicleId: "", transferNote: "", sourceNic: C.advFrom.nic.slice(0, -1) },
    ])
    expect(refused).toMatch(/full NIC/i)
    await unchanged()
    await close()
  })

  test("with the holder's NIC verified the advance moves and the history is kept", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    const dialog = await openTransferDialog(page, C.advFrom.name, amount)
    await chooseOption(page, dialog.getByRole("combobox", { name: "Destination Customer" }), new RegExp(C.advTo.name))
    // The full NIC verifies even in lower case or with spaces (it is normalised before comparing).
    await dialog.getByLabel(HOLDER_NIC).fill(` ${C.advFrom.nic.slice(0, 4)} ${C.advFrom.nic.slice(4).toLowerCase()} `)
    await dialog.getByRole("button", { name: "Confirm Advance Transfer" }).click()

    await expect
      .poll(async () => (await db.advancePayment.findUniqueOrThrow({ where: { id: advanceId } })).status, { timeout: 90_000 })
      .toBe("TRANSFERRED")
    const transfer = await db.advanceTransfer.findFirstOrThrow({ where: { fromAdvanceId: advanceId } })
    expect(transfer.transferAmount).toBe(amount)
    expect(transfer.toCustomerId).toBe(C.advTo.id)
    const received = await db.advancePayment.findUniqueOrThrow({ where: { id: transfer.toAdvanceId! } })
    expect(received.customerId).toBe(C.advTo.id)
    expect(received.amount).toBe(amount)
    expect(received.status).toBe("PENDING")
    await close()
  })

  test("re-allocating an advance within the same customer needs no NIC", async ({ browser }) => {
    const sameAmount = uniqueAmount(15000)
    const advance = await seedAdvance(sameAmount)
    const { page, close } = await pageAs(browser, "owner")
    const dialog = await openTransferDialog(page, C.advFrom.name, sameAmount)
    await expect(dialog.getByLabel(HOLDER_NIC)).toHaveCount(0)
    // Same customer, different vehicle: allowed without NIC verification.
    await chooseOption(page, dialog.getByRole("combobox", { name: /Also change bike/ }), /E2E-STOCK-ADV-03/)
    await dialog.getByRole("button", { name: "Confirm Advance Transfer" }).click()
    await expect
      .poll(async () => (await db.advancePayment.findUniqueOrThrow({ where: { id: advance.id } })).status, { timeout: 90_000 })
      .toBe("TRANSFERRED")
    await close()
  })
})
