import type { Page } from "@playwright/test"
import { test, expect, loadFixtures, pageAs } from "../fixtures"
import { db } from "../db"

const fx = loadFixtures()
const stamp = Date.now().toString().slice(-7)
const NEW_NIC = `95${stamp}V`
const NEW_NAME = `E2E Quick Customer ${stamp}`

/** Open New Sale and the "New customer" dialog. */
async function openQuickAdd(page: Page) {
  await page.goto("/dashboard/sales/new")
  await page.getByTestId("new-customer-button").click()
  const dialog = page.getByRole("dialog", { name: "New customer" })
  await expect(dialog).toBeVisible()
  return dialog
}

async function fillQuick(dialog: ReturnType<Page["getByRole"]>, v: { name: string; nic: string; phone?: string; address?: string }) {
  await dialog.locator("#qc-name").fill(v.name)
  await dialog.locator("#qc-nic").fill(v.nic)
  await dialog.locator("#qc-phone").fill(v.phone ?? "0771230000")
  await dialog.locator("#qc-address").fill(v.address ?? "12 Quick Street, Colombo")
}

test.describe.serial("POS: quick-add customer and the bike's own price", () => {
  test("New customer saves the customer and selects it for the sale", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "cashier")
    const dialog = await openQuickAdd(page)
    // Name, NIC / passport, phone and address are required (the browser blocks an empty form).
    await dialog.getByTestId("save-quick-customer").click()
    expect(await dialog.locator("#qc-name").evaluate((el: HTMLInputElement) => el.validity.valueMissing)).toBe(true)
    expect(await db.customer.count({ where: { organizationId: fx.orgId, nic: NEW_NIC } })).toBe(0)

    await fillQuick(dialog, { name: NEW_NAME, nic: NEW_NIC })
    await dialog.getByTestId("save-quick-customer").click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })

    const saved = await db.customer.findFirstOrThrow({ where: { organizationId: fx.orgId, nic: NEW_NIC } })
    expect(saved).toMatchObject({ name: NEW_NAME, phone: "0771230000", address: "12 Quick Street, Colombo" })
    // The new customer is already selected in the sale form.
    await expect(page.getByRole("combobox", { name: "Customer" })).toHaveAttribute("placeholder", NEW_NAME)
    await close()
  })

  test("a NIC that already exists shows that customer, creates nothing, and can be used for the sale", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "cashier")
    const existing = fx.customers.duplicateNic
    const before = await db.customer.count({ where: { organizationId: fx.orgId } })
    const dialog = await openQuickAdd(page)
    await fillQuick(dialog, { name: "Somebody Else Entirely", nic: existing.nic.toLowerCase() })
    await dialog.getByTestId("save-quick-customer").click()

    const exists = dialog.getByTestId("quick-customer-exists")
    await expect(exists).toBeVisible({ timeout: 60_000 })
    await expect(exists).toContainText("Customer already exists")
    await expect(exists).toContainText(existing.name)
    expect(await db.customer.count({ where: { organizationId: fx.orgId } })).toBe(before)
    expect(await db.customer.count({ where: { organizationId: fx.orgId, name: "Somebody Else Entirely" } })).toBe(0)

    await exists.getByTestId("use-existing-customer").click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    await expect(page.getByRole("combobox", { name: "Customer" })).toHaveAttribute("placeholder", existing.name)
    expect(await db.customer.count({ where: { organizationId: fx.orgId } })).toBe(before)
    await close()
  })

  test("the NIC match ignores letter case", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    const dialog = await openQuickAdd(page)
    await fillQuick(dialog, { name: "Case Insensitive Check", nic: fx.customers.cashSale.nic.toLowerCase() })
    await dialog.getByTestId("save-quick-customer").click()
    await expect(dialog.getByTestId("quick-customer-exists")).toContainText(fx.customers.cashSale.name, { timeout: 60_000 })
    await close()
  })

  test("the bike is sold at its GRN unit cost, not the current model price", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    const bike = fx.priceBike
    await page.goto("/dashboard/sales/new")
    const customer = page.getByRole("combobox", { name: "Customer" })
    await customer.click()
    await customer.fill(fx.customers.priceBuyer.name)
    await page.getByRole("option", { name: new RegExp(fx.customers.priceBuyer.name) }).first().click()

    const vehicle = page.getByRole("combobox", { name: "Available vehicle" })
    await vehicle.click()
    await vehicle.fill(bike.chassis)
    const option = page.getByRole("option", { name: new RegExp(bike.chassis) }).first()
    // The list shows the bike's own price...
    await expect(option).toContainText("450,000")
    await expect(option).not.toContainText("500,000")
    await option.click()
    // ...and says the model has moved on since the bike was received.
    await expect(page.getByTestId("price-note")).toContainText("Model price is now Rs. 500,000")
    await expect(page.getByTestId("price-note")).toContainText("this bike's supplier price is Rs. 450,000")

    await page.getByRole("button", { name: /Complete Sale/ }).click()
    await page.waitForURL(/\/dashboard\/sales\/[^/]+\/invoice/, { timeout: 60_000 })
    const saleId = page.url().match(/sales\/([^/]+)\/invoice/)![1]
    const item = await db.saleItem.findFirstOrThrow({ where: { saleId } })
    expect(item.price).toBe(bike.grnCost)
    const sale = await db.sale.findUniqueOrThrow({ where: { id: saleId } })
    expect(sale.customerId).toBe(fx.customers.priceBuyer.id)
    await close()
  })

  test("old stock without a GRN price falls back to the model price and says so", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await page.goto("/dashboard/sales/new")
    const vehicle = page.getByRole("combobox", { name: "Available vehicle" })
    await vehicle.click()
    await vehicle.fill("E2E-STOCK-B-01")
    const option = page.getByRole("option", { name: /E2E-STOCK-B-01/ }).first()
    await expect(option).toContainText("500,000")
    await option.click()
    await expect(page.getByTestId("price-fallback")).toContainText("No GRN price recorded for this bike: using the model price.")
    await close()
  })
})
