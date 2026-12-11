import { redactForUser } from "@/lib/redact"
import { connection } from "next/server"
import { notFound, redirect } from "next/navigation"
import { getAuthSession } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { PrintableInvoice } from "@/components/sales/printable-invoice"
import { FALLBACK_SECONDARY_COLOR, resolveInvoiceWebsite, safeBrandColor } from "@/lib/invoice-branding"

export const instant = false

export const metadata = {
  title: "EV Bike Sale Invoice & Receipt | Ev Sale Pos",
  description: "Official printable tax invoice and customer receipt for EV bike purchase",
}

interface InvoicePageProps {
  params: Promise<{
    saleId: string
  }>
}

export default async function InvoicePage({ params }: InvoicePageProps) {
  await connection()
  const session = await getAuthSession()

  if (!session?.user?.organizationId) {
    redirect("/login?callbackUrl=/dashboard/sales")
  }

  const { saleId } = await params

  if (!saleId) {
    notFound()
  }

  // Fetch full sale record strictly scoped to current tenant
  const saleRecord = await prisma.sale.findFirst({
    where: {
      id: saleId,
      organizationId: session.user.organizationId,
    },
    include: {
      organization: {
        select: {
          id: true,
          businessName: true,
          phone: true,
          logoUrl: true,
          subdomain: true,
          customDomain: true,
          legalName: true,
          brNumber: true,
          vatNumber: true,
          email: true,
          website: true,
          invoiceTerms: true,
          address: true,
          phone2: true,
          tagline: true,
          primaryColor: true,
          secondaryColor: true,
        },
      },
      deliveryOrder: { select: { doNumber: true } },
      payments: {
        orderBy: { createdAt: "asc" },
        select: { id: true, amount: true, paymentMethod: true, chequeNumber: true, bankName: true },
      },
      branch: {
        select: {
          id: true,
          name: true,
          location: true,
          contactNumber: true,
        },
      },
      customer: {
        select: {
          id: true,
          name: true,
          phone: true,
          nic: true,
          email: true,
          address: true,
        },
      },
      soldBy: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      },
      items: {
        include: {
          vehicle: {
            include: {
              vehicleModel: {
                select: {
                  brand: true,
                  modelName: true,
                  batteryCapacity: true,
                  range: true,
                },
              },
              grn: {
                select: { grnNumber: true },
              },
            },
          },
        },
      },
      financeDetail: true,
      insuranceCompany: { select: { name: true } },
      partLines: { orderBy: { createdAt: "asc" } },
      financeCompany: {
        select: {
          id: true,
          name: true,
          headOfficeAddress: true,
          contactNo: true,
        },
      },
      advancePayment: {
        select: {
          amount: true,
        },
      },
    },
  })

  // If sale does not exist or does not belong to this organization
  if (!saleRecord) {
    notFound()
  }

  // Commission figures are owner-only: stripped here so they never reach the browser (props and page payload).
  const sale = redactForUser(saleRecord, session.user)

  const { partLines, organization, payments, ...rest } = sale
  return (
    <PrintableInvoice
      sale={{
        ...rest,
        organization: {
          id: organization.id,
          businessName: organization.businessName,
          phone: organization.phone,
          logoUrl: organization.logoUrl,
          legalName: organization.legalName,
          brNumber: organization.brNumber,
          vatNumber: organization.vatNumber,
          email: organization.email,
          websiteDisplay: resolveInvoiceWebsite({
            website: organization.website,
            customDomain: organization.customDomain,
            subdomain: organization.subdomain,
            platformRootDomain: process.env.PLATFORM_ROOT_DOMAIN,
          }),
          invoiceTerms: organization.invoiceTerms,
          address: organization.address,
          phone2: organization.phone2,
          tagline: organization.tagline,
          primaryColor: safeBrandColor(organization.primaryColor),
          secondaryColor: safeBrandColor(organization.secondaryColor, FALLBACK_SECONDARY_COLOR),
        },
        payments,
        partLines: partLines.map((l) => ({
          id: l.id,
          sku: l.sku,
          itemName: l.itemName,
          itemType: l.itemType,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          discount: l.discount,
          lineTotal: l.lineTotal,
        })),
      }}
    />
  )
}
