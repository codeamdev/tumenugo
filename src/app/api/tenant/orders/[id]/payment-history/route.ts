import { NextRequest, NextResponse } from 'next/server'
import { eq, asc, inArray } from 'drizzle-orm'
import { requireTenantSession } from '@/lib/auth/session'
import { requireActiveTenant } from '@/lib/tenant'
import { withTenant } from '@/lib/db/tenant-db'
import { orderPaymentHistory, users } from '@/lib/db/schema/tenant'

export async function GET(_: NextRequest, { params }: { params: { id: string } }) {
  await requireTenantSession()
  const tenant = await requireActiveTenant()

  const data = await withTenant(tenant.schemaName, async (db) => {
    const rows = await db
      .select({
        id: orderPaymentHistory.id,
        action: orderPaymentHistory.action,
        paymentsBefore: orderPaymentHistory.paymentsBefore,
        paymentsAfter: orderPaymentHistory.paymentsAfter,
        paymentNotes: orderPaymentHistory.paymentNotes,
        changedBy: orderPaymentHistory.changedBy,
        changedAt: orderPaymentHistory.changedAt,
      })
      .from(orderPaymentHistory)
      .where(eq(orderPaymentHistory.orderId, params.id))
      .orderBy(asc(orderPaymentHistory.changedAt))

    // Enrich with user names
    const userIds = Array.from(new Set(rows.map((r) => r.changedBy).filter(Boolean) as string[]))
    const userNames: Record<string, string> = {}
    if (userIds.length > 0) {
      const found = await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, userIds))
      for (const u of found) userNames[u.id] = u.name
    }

    return rows.map((r) => ({
      ...r,
      changedByName: r.changedBy ? (userNames[r.changedBy] ?? null) : null,
    }))
  })

  return NextResponse.json({ data })
}
