"use server"

import { headers } from "next/headers"
import { revalidatePath } from "next/cache"
import { CustomerCategory, CustomerType, Prisma } from "@prisma/client"
import { z } from "zod"
import { generateNextCustomerCrn } from "@/lib/customer-crn"
import { getHostContext } from "@/lib/host-tenant"
import { prisma } from "@/lib/prisma"

/**
 * Public "Book a test ride" and "Enquire" forms of the dealer website. Each submission becomes a CRM lead
 * (Customer, lead source "Website") in the dealership that owns the site, plus a booked test ride when a model and a
 * showroom were chosen. Anyone on the internet can call this, so:
 *   - a hidden honeypot field silently drops simple bots,
 *   - a per-visitor rate limit (in memory) and a per-phone / per-dealership limit (database) stop floods,
 *   - the dealership always comes from the site address, and the model / showroom must belong to it.
 */

export type LeadKind = "test-ride" | "enquiry"
export type LeadResult = { success: true; message: string } | { success: false; error: string }

const inputSchema = z.object({
  slug: z.string().trim().min(1).max(200),
  kind: z.enum(["test-ride", "enquiry"]),
  name: z.string().trim().min(2, "Please enter your name.").max(100),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[\d\s-]{9,16}$/, "Please enter a valid phone number.")
    .transform((v) => v.replace(/[\s-]/g, "")),
  email: z.string().trim().max(200).optional().default(""),
  modelId: z.string().trim().max(80).optional().default(""),
  branchId: z.string().trim().max(80).optional().default(""),
  date: z.string().trim().max(20).optional().default(""),
  message: z.string().trim().max(600).optional().default(""),
  /** Honeypot: real visitors never see or fill this. */
  website: z.string().max(200).optional().default(""),
})

const WINDOW_MS = 10 * 60 * 1000
const MAX_PER_WINDOW = 5
const hits = new Map<string, number[]>()

/** Per-visitor limit kept in memory (best effort on serverless); the database limits below always apply. */
function tooManyRecently(key: string): boolean {
  const now = Date.now()
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS)
  if (recent.length >= MAX_PER_WINDOW) {
    hits.set(key, recent)
    return true
  }
  recent.push(now)
  hits.set(key, recent)
  if (hits.size > 5000) {
    for (const [k, times] of hits) if (times.every((t) => now - t >= WINDOW_MS)) hits.delete(k)
  }
  return false
}

function validDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T00:00:00.000Z`)
  if (Number.isNaN(date.getTime())) return null
  const today = new Date()
  today.setUTCHours(0, 0, 0, 0)
  const limit = new Date(today.getTime() + 90 * 24 * 3600 * 1000)
  // Be generous about the visitor's time zone: allow yesterday in UTC.
  return date.getTime() >= today.getTime() - 24 * 3600 * 1000 && date <= limit ? date : null
}

export async function submitStorefrontLead(raw: z.input<typeof inputSchema>): Promise<LeadResult> {
  try {
    const parsed = inputSchema.safeParse(raw)
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Please check the form." }
    const input = parsed.data

    // Bot filled the hidden field: pretend it worked.
    if (input.website) return { success: true, message: "Thank you! We will call you shortly." }

    if (input.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) {
      return { success: false, error: "Please enter a valid email address." }
    }

    const h = await headers()
    const ip = (h.get("x-forwarded-for") || "").split(",")[0].trim() || h.get("x-real-ip") || "unknown"
    if (tooManyRecently(`${ip}`)) {
      return { success: false, error: "Too many requests. Please wait a few minutes or call us directly." }
    }

    // The dealership: from the site address. On a custom domain it can only be that domain's dealership.
    const slug = decodeURIComponent(input.slug).toLowerCase()
    const org = await prisma.organization.findFirst({
      where: {
        OR: [
          { subdomain: { equals: slug, mode: "insensitive" } },
          { domain: { equals: slug, mode: "insensitive" } },
          { customDomain: { equals: slug, mode: "insensitive" } },
        ],
      },
      select: { id: true, subscriptionStatus: true },
    })
    const host = await getHostContext()
    if (!org || org.subscriptionStatus === "Suspended" || (host.organizationId && host.organizationId !== org.id)) {
      return { success: false, error: "This website is not accepting requests right now." }
    }

    const since = new Date(Date.now() - 60 * 60 * 1000)
    const [samePhone, allRecent] = await Promise.all([
      prisma.customer.count({ where: { organizationId: org.id, leadSource: "Website", phone: input.phone, createdAt: { gte: since } } }),
      prisma.customer.count({ where: { organizationId: org.id, leadSource: "Website", createdAt: { gte: since } } }),
    ])
    if (samePhone >= 3 || allRecent >= 120) {
      return { success: false, error: "We already have your request. Our team will call you shortly." }
    }

    const [model, branch] = await Promise.all([
      input.modelId
        ? prisma.vehicleModel.findFirst({ where: { id: input.modelId, organizationId: org.id }, select: { id: true, brand: true, modelName: true } })
        : null,
      input.branchId
        ? prisma.branch.findFirst({ where: { id: input.branchId, organizationId: org.id }, select: { id: true, name: true } })
        : null,
    ])
    if (input.modelId && !model) return { success: false, error: "Please choose a model from the list." }
    if (input.branchId && !branch) return { success: false, error: "Please choose a showroom from the list." }

    const date = input.date ? validDate(input.date) : null
    if (input.date && !date) return { success: false, error: "Please choose a date within the next 90 days." }
    if (input.kind === "test-ride" && !date) return { success: false, error: "Please choose your preferred date." }

    const interested = model ? `${model.brand} ${model.modelName}` : null
    const notes = [
      input.kind === "test-ride" ? "Website: test ride booking request." : "Website: enquiry.",
      branch ? `Preferred showroom: ${branch.name}.` : null,
      date ? `Preferred date: ${input.date}.` : null,
      input.message ? `Message: ${input.message}` : null,
    ]
      .filter(Boolean)
      .join(" ")

    // The next customer number is read then used, so two simultaneous leads can collide: try again a few times.
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await prisma.$transaction(async (tx) => {
          const crn = await generateNextCustomerCrn(tx)
          const customer = await tx.customer.create({
            data: {
              organizationId: org.id,
              category: CustomerCategory.CRM,
              customerType: CustomerType.CRM,
              name: input.name,
              phone: input.phone,
              email: input.email || null,
              interestedModel: interested,
              quantity: 1,
              testRide: input.kind === "test-ride",
              leadSource: "Website",
              websiteSource: "Storefront",
              firstCallNote: notes,
              crn,
            },
            select: { id: true },
          })
          if (input.kind === "test-ride" && model && branch && date) {
            await tx.testRide.create({
              data: {
                organizationId: org.id,
                customerId: customer.id,
                vehicleModelId: model.id,
                branchId: branch.id,
                scheduledDate: date,
                timeSlot: "To be confirmed",
              },
            })
          }
        })
        revalidatePath("/dashboard/customers/crm")
        revalidatePath("/dashboard/customers")
        return {
          success: true,
          message: input.kind === "test-ride" ? "Test ride requested! We will call you to confirm the time." : "Thank you! We will call you shortly.",
        }
      } catch (error) {
        const collision = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
        if (!collision || attempt === 3) throw error
      }
    }
    return { success: false, error: "Something went wrong. Please try again." }
  } catch (error) {
    console.error("submitStorefrontLead error:", error)
    return { success: false, error: "Something went wrong. Please try again or call us." }
  }
}
