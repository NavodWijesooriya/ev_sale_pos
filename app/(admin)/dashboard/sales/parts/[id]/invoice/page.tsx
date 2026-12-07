import { connection } from "next/server"
import { notFound, redirect } from "next/navigation"
import { PartsSaleInvoice } from "@/components/sales/parts-sale-invoice"
import { getAuthSession } from "@/lib/auth"
import { branchFilter, hasPermission } from "@/lib/permissions"
import { prisma } from "@/lib/prisma"
import { FALLBACK_SECONDARY_COLOR, resolveInvoiceWebsite, safeBrandColor } from "@/lib/invoice-branding"

export const instant = false

export const metadata = { title: "Parts Sale Receipt | Ev Sale Pos" }

export default async function PartsSaleInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await connection()
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/sales/parts")
  if (!hasPermission(session.user, "CREATE_SALE")) redirect("/dashboard")
  const { id } = await params

  const sale = await prisma.partsSale.findFirst({
    where: { id, organizationId: session.user.organizationId, ...branchFilter(session.user) },
    include: {
      lines: { orderBy: { createdAt: "asc" } },
      organization: {
        select: {
          id: true,
          businessName: true,
          phone: true,
          logoUrl: true,
          legalName: true,
          brNumber: true,
          vatNumber: true,
          email: true,
          website: true,
          invoiceTerms: true,
          customDomain: true,
          subdomain: true,
          address: true,
          phone2: true,
          tagline: true,
          primaryColor: true,
          secondaryColor: true,
        },
      },
      branch: { select: { name: true, location: true, contactNumber: true } },
    },
  })
  if (!sale) notFound()

  return (
    <PartsSaleInvoice
      canCancel={hasPermission(session.user, "CANCEL_SALE")}
      sale={{
        id: sale.id,
        invoiceNumber: sale.invoiceNumber,
        saleDate: sale.saleDate,
        customerName: sale.customerName,
        customerPhone: sale.customerPhone,
        soldByName: sale.soldByName,
        paymentMethod: sale.paymentMethod,
        note: sale.note,
        status: sale.status,
        cancelledAt: sale.cancelledAt,
        cancelReason: sale.cancelReason,
        totalAmount: sale.totalAmount,
        organization: {
          id: sale.organization.id,
          businessName: sale.organization.businessName,
          phone: sale.organization.phone,
          logoUrl: sale.organization.logoUrl,
          legalName: sale.organization.legalName,
          brNumber: sale.organization.brNumber,
          vatNumber: sale.organization.vatNumber,
          email: sale.organization.email,
          websiteDisplay: resolveInvoiceWebsite({
            website: sale.organization.website,
            customDomain: sale.organization.customDomain,
            subdomain: sale.organization.subdomain,
            platformRootDomain: process.env.PLATFORM_ROOT_DOMAIN,
          }),
          invoiceTerms: sale.organization.invoiceTerms,
          address: sale.organization.address,
          phone2: sale.organization.phone2,
          tagline: sale.organization.tagline,
          primaryColor: safeBrandColor(sale.organization.primaryColor),
          secondaryColor: safeBrandColor(sale.organization.secondaryColor, FALLBACK_SECONDARY_COLOR),
        },
        branch: sale.branch,
        lines: sale.lines.map((l) => ({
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
