import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { eq, inArray } from 'drizzle-orm'
import { requireTenantSession } from '@/lib/auth/session'
import { requireActiveTenant } from '@/lib/tenant'
import { withTenant } from '@/lib/db/tenant-db'
import { products, productRecipes, inventoryItems } from '@/lib/db/schema/tenant'

const saveRecipeSchema = z.object({
  ingredients: z.array(z.object({
    inventoryItemId: z.string().uuid(),
    quantity:        z.number().positive(),
  })),
})

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  await requireTenantSession()
  const tenant = await requireActiveTenant()

  const data = await withTenant(tenant.schemaName, async (db) => {
    const rows = await db.select({
      id:              productRecipes.id,
      inventoryItemId: productRecipes.inventoryItemId,
      quantity:        productRecipes.quantity,
      itemName:        inventoryItems.name,
      itemUnit:        inventoryItems.unit,
    })
      .from(productRecipes)
      .innerJoin(inventoryItems, eq(productRecipes.inventoryItemId, inventoryItems.id))
      .where(eq(productRecipes.productId, params.id))
    return rows
  })

  return NextResponse.json({ data })
}

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireTenantSession()
  const tenant = await requireActiveTenant()

  if (!['admin', 'cajero'].includes(session.role)) {
    return NextResponse.json({ error: 'Sin permiso' }, { status: 403 })
  }

  try {
    const body = await req.json()
    const input = saveRecipeSchema.parse(body)

    const data = await withTenant(tenant.schemaName, async (db) => {
      const [product] = await db.select({ id: products.id, tracksInventory: products.tracksInventory })
        .from(products).where(eq(products.id, params.id)).limit(1)
      if (!product) return null

      // Reemplazar receta completa
      await db.delete(productRecipes).where(eq(productRecipes.productId, params.id))

      if (input.ingredients.length > 0) {
        await db.insert(productRecipes).values(
          input.ingredients.map((i) => ({
            productId:       params.id,
            inventoryItemId: i.inventoryItemId,
            quantity:        String(i.quantity),
          }))
        )
      }

      return { productId: params.id, ingredients: input.ingredients }
    })

    if (!data) return NextResponse.json({ error: 'Producto no encontrado' }, { status: 404 })
    return NextResponse.json({ data })
  } catch (err) {
    if (err instanceof z.ZodError) return NextResponse.json({ error: err.issues }, { status: 400 })
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}
