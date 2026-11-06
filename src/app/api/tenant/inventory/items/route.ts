import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { eq, desc, asc } from 'drizzle-orm'
import { requireTenantSession } from '@/lib/auth/session'
import { requireActiveTenant } from '@/lib/tenant'
import { withTenant } from '@/lib/db/tenant-db'
import { inventoryItems } from '@/lib/db/schema/tenant'

const createSchema = z.object({
  name:        z.string().min(1),
  unit:        z.string().min(1).default('unidad'),
  stock:       z.number().min(0).default(0),
  minStock:    z.number().min(0).default(0),
  costPerUnit: z.number().min(0).optional(),
  expiresAt:   z.string().optional(), // YYYY-MM-DD
  notes:       z.string().optional(),
})

export async function GET(_req: NextRequest) {
  await requireTenantSession()
  const tenant = await requireActiveTenant()

  const data = await withTenant(tenant.schemaName, async (db) => {
    return db.select().from(inventoryItems)
      .where(eq(inventoryItems.isActive, true))
      .orderBy(asc(inventoryItems.name))
  })

  return NextResponse.json({ data })
}

export async function POST(req: NextRequest) {
  const session = await requireTenantSession()
  const tenant = await requireActiveTenant()

  if (!['admin', 'cajero'].includes(session.role)) {
    return NextResponse.json({ error: 'Sin permiso' }, { status: 403 })
  }

  try {
    const body = await req.json()
    const input = createSchema.parse(body)

    const data = await withTenant(tenant.schemaName, async (db) => {
      const [item] = await db.insert(inventoryItems).values({
        name:        input.name,
        unit:        input.unit,
        stock:       String(input.stock),
        minStock:    String(input.minStock),
        costPerUnit: input.costPerUnit != null ? String(input.costPerUnit) : null,
        expiresAt:   input.expiresAt ?? null,
        notes:       input.notes ?? null,
      }).returning()
      return item
    })

    return NextResponse.json({ data }, { status: 201 })
  } catch (err) {
    if (err instanceof z.ZodError) return NextResponse.json({ error: err.issues }, { status: 400 })
    console.error(err)
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}
