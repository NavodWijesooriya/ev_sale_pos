import { test, expect, loadFixtures, pageAs } from "../fixtures"

const fx = loadFixtures()

test.describe("reports hub: stock aging", () => {
  test("bikes land in the 0-30 / 31-60 / 61-90 / 90+ buckets by the GRN received date", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await page.goto("/dashboard/reports/stock-aging")
    await expect(page.getByRole("heading", { name: "Stock aging" })).toBeVisible({ timeout: 60_000 })

    // The seed has exactly one bike of 120, 75, 45 and 10 days: one in each bucket.
    const totals = page.getByTestId("stock-aging-totals")
    for (const label of ["0–30 days", "31–60 days", "61–90 days", "90+ days"]) {
      await expect(totals.locator("div", { hasText: label }).first()).toBeVisible()
    }

    // Drill down from the branch row to its bikes.
    await page.getByRole("button", { name: "By branch" }).click()
    await page.getByRole("row").filter({ hasText: fx.branchA.name }).first().click()
    for (const bike of fx.agingBikes) {
      await expect(page.getByRole("row").filter({ hasText: bike.chassisNumber })).toContainText(String(bike.days))
    }
    await close()
  })

  test("a branch manager's aging report only covers their own branch", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "branchManager")
    await page.goto("/dashboard/reports/stock-aging")
    await expect(page.getByRole("heading", { name: "Stock aging" })).toBeVisible({ timeout: 60_000 })
    await page.getByRole("button", { name: "By branch" }).click()
    await page.getByRole("row").filter({ hasText: fx.branchA.name }).first().click()
    // Branch B's bike is never listed for a Branch A user.
    await expect(page.getByText("E2E-STOCK-B-01")).toHaveCount(0)
    await expect(page.getByRole("row").filter({ hasText: "E2E-AGE-120" })).toContainText(fx.branchA.name)
    await close()
  })
})

test.describe("reports hub: access", () => {
  test("a branch manager sees the hub and can open each report, but no owner-only card", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "branchManager")
    await page.goto("/dashboard/reports")
    await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeVisible({ timeout: 60_000 })
    for (const hidden of ["supplier-commission", "finance-commission", "profit-loss", "income-report", "audit-log", "bike-payables"]) {
      await expect(page.getByTestId(`report-card-${hidden}`)).toHaveCount(0)
    }
    for (const path of ["sales-overview", "daily-monthly", "sales-by-model", "sales-by-staff", "stock-aging", "parts-used", "service-income", "parts-sales"]) {
      await page.goto(`/dashboard/reports/${path}`)
      await expect(page.getByText("This page couldn’t load")).toHaveCount(0)
      await expect(page.getByRole("heading").first()).toBeVisible({ timeout: 60_000 })
    }
    await close()
  })

  test("the owner sees every category and the old ?tab= links redirect", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await page.goto("/dashboard/reports")
    for (const category of ["Sales", "Inventory", "Money in", "Money out", "Documents", "Commission", "Service", "Accounts", "Audit"]) {
      await expect(page.getByTestId(`report-category-${category}`)).toBeVisible({ timeout: 60_000 })
    }
    await page.goto("/dashboard/reports?tab=models")
    await expect(page).toHaveURL(/reports\/sales-by-model/)
    await close()
  })
})
