import { allLimited } from "@/lib/db-concurrency"
import { connection } from "next/server"
import { redirect } from "next/navigation"
import { getPOSInitialData } from "@/app/actions/sales"
import { getFinanceCompanies, getInsuranceCompanies } from "@/app/actions/finance"
import { getPosPartItems } from "@/app/actions/parts-sales"
import { NewSaleTabs } from "@/components/sales/new-sale-tabs"
import { PartsSaleForm } from "@/components/sales/parts-sale-form"
import {
  type CustomerData,
  type InStockVehicle,
  type FinanceInsuranceOption,
  type StaffOption,
  NewSaleForm,
} from "@/components/sales/new-sale-form"
import { getAuthSession } from "@/lib/auth"
import { loadSaleChargeSettings } from "@/lib/sale-charges"
import { loadFreeServiceSettings } from "@/lib/free-services-server"
import { loadActiveFreeItems } from "@/lib/free-items"
import { prisma } from "@/lib/prisma"

export const instant = false

export const metadata = {
  title: "New Sale | Ev Sale Pos",
  description: "Create a vehicle sale and complete customer checkout",
}

export default async function NewSalePage() {
  await connection()
  const session = await getAuthSession()
  if (!session?.user?.organizationId) {
    redirect("/login?callbackUrl=/dashboard/sales/new")
  }

  // Only the owner / platform admin may see commission rates, amounts or recipients.
  // Strip them server-side so they never reach a staff member's browser.
  const canManageCommission = ["OrgAdmin", "SuperAdmin"].includes(session.user.role)

  const [result, financeCompanies, insuranceCompanies, partItems] = await allLimited([
    () => getPOSInitialData(),
    () => getFinanceCompanies(),
    () => getInsuranceCompanies(),
    () => getPosPartItems().catch(() => []),
  ])

  if (!result.success) {
    throw new Error(result.error || "Unable to load point-of-sale data.")
  }

  const vehicles: InStockVehicle[] = result.data.vehicles.map((vehicle) => ({
    id: vehicle.id,
    chassisNumber: vehicle.chassisNumber,
    unitGrnNumber: (vehicle as any).unitGrnNumber ?? null,
    motorNumber: vehicle.motorNumber,
    batterySerialNumber: vehicle.batterySerialNumber,
    color: vehicle.color,
    purchasePrice: vehicle.purchasePrice,
    salePrice: vehicle.salePrice,
    priceSource: vehicle.priceSource,
    supplierUnitPrice: vehicle.supplierUnitPrice,
    branchId: vehicle.branchId,
    grnNumber: (vehicle as any).grn?.grnNumber ?? null,
    branch: {
      id: vehicle.branch.id,
      name: vehicle.branch.name,
      location: vehicle.branch.location,
    },
    vehicleModel: {
      id: vehicle.vehicleModel.id,
      brand: vehicle.vehicleModel.brand,
      modelName: vehicle.vehicleModel.modelName,
      imageUrl: vehicle.vehicleModel.imageUrl,
      batteryCapacity: vehicle.vehicleModel.batteryCapacity,
      range: vehicle.vehicleModel.rangePerCharge,
      defaultPrice: vehicle.vehicleModel.defaultPrice,
      minDownPayment: vehicle.vehicleModel.minDownPayment,
    },
  }))

  const customers: CustomerData[] = result.data.customers.map((customer) => ({
    id: customer.id,
    customerType: customer.customerType,
    name: customer.name,
    phone: customer.phone,
    email: customer.email,
    nic: customer.nic,
    tinNumber: customer.tinNumber,
    address: customer.address,
  }))

  const activeOffices = (offices: Array<{ id: string; name: string; isActive: boolean }>) =>
    offices.filter((office) => office.isActive).map(({ id, name }) => ({ id, name }))

  const financeOptions: FinanceInsuranceOption[] = financeCompanies.map((c) => ({
    id: c.id,
    name: c.name,
    defaultCommissionRate: canManageCommission ? c.defaultCommissionRate : null,
    offices: activeOffices(c.offices),
  }))

  const insuranceOptions: FinanceInsuranceOption[] = insuranceCompanies.map((c) => ({
    id: c.id,
    name: c.name,
    defaultCommissionRate: canManageCommission ? c.defaultCommissionRate : null,
    // Owner only: the Full insurance commission of this company (never sent to anyone else).
    fullInsuranceCommission: canManageCommission ? c.fullInsuranceCommission : null,
    offices: activeOffices(c.offices),
  }))

  const staffOptions: StaffOption[] = (canManageCommission ? ((result.data as any).staff ?? []) : []).map((s: any) => ({
    id: s.id,
    name: s.name,
    email: s.email,
    role: s.role,
  }))

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <header className="space-y-1 border-b pb-5">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
          Sales Management
        </p>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">New Sale (POS)</h1>
        <p className="text-sm text-muted-foreground">
          Sell a bike (with spare parts and accessories on the same invoice if you like), or sell parts and accessories on their own.
        </p>
      </header>
      <NewSaleTabs
        bikeSale={
      <NewSaleForm
        vehicles={vehicles}
        customers={customers}
        branches={result.data.branches.map(({ id, name, location }) => ({ id, name, location }))}
        financeCompanies={financeOptions}
        insuranceCompanies={insuranceOptions}
        staff={staffOptions}
        canManageCommission={canManageCommission}
        saleCharges={await loadSaleChargeSettings(prisma, session.user.organizationId)}
        defaultFreeServices={(await loadFreeServiceSettings(prisma, session.user.organizationId)).defaultFreeServices}
        freeItems={await loadActiveFreeItems(prisma, session.user.organizationId)}
        partItems={partItems}
      />
        }
        partsSale={
          <PartsSaleForm
            items={partItems}
            customers={customers.map(({ id, name, phone, nic }) => ({ id, name, phone, nic }))}
            branches={result.data.branches.map(({ id, name }) => ({ id, name }))}
            defaultBranchId={session.user.branchId ?? null}
          />
        }
      />
    </div>
  )
}
