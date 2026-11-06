import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { eq } from 'drizzle-orm'
import { requireTenantSession } from '@/lib/auth/session'
import { requireActiveTenant } from '@/lib/tenant'
import { withTenant } from '@/lib/db/tenant-db'
import { inventoryItems } from '@/lib/db/schema/tenant'

const patchSchema = z.object({
  name:        z.string().min(1).optional(),
  unit:        z.string().min(1).optional(),
  stock:       z.number().min(0).optional(),
  minStock:    z.number().min(0).optional(),
  costPerUnit: z.number().min(0).nullable().optional(),
  expiresAt:   z.string().nullable().optional(),
  notes:       z.string().nullable().optional(),
  isActive:    z.boolean().optional(),
})

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  await requireTenantSession()
  const tenant = await requireActiveTenant()

  const data = await withTenant(tenant.schemaName, async (db) => {
    const [item] = await db.select().from(inventoryItems).where(eq(inventoryItems.id, params.id)).limit(1)
    return item ?? null
  })

  if (!data) return NextResponse.json({ error: 'No encontrado' }, { status: 404 })
  return NextResponse.json({ data })
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireTenantSession()
  const tenant = await requireActiveTenant()

  if (!['admin', 'cajero'].includes(session.role)) {
    return NextResponse.json({ error: 'Sin permiso' }, { status: 403 })
  }

  try {
    const body = await req.json()
    const input = patchSchema.parse(body)

    const data = await withTenant(tenant.schemaName, async (db) => {
      const [item] = await db.update(inventoryItems)
        .set({
          ...(input.name        != null && { name: input.name }),
          ...(input.unit        != null && { unit: input.unit }),
          ...(input.stock       != null && { stock: String(input.stock) }),
          ...(input.minStock    != null && { minStock: String(input.minStock) }),
          ...(input.costPerUnit !== undefined && { costPerUnit: input.costPerUnit != null ? String(input.costPerUnit) : null }),
          ...(input.expiresAt   !== undefined && { expiresAt: input.expiresAt }),
          ...(input.notes       !== undefined && { notes: input.notes }),
          ...(input.isActive    != null && { isActive: input.isActive }),
          updatedAt: new Date(),
        })
        .where(eq(inventoryItems.id, params.id))
        .returning()
      return item ?? null
    })

    if (!data) return NextResponse.json({ error: 'No encontrado' }, { status: 404 })
    return NextResponse.json({ data })
  } catch (err) {
    if (err instanceof z.ZodError) return NextResponse.json({ error: err.issues }, { status: 400 })
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireTenantSession()
  const tenant = await requireActiveTenant()

  if (session.role !== 'admin') {
    return NextResponse.json({ error: 'Sin permiso' }, { status: 403 })
  }

  await withTenant(tenant.schemaName, async (db) => {
    await db.update(inventoryItems)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(inventoryItems.id, params.id))
  })

  return NextResponse.json({ ok: true })
}
