import { requireTenantSession } from '@/lib/auth/session'
import { requireActiveTenant } from '@/lib/tenant'
import { withTenant } from '@/lib/db/tenant-db'
import { inventoryItems, products } from '@/lib/db/schema/tenant'
import { eq, asc, lte, and } from 'drizzle-orm'
import type { Metadata } from 'next'
import { InventarioClient } from './inventario-client'

export const metadata: Metadata = { title: 'Inventario' }

export default async function InventarioPage() {
  const [session, tenant] = await Promise.all([requireTenantSession(), requireActiveTenant()])

  const { items, trackedProducts } = await withTenant(tenant.schemaName, async (db) => ({
    items: await db.select().from(inventoryItems)
      .where(eq(inventoryItems.isActive, true))
      .orderBy(asc(inventoryItems.name)),
    trackedProducts: await db.select({ id: products.id, name: products.name })
      .from(products)
      .where(eq(products.tracksInventory, true))
      .orderBy(asc(products.name)),
  }))

  const canEdit = ['admin', 'cajero'].includes(session.role)

  return (
    <InventarioClient
      items={items}
      trackedProducts={trackedProducts}
      canEdit={canEdit}
      currencySign={tenant.currencySign ?? '$'}
    />
  )
}
