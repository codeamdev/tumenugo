import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { eq, desc, sql } from 'drizzle-orm'
import { requireTenantSession } from '@/lib/auth/session'
import { requireActiveTenant } from '@/lib/tenant'
import { withTenant } from '@/lib/db/tenant-db'
import { inventoryItems, inventoryMovements } from '@/lib/db/schema/tenant'

const addMovementSchema = z.object({
  type:     z.enum(['in', 'out', 'adjustment', 'expired']),
  quantity: z.number().positive(),
  notes:    z.string().optional(),
})

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  await requireTenantSession()
  const tenant = await requireActiveTenant()

  const data = await withTenant(tenant.schemaName, async (db) => {
    return db.select().from(inventoryMovements)
      .where(eq(inventoryMovements.inventoryItemId, params.id))
      .orderBy(desc(inventoryMovements.createdAt))
      .limit(100)
  })

  return NextResponse.json({ data })
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireTenantSession()
  const tenant = await requireActiveTenant()

  if (!['admin', 'cajero'].includes(session.role)) {
    return NextResponse.json({ error: 'Sin permiso' }, { status: 403 })
  }

  try {
    const body = await req.json()
    const input = addMovementSchema.parse(body)

    const data = await withTenant(tenant.schemaName, async (db) => {
      const [item] = await db.select().from(inventoryItems)
        .where(eq(inventoryItems.id, params.id)).limit(1)
      if (!item) return null

      // quantity positiva = in/adjustment(aumento), negativa = out/expired/adjustment(reducción)
      const delta = (input.type === 'out' || input.type === 'expired') ? -input.quantity : input.quantity

      const [movement] = await db.insert(inventoryMovements).values({
        inventoryItemId: params.id,
        type:            input.type,
        quantity:        String(delta),
        referenceType:   'manual',
        notes:           input.notes ?? null,
        createdBy:       session.sub,
      }).returning()

      await db.update(inventoryItems)
        .set({
          stock: sql`stock + ${String(delta)}`,
          updatedAt: new Date(),
        })
        .where(eq(inventoryItems.id, params.id))

      return movement
    })

    if (!data) return NextResponse.json({ error: 'Insumo no encontrado' }, { status: 404 })
    return NextResponse.json({ data }, { status: 201 })
  } catch (err) {
    if (err instanceof z.ZodError) return NextResponse.json({ error: err.issues }, { status: 400 })
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}
