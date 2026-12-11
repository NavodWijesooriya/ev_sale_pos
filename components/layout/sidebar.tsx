"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"
import {
  Coins,
  BarChart3,
  Building2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Cog,
  FileText,
  HandCoins,
  HelpCircle,
  LayoutDashboard,
  Landmark,
  PackageOpen,
  PanelLeft,
  PanelLeftClose,
  ShieldAlert,
  ShoppingCart,
  Settings,
  Users2,
  Wrench,
  Zap,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { hasAnyPermission, isOwner, type Permission } from "@/lib/permissions"
import { visibleSettingsSections } from "@/lib/settings-nav"

export interface NavItem {
  title: string
  href: string
  icon: React.ElementType
  badge?: string
  description?: string
  roles?: string[]
  /** Visible only to users holding at least one of these permissions (owners always do). */
  anyPermission?: Permission[]
  children?: NavChild[]
}

interface NavChild {
  title: string
  href?: string
  icon?: React.ElementType
  anyPermission?: Permission[]
  /** Hidden from everyone except the dealership owner. */
  ownerOnly?: boolean
  children?: NavChild[]
}

export const navigationItems: NavItem[] = [
  { title: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  {
    title: "Sales Management",
    href: "/dashboard/sales/new",
    icon: Coins,
    // Staff who may only record bank deposits still get this group, with just their own entry in it.
    anyPermission: ["CREATE_SALE", "MANAGE_BANK_DEPOSITS"],
    children: [
      { title: "New Sale (POS)", href: "/dashboard/sales/new", anyPermission: ["CREATE_SALE"] },
      { title: "Sales History", href: "/dashboard/sales/history", anyPermission: ["CREATE_SALE"] },
      { title: "Parts & Accessories Sales", href: "/dashboard/sales/parts", anyPermission: ["CREATE_SALE"] },
      { title: "Advance Payments", href: "/dashboard/sales/advances", anyPermission: ["CREATE_SALE"] },
      {
        title: "Advance Transfers & Reports",
        anyPermission: ["CREATE_SALE"],
        children: [
          { title: "Advance Reports", href: "/dashboard/sales/advances/reports" },
          { title: "Advance Transfers", href: "/dashboard/sales/advances/transfers" },
        ],
      },
      // Shown only to staff the owner has given the bank deposit permission.
      { title: "Bank Deposits", href: "/dashboard/finance/bank-deposits", anyPermission: ["MANAGE_BANK_DEPOSITS"] },
    ],
  },
  {
    title: "Finance Management",
    // Fallback only: the sidebar points the group at the first child the user can see.
    href: "/dashboard/finance/receivables",
    icon: Landmark,
    // No group-level role gate: each child is gated on its own so staff keep the links they hold permissions for.
    children: [
      { title: "Finance Receivables", href: "/dashboard/finance/receivables", anyPermission: ["MANAGE_FINANCE_RECEIVABLES"] },
      // The pages and server actions below are owner-only.
      { title: "Commission Reports", href: "/dashboard/finance/commissions", ownerOnly: true },
      { title: "Income Report", href: "/dashboard/reports/income", ownerOnly: true },
      { title: "Expenses", href: "/dashboard/finance/expenses", ownerOnly: true },
      { title: "Profit & Loss", href: "/dashboard/reports/profit-loss", ownerOnly: true },
      { title: "Finance Companies", href: "/dashboard/finance/companies", ownerOnly: true },
      { title: "Insurance Companies", href: "/dashboard/finance/insurance", ownerOnly: true },
    ],
  },
  {
    title: "Customers",
    href: "/dashboard/customers",
    icon: Users2,
    anyPermission: ["MANAGE_CUSTOMERS", "CREATE_SALE"],
    children: [
      { title: "CRM Customers", href: "/dashboard/customers/crm" },
      { title: "Sale Customers", href: "/dashboard/customers/sales" },
    ],
  },
  {
    title: "Received Documents",
    href: "/dashboard/documents/delivery-orders",
    icon: FileText,
    anyPermission: ["MANAGE_DOCUMENTS", "CREATE_SALE", "MANAGE_CUSTOMERS", "MANAGE_FINANCE_RECEIVABLES"],
    children: [
      { title: "Delivery Orders", href: "/dashboard/documents/delivery-orders" },
      { title: "RMV Documents", href: "/dashboard/documents/rmv" },
    ],
  },
  {
    title: "GRN Management",
    href: "/dashboard/grn",
    icon: ClipboardList,
    anyPermission: ["CREATE_GRN", "TRANSFER_STOCK", "VIEW_INVENTORY_COST"],
    children: [
      { title: "Create GRN", href: "/dashboard/grn/create" },
      { title: "GRN Report", href: "/dashboard/grn/report" },
      { title: "Current Bike Stock", href: "/dashboard/grn/stock" },
      { title: "Stock Transfers", href: "/dashboard/grn/transfers", anyPermission: ["TRANSFER_STOCK"] },
    ],
  },
  {
    title: "Spare Parts",
    href: "/dashboard/parts/spare-parts/items",
    icon: Cog,
    anyPermission: ["MANAGE_PARTS_CATALOGUE", "MANAGE_PARTS_STOCK"],
    children: [
      { title: "Items", href: "/dashboard/parts/spare-parts/items" },
      { title: "Stock", href: "/dashboard/parts/spare-parts/stock" },
      { title: "GRN", href: "/dashboard/parts/spare-parts/grn" },
      { title: "Stock Report", href: "/dashboard/reports/parts-stock?type=SPARE_PART" },
    ],
  },
  {
    title: "Accessories",
    href: "/dashboard/parts/accessories/items",
    icon: PackageOpen,
    anyPermission: ["MANAGE_PARTS_CATALOGUE", "MANAGE_PARTS_STOCK"],
    children: [
      { title: "Items", href: "/dashboard/parts/accessories/items" },
      { title: "Stock", href: "/dashboard/parts/accessories/stock" },
      { title: "GRN", href: "/dashboard/parts/accessories/grn" },
      { title: "Stock Report", href: "/dashboard/reports/parts-stock?type=ACCESSORY" },
    ],
  },
  {
    title: "Supplier Management",
    href: "/dashboard/suppliers",
    icon: HandCoins,
    anyPermission: ["MANAGE_SUPPLIERS", "MANAGE_SUPPLIER_PAYMENTS"],
    children: [
      { title: "Suppliers", href: "/dashboard/suppliers/list", anyPermission: ["MANAGE_SUPPLIERS"] },
      // Per bike: pay the supplier after the bike is sold.
      { title: "Supplier Payments", href: "/dashboard/suppliers/bike-payments", anyPermission: ["MANAGE_SUPPLIER_PAYMENTS"] },
      { title: "Parts Supplier Payments", href: "/dashboard/suppliers/parts-payments", anyPermission: ["MANAGE_SUPPLIER_PAYMENTS"] },
      { title: "Cheque Management", href: "/dashboard/suppliers/cheques", anyPermission: ["MANAGE_SUPPLIER_PAYMENTS"] },
      // Outside vendors are separate from suppliers.
      { title: "Outside Vendors", href: "/dashboard/suppliers/vendors", anyPermission: ["MANAGE_PARTS_CATALOGUE", "MANAGE_PARTS_STOCK"] },
      { title: "Vendor Purchases", href: "/dashboard/suppliers/vendor-purchases", anyPermission: ["MANAGE_PARTS_CATALOGUE", "MANAGE_PARTS_STOCK", "MANAGE_SUPPLIER_PAYMENTS"] },
      { title: "Supplier Reports", href: "/dashboard/suppliers/reports", anyPermission: ["MANAGE_SUPPLIER_PAYMENTS"] },
      // Dealership income: owner only (the page and server actions enforce it too).
      { title: "Supplier Commission", href: "/dashboard/suppliers/commission", ownerOnly: true },
    ],
  },
  {
    title: "Service Management",
    href: "/dashboard/services",
    icon: Wrench,
    anyPermission: ["MANAGE_WARRANTY_SERVICE"],
    children: [
      { title: "Service", href: "/dashboard/services" },
    ],
  },
  { title: "Reports", href: "/dashboard/reports", icon: BarChart3, anyPermission: ["VIEW_REPORTS"] },
  // The children are filled in from lib/settings-nav.ts for the signed-in user (sections, icons, same permission
  // rules as the pages). With nothing to show, the group disappears.
  { title: "Settings", href: "/dashboard/settings", icon: Settings, children: [] },
  { title: "Help Center", href: "/dashboard/help", icon: HelpCircle },
  { title: "Platform Admin", href: "/super-admin", icon: ShieldAlert, roles: ["SuperAdmin"] },
]

interface SidebarContentProps {
  organizationName?: string
  userRole?: string
  userPermissions?: string[]
  isCollapsed?: boolean
  onToggleCollapse?: () => void
  onNavigate?: () => void
}

export function SidebarContent({
  organizationName = "EV Dealership",
  userRole = "OrgAdmin",
  userPermissions = [],
  isCollapsed = false,
  onToggleCollapse,
  onNavigate,
}: SidebarContentProps) {
  const pathname = usePathname()
  const [customersExpanded, setCustomersExpanded] = React.useState(
    Boolean(pathname?.startsWith("/dashboard/customers/")),
  )
  const [documentsExpanded, setDocumentsExpanded] = React.useState(
    Boolean(pathname?.startsWith("/dashboard/documents/")),
  )
  const [grnExpanded, setGrnExpanded] = React.useState(
    Boolean(pathname?.startsWith("/dashboard/grn/")),
  )
  const [salesExpanded, setSalesExpanded] = React.useState(
    Boolean(pathname?.startsWith("/dashboard/sales/") || pathname?.startsWith("/dashboard/finance/bank-deposits")),
  )
  const [advancesExpanded, setAdvancesExpanded] = React.useState(
    Boolean(pathname?.startsWith("/dashboard/sales/advances")),
  )
  const [financeExpanded, setFinanceExpanded] = React.useState(
    Boolean(pathname?.startsWith("/dashboard/finance/") && !pathname.startsWith("/dashboard/finance/bank-deposits")),
  )
  // null = follow the page: open on any /dashboard/settings/* page, until the user toggles it by hand.
  const [settingsToggled, setSettingsToggled] = React.useState<boolean | null>(null)
  const onSettingsPath = Boolean(pathname?.startsWith("/dashboard/settings"))
  const settingsExpanded = settingsToggled ?? onSettingsPath
  // Accordion inside Settings: null = follow the page (the group holding the current page is open), "" = all closed.
  const [settingsGroup, setSettingsGroup] = React.useState<string | null>(null)
  const [supplierExpanded, setSupplierExpanded] = React.useState(
    Boolean(pathname?.startsWith("/dashboard/suppliers")),
  )
  const [sparePartsExpanded, setSparePartsExpanded] = React.useState(Boolean(pathname?.startsWith("/dashboard/parts/spare-parts")))
  const [accessoriesExpanded, setAccessoriesExpanded] = React.useState(Boolean(pathname?.startsWith("/dashboard/parts/accessories")))
  const [serviceManagementExpanded, setServiceManagementExpanded] = React.useState(
    Boolean(pathname?.startsWith("/dashboard/services")),
  )
  const subject = { role: userRole, permissions: userPermissions }
  const allowedChild = (child: NavChild) =>
    (!child.ownerOnly || isOwner(subject)) && (!child.anyPermission || hasAnyPermission(subject, child.anyPermission))
  const filterChildren = (children: NavChild[]): NavChild[] =>
    children
      .filter(allowedChild)
      .map((child) => (child.children ? { ...child, children: filterChildren(child.children) } : child))
  const firstHref = (children: NavChild[]): string | undefined => {
    for (const child of children) {
      const href = child.href ?? (child.children ? firstHref(child.children) : undefined)
      if (href) return href
    }
    return undefined
  }
  // Settings: each section is a collapsible group of pages. A section with a single visible page is a direct link.
  const settingsChildren: NavChild[] = visibleSettingsSections(subject).map((section) =>
    section.items.length === 1
      ? { title: section.items[0].title, href: section.items[0].href, icon: section.items[0].icon }
      : {
          title: section.title,
          icon: section.icon,
          children: section.items.map((item) => ({ title: item.title, href: item.href, icon: item.icon })),
        },
  )
  const visibleItems = navigationItems
    .map((item) => (item.title === "Settings" ? { ...item, children: settingsChildren } : item))
    .filter(
      (item) =>
        (!item.roles || item.roles.includes(userRole)) &&
        (!item.anyPermission || hasAnyPermission(subject, item.anyPermission)),
    )
    .map((item) => (item.children ? { ...item, children: filterChildren(item.children) } : item))
    // A group with nothing left to show disappears; otherwise it links to the first child the user can open.
    .filter((item) => !item.children || item.children.length > 0)
    .map((item) => {
      const first = item.children ? firstHref(item.children) : undefined
      return first ? { ...item, href: first } : item
    })
  const isExpanded = (title: string) => {
    if (title === "Customers") return customersExpanded
    if (title === "GRN Management") return grnExpanded
    if (title === "Received Documents") return documentsExpanded
    if (title === "Sales Management") return salesExpanded
    if (title === "Finance Management") return financeExpanded
    if (title === "Spare Parts") return sparePartsExpanded
    if (title === "Accessories") return accessoriesExpanded
    if (title === "Service Management") return serviceManagementExpanded
    if (title === "Supplier Management") return supplierExpanded
    if (title === "Settings") return settingsExpanded
    return false
  }
  const hasActiveChild = (children: NavChild[]): boolean =>
    children.some((child) =>
      child.href
        ? Boolean(pathname?.startsWith(child.href))
        : child.children
          ? hasActiveChild(child.children)
          : false,
    )
  const activeSettingsGroup = settingsChildren.find((c) => c.children && hasActiveChild(c.children))?.title ?? ""
  const openSettingsGroup = settingsGroup ?? activeSettingsGroup
  const isGroupOpen = (parent: string, group: string) =>
    parent === "Settings" ? openSettingsGroup === group : advancesExpanded
  const toggleGroup = (parent: string, group: string) => {
    if (parent === "Settings") setSettingsGroup(openSettingsGroup === group ? "" : group)
    else setAdvancesExpanded((expanded) => !expanded)
  }

  return (
    <div className="flex h-full flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
      <div className={cn(
        "flex h-[4.5rem] shrink-0 items-center border-b border-sidebar-border px-4",
        isCollapsed ? "justify-center px-2" : "justify-between"
      )}>
        <Link href="/dashboard" onClick={onNavigate} className="group flex min-w-0 items-center gap-3" title="EV Sale POS">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-sidebar-primary text-sidebar-primary-foreground transition-transform group-hover:scale-[1.03]">
            <Zap className="size-5" />
          </span>
          {!isCollapsed && (
            <span className="flex min-w-0 flex-col">
              <span className="text-sm font-semibold tracking-tight text-foreground">EV Sale POS</span>
              <span className="max-w-[170px] truncate text-xs text-muted-foreground">{organizationName}</span>
            </span>
          )}
        </Link>
        {onToggleCollapse && !isCollapsed && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onToggleCollapse}
            className="size-8 shrink-0 text-muted-foreground"
            aria-label="Collapse sidebar"
          >
            <PanelLeftClose className="size-4" />
          </Button>
        )}
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
        {!isCollapsed ? (
          <section aria-label="Quick actions">
            <h2 className="mb-2.5 px-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              Quick actions
            </h2>
            <div className="space-y-1.5">
              <Link
                href="/dashboard/sales/new"
                onClick={onNavigate}
                className="group flex min-h-11 items-center gap-3 rounded-xl border border-border/70 bg-card px-3 text-sm font-medium transition-colors hover:border-primary/25 hover:bg-primary/5"
              >
                <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <ShoppingCart className="size-3.5" />
                </span>
                <span className="flex-1">New sale</span>
                <ChevronRight className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </Link>
            </div>
          </section>
        ) : (
          <div className="flex flex-col items-center gap-2 border-b border-sidebar-border pb-3">
            <Link href="/dashboard/sales/new" onClick={onNavigate} title="New sale" className="flex size-10 items-center justify-center rounded-xl text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
              <ShoppingCart className="size-4" />
            </Link>
          </div>
        )}

        <section aria-label="Workspace navigation">
          {!isCollapsed && (
            <h2 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              Workspace
            </h2>
          )}
          <nav className="space-y-1">
            {visibleItems.map((item) => {
              const Icon = item.icon
              const isActive = item.children
                ? hasActiveChild(item.children)
                : item.href === "/dashboard"
                ? pathname === "/dashboard"
                : item.href === "/dashboard/services"
                  ? Boolean(pathname?.startsWith(item.href) && !pathname.startsWith("/dashboard/services/spare-parts"))
                  : Boolean(pathname?.startsWith(item.href))

              return (
                <div key={item.href}>
                  {item.children ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (isCollapsed) {
                          if (item.title === "Customers") setCustomersExpanded(true)
                          if (item.title === "GRN Management") setGrnExpanded(true)
                          if (item.title === "Received Documents") setDocumentsExpanded(true)
                          if (item.title === "Sales Management") setSalesExpanded(true)
                          if (item.title === "Finance Management") setFinanceExpanded(true)
                          if (item.title === "Spare Parts") setSparePartsExpanded(true)
                          if (item.title === "Accessories") setAccessoriesExpanded(true)
                          if (item.title === "Service Management") setServiceManagementExpanded(true)
                          if (item.title === "Supplier Management") setSupplierExpanded(true)
                          if (item.title === "Settings") setSettingsToggled(true)
                          onToggleCollapse?.()
                        } else if (item.title === "Received Documents") {
                          setDocumentsExpanded((expanded) => !expanded)
                        } else if (item.title === "GRN Management") {
                          setGrnExpanded((expanded) => !expanded)
                        } else if (item.title === "Sales Management") {
                          setSalesExpanded((expanded) => !expanded)
                        } else if (item.title === "Finance Management") {
                          setFinanceExpanded((expanded) => !expanded)
                        } else if (item.title === "Customers") {
                          setCustomersExpanded((expanded) => !expanded)
                        } else if (item.title === "Spare Parts") {
                          setSparePartsExpanded((expanded) => !expanded)
                        } else if (item.title === "Accessories") {
                          setAccessoriesExpanded((expanded) => !expanded)
                        } else if (item.title === "Service Management") {
                          setServiceManagementExpanded((expanded) => !expanded)
                        } else if (item.title === "Supplier Management") {
                          setSupplierExpanded((expanded) => !expanded)
                        } else if (item.title === "Settings") {
                          setSettingsToggled(!settingsExpanded)
                        }
                      }}
                      title={isCollapsed ? item.title : undefined}
                      aria-expanded={isExpanded(item.title)}
                      className={cn(
                        "group relative flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium transition-colors duration-200",
                        isCollapsed && "mx-auto size-10 justify-center px-0",
                        isActive
                          ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-full before:bg-sidebar-primary"
                          : "text-sidebar-foreground/75 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
                      )}
                    >
                      <Icon className={cn(
                        "size-[18px] shrink-0 transition-colors",
                        isActive ? "text-sidebar-accent-foreground" : "text-muted-foreground group-hover:text-sidebar-foreground"
                      )} />
                      {!isCollapsed && (
                        <>
                          <span className="flex-1 truncate">{item.title}</span>
                          {isExpanded(item.title)
                            ? <ChevronDown className="size-4 text-muted-foreground" />
                            : <ChevronRight className="size-4 text-muted-foreground" />}
                        </>
                      )}
                    </button>
                  ) : (
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      title={isCollapsed ? item.title : undefined}
                      aria-current={isActive ? "page" : undefined}
                      className={cn(
                        "group relative flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors duration-200",
                        isCollapsed && "mx-auto size-10 justify-center px-0",
                        isActive
                          ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-full before:bg-sidebar-primary"
                          : "text-sidebar-foreground/75 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
                      )}
                    >
                      <Icon className={cn(
                        "size-[18px] shrink-0 transition-colors",
                        isActive ? "text-sidebar-accent-foreground" : "text-muted-foreground group-hover:text-sidebar-foreground"
                      )} />
                      {!isCollapsed && (
                        <>
                          <span className="flex-1 truncate">{item.title}</span>
                          {item.badge && (
                            <span className={cn(
                              "rounded-md px-1.5 py-0.5 text-[10px] font-medium tracking-tight",
                              isActive ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground group-hover:bg-background"
                            )}>
                              {item.badge}
                            </span>
                          )}
                          {isActive && <ChevronRight className="size-4 text-sidebar-accent-foreground/70" />}
                        </>
                      )}
                    </Link>
                  )}
                  {!isCollapsed && item.children && isExpanded(item.title) && (
                    <div className="ml-5 mt-1 space-y-1 border-l border-sidebar-border pl-3">
                      {item.children.map((child) => {
                        const isChildActive = child.href
                          ? pathname?.startsWith(child.href)
                          : child.children
                            ? hasActiveChild(child.children)
                            : false

                        return (
                          <div key={child.href ?? child.title}>
                            {child.children ? (
                              <button
                                type="button"
                                onClick={() => toggleGroup(item.title, child.title)}
                                aria-expanded={isGroupOpen(item.title, child.title)}
                                className={cn(
                                  "flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors",
                                  item.title === "Settings"
                                    ? isChildActive
                                      ? "font-semibold text-sidebar-accent-foreground hover:bg-sidebar-accent/70"
                                      : "text-sidebar-foreground/65 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
                                    : isChildActive
                                      ? "bg-sidebar-accent text-sidebar-accent-foreground"
                                      : "text-sidebar-foreground/65 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
                                )}
                              >
                                <span className="flex min-w-0 items-center gap-2">
                                  {child.icon && (
                                    <child.icon className={cn("size-3.5 shrink-0", isChildActive && item.title === "Settings" && "text-primary")} />
                                  )}
                                  <span className="truncate">{child.title}</span>
                                </span>
                                {isGroupOpen(item.title, child.title)
                                  ? <ChevronDown className="size-3.5 text-muted-foreground" />
                                  : <ChevronRight className="size-3.5 text-muted-foreground" />}
                              </button>
                            ) : child.href ? (
                              <Link
                                href={child.href}
                                onClick={onNavigate}
                                aria-current={isChildActive ? "page" : undefined}
                                className={cn(
                                  "flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors",
                                  isChildActive
                                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                                    : "text-sidebar-foreground/65 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
                                )}
                              >
                                {child.icon && <child.icon className="size-3.5 shrink-0" />}
                                {child.title}
                              </Link>
                            ) : null}
                            {!isCollapsed && child.children && isGroupOpen(item.title, child.title) && (
                              <div className="ml-3 mt-1 space-y-1 border-l border-sidebar-border pl-2">
                                {child.children.map((nestedChild) => (
                                  nestedChild.href ? (
                                    <Link
                                      key={nestedChild.href}
                                      href={nestedChild.href}
                                      onClick={onNavigate}
                                      aria-current={pathname === nestedChild.href ? "page" : undefined}
                                      className={cn(
                                        "flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors",
                                        pathname?.startsWith(nestedChild.href)
                                          ? "bg-sidebar-accent text-sidebar-accent-foreground"
                                          : "text-sidebar-foreground/65 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
                                      )}
                                    >
                                      {nestedChild.icon && <nestedChild.icon className="size-3.5 shrink-0" />}
                                      {nestedChild.title}
                                    </Link>
                                  ) : null
                                ))}
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          </nav>
        </section>

        {!isCollapsed && (
          <div className="rounded-xl border border-sidebar-border bg-sidebar-accent/35 p-3.5 text-xs">
            <div className="flex items-center gap-2 font-semibold text-foreground">
              <Building2 className="size-3.5 text-primary" />
              <span>Workspace status</span>
            </div>
            <p className="mt-1 truncate text-[11px] leading-normal text-muted-foreground">{organizationName}</p>
            <div className="mt-2.5 flex items-center justify-between border-t border-sidebar-border pt-2 text-[10px] text-muted-foreground">
              <span>Role: <strong className="text-foreground">{userRole}</strong></span>
              <span className="flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                <span className="size-1.5 rounded-full bg-emerald-500" />
                Connected
              </span>
            </div>
          </div>
        )}
      </div>

      <div className={cn(
        "flex h-14 shrink-0 items-center border-t border-sidebar-border px-3",
        isCollapsed ? "justify-center" : "justify-between"
      )}>
        {!isCollapsed && <span className="text-[11px] text-muted-foreground">EV Sale POS · v1.0</span>}
        {onToggleCollapse && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onToggleCollapse}
            className="size-8 text-muted-foreground"
            aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {isCollapsed ? <PanelLeft className="size-4" /> : <PanelLeftClose className="size-4" />}
          </Button>
        )}
      </div>
    </div>
  )
}

interface SidebarProps {
  organizationName?: string
  userRole?: string
  userPermissions?: string[]
  isCollapsed?: boolean
  onToggleCollapse?: () => void
}

export function Sidebar({
  organizationName = "EV Dealership",
  userRole = "OrgAdmin",
  userPermissions = [],
  isCollapsed = false,
  onToggleCollapse,
}: SidebarProps) {
  return (
    <aside
      className={cn(
        "fixed inset-y-0 left-0 z-30 hidden flex-col transition-[width] duration-300 ease-in-out print:hidden lg:flex",
        isCollapsed ? "w-20" : "w-[17rem]"
      )}
    >
      <SidebarContent
        organizationName={organizationName}
        userRole={userRole}
        userPermissions={userPermissions}
        isCollapsed={isCollapsed}
        onToggleCollapse={onToggleCollapse}
      />
    </aside>
  )
}
