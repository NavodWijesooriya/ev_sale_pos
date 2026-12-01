"use client"

import * as React from "react"
import Link from "next/link"
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from "recharts"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Coins, TrendingUp, Landmark, ArrowUpRight, ShieldCheck } from "lucide-react"
import { formatLKR } from "@/lib/currency"
import { AdvancedReportsData } from "@/app/actions/reports"

interface FinancialTabProps {
  data: AdvancedReportsData["financial"]
}

/**
 * Sales turnover and commission income. Bikes are sold at the supplier's price, so there is no "profit on the bike":
 * income is commission (finance, insurance and, in the Income report, supplier target commission).
 */
export function FinancialTab({ data }: FinancialTabProps) {
  // Commission is dealership income: only the owner receives it in the report payload (see getUnifiedReportsData).
  const canSeeIncome = data.incomeVisible
  // false on the server and during hydration, true afterwards: the chart only renders in the browser.
  const mounted = React.useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  )

  return (
    <div className="space-y-6 animate-in fade-in-50 duration-200">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="relative overflow-hidden border-border/80 shadow-xs hover:border-emerald-500/40 transition-colors">
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-emerald-500" />
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Sales Turnover</span>
            <div className="h-8 w-8 rounded-lg bg-emerald-500/10 flex items-center justify-center text-emerald-500">
              <Coins className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground font-mono">{formatLKR(data.totalRevenue)}</div>
            <p className="text-xs text-muted-foreground">Bikes are sold at the supplier&apos;s price, so turnover is not profit.</p>
          </CardContent>
        </Card>

        {canSeeIncome ? (
          <>
            <Card className="relative overflow-hidden border-border/80 shadow-xs hover:border-purple-500/40 transition-colors">
              <div className="absolute top-0 left-0 right-0 h-1.5 bg-purple-500" />
              <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Finance + Insurance Commission</span>
                <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
                  <Landmark className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent className="space-y-1">
                <div className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground font-mono">{formatLKR(data.totalCommissionIncome)}</div>
                <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <Landmark className="h-3 w-3" /> Finance {formatLKR(data.totalFinanceCommission)}
                  <ShieldCheck className="ml-1 h-3 w-3" /> Insurance {formatLKR(data.totalInsuranceCommission)}
                </p>
              </CardContent>
            </Card>

            <Link href="/dashboard/reports/income" className="block">
              <Card className="relative h-full overflow-hidden border-border/80 shadow-xs hover:border-cyan-500/40 transition-colors">
                <div className="absolute top-0 left-0 right-0 h-1.5 bg-cyan-500" />
                <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                  <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Income Report</span>
                  <div className="h-8 w-8 rounded-lg bg-cyan-500/10 flex items-center justify-center text-cyan-500">
                    <ArrowUpRight className="h-4 w-4" />
                  </div>
                </CardHeader>
                <CardContent className="space-y-1">
                  <div className="text-lg font-bold tracking-tight">Supplier, finance and insurance commission</div>
                  <p className="text-xs text-muted-foreground">Expected and received, by month and by sale.</p>
                </CardContent>
              </Card>
            </Link>
          </>
        ) : null}
      </div>

      <Card className="shadow-xs border-border/80">
        <CardHeader className="pb-3 border-b">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="text-lg font-bold flex items-center gap-2">
                <TrendingUp className="h-5 w-5 text-emerald-500" />
                {canSeeIncome ? "Turnover vs Commission Income (Last 6 Months)" : "Sales Turnover (Last 6 Months)"}
              </CardTitle>
              <CardDescription className="text-xs">
                {canSeeIncome ? "Finance and insurance commission by sale month. Supplier commission is in the Income report." : "Monthly sales turnover"}
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-6">
          {!mounted ? (
            <div className="h-[340px] w-full flex items-center justify-center bg-muted/20 rounded-lg animate-pulse">
              <span className="text-sm text-muted-foreground">Loading financial chart...</span>
            </div>
          ) : (
            <div className="h-[340px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.monthlyPerformance} margin={{ top: 15, right: 15, left: 10, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#88888820" />
                  <XAxis dataKey="monthLabel" stroke="#888888" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis stroke="#888888" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(value) => `Rs. ${(value / 1000).toFixed(0)}k`} />
                  <Tooltip
                    content={({ active, payload, label }) => {
                      if (active && payload && payload.length) {
                        const item = payload[0].payload
                        return (
                          <div className="bg-slate-900 text-white p-3 rounded-lg shadow-xl border border-slate-700 text-xs space-y-1.5">
                            <p className="font-bold text-sm text-slate-100">{label}</p>
                            <div className="flex items-center justify-between gap-6 text-slate-300">
                              <span>EV Bikes Sold:</span>
                              <strong className="text-white">{item.units} bikes</strong>
                            </div>
                            <div className="flex items-center justify-between gap-6 text-emerald-400">
                              <span>Turnover:</span>
                              <strong>{formatLKR(item.revenue)}</strong>
                            </div>
                            {canSeeIncome && (
                              <>
                                <div className="flex items-center justify-between gap-6 text-purple-400">
                                  <span>Finance commission:</span>
                                  <strong>{formatLKR(item.commission)}</strong>
                                </div>
                                <div className="flex items-center justify-between gap-6 text-cyan-400">
                                  <span>Insurance commission:</span>
                                  <strong>{formatLKR(item.insuranceCommission)}</strong>
                                </div>
                              </>
                            )}
                          </div>
                        )
                      }
                      return null
                    }}
                  />
                  <Legend verticalAlign="top" height={36} wrapperStyle={{ fontSize: "12px" }} />
                  <Bar dataKey="revenue" name="Turnover (LKR)" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={48} />
                  {canSeeIncome && <Bar dataKey="commissionIncome" name="Commission income (LKR)" fill="#06b6d4" radius={[4, 4, 0, 0]} maxBarSize={48} />}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="shadow-xs border-border/80">
        <CardHeader className="pb-3 border-b">
          <CardTitle className="text-base font-bold flex items-center gap-2">
            <Coins className="h-4 w-4 text-emerald-500" />
            6-Month Ledger
          </CardTitle>
          <CardDescription className="text-xs">Month-by-month turnover and commission income (finance and insurance). No margin is shown: bikes carry none.</CardDescription>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto w-full">
            <Table>
              <TableHeader className="bg-muted/30">
                <TableRow>
                  <TableHead className="text-xs font-semibold">Month</TableHead>
                  <TableHead className="text-xs font-semibold text-center">Bikes Sold</TableHead>
                  <TableHead className="text-xs font-semibold text-right">Turnover</TableHead>
                  {canSeeIncome && (
                    <>
                      <TableHead className="text-xs font-semibold text-right">Finance Commission</TableHead>
                      <TableHead className="text-xs font-semibold text-right">Insurance Commission</TableHead>
                      <TableHead className="text-xs font-semibold text-right">Commission Income</TableHead>
                    </>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.monthlyPerformance.map((row) => (
                  <TableRow key={row.monthKey} className="hover:bg-muted/40 transition-colors">
                    <TableCell className="text-xs font-medium text-foreground">{row.monthLabel}</TableCell>
                    <TableCell className="text-xs text-center font-mono">
                      {row.units > 0 ? (
                        <Badge variant="outline" className="text-[11px] font-mono">
                          {row.units} {row.units === 1 ? "unit" : "units"}
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-right font-mono font-medium text-foreground">{formatLKR(row.revenue)}</TableCell>
                    {canSeeIncome && (
                      <>
                        <TableCell className="text-xs text-right font-mono">{formatLKR(row.commission)}</TableCell>
                        <TableCell className="text-xs text-right font-mono">{formatLKR(row.insuranceCommission)}</TableCell>
                        <TableCell className="text-xs text-right font-mono font-bold text-cyan-600 dark:text-cyan-400">{formatLKR(row.commissionIncome)}</TableCell>
                      </>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
