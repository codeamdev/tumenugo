import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { eq, desc, and } from 'drizzle-orm'
import { requireTenantSession } from '@/lib/auth/session'
import { requireActiveTenant } from '@/lib/tenant'
import { withTenant } from '@/lib/db/tenant-db'
import { orders, orderItems, tables, cashRegisters, cashRegisterEntries, products, taxRates } from '@/lib/db/schema/tenant'
import { calcOrderTotals, calcItemTotal } from '@/lib/order-calc'
import { apiError } from '@/lib/debug'
import { toDbMethod, getCreditMethodKeys } from '@/lib/payment-methods'
import type { PosConfig } from '@/lib/db/schema/public'

const updateSchema = z.object({
  status: z.enum(['new', 'sent', 'preparing', 'ready', 'delivered', 'closed', 'cancelled']).optional(),
  cancelReason: z.string().optional(),
  notes: z.string().optional(),
})

const addItemSchema = z.object({
  productId: z.string().uuid().nullable().optional(),
  customName: z.string().optional(),
  customPrice: z.number().min(0).optional(),
  quantity: z.number().int().min(1),
  notes: z.string().optional(),
  modifiers: z.array(z.object({
    groupName: z.string(),
    modifierName: z.string(),
    priceDelta: z.number(),
  })).default([]),
})

const addItemsSchema = z.object({
  items: z.array(addItemSchema).min(1),
})

const updatePaymentSchema = z.object({
  payments: z.array(z.object({
    method: z.string(),
    amount: z.number().min(0),
  })).min(1),
  paymentNotes: z.string().optional(),
})

const closeSchema = z.object({
  payments: z.array(z.object({
    method: z.string(),
    amount: z.number().min(0),
  })).default([]),
  // Formato legado de close-order-modal (método único sin monto explícito)
  paymentMethod: z.string().optional(),
  paymentNotes: z.string().optional(),
  tipAmount: z.number().min(0).default(0),
  // Obligatorio cuando paymentMethod = 'fiado'
  customerName: z.string().optional(),
})

export async function GET(_: NextRequest, { params }: { params: { id: string } }) {
  await requireTenantSession()
  const tenant = await requireActiveTenant()

  const data = await withTenant(tenant.schemaName, async (db) => {
    const [order] = await db.select().from(orders).where(eq(orders.id, params.id)).limit(1)
    if (!order) return null
    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, params.id))

    let tableName: string | null = null
    if (order.tableId) {
      const [tbl] = await db.select({ name: tables.name }).from(tables).where(eq(tables.id, order.tableId)).limit(1)
      tableName = tbl?.name ?? null
    }

    return { ...order, tableName, items }
  })

  if (!data) return NextResponse.json({ error: 'No encontrado' }, { status: 404 })
  return NextResponse.json({ data })
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireTenantSession()
  const tenant = await requireActiveTenant()

  try {
    const body = await req.json()

    // Close order flow
    if (body.action === 'close') {
      const closeData = closeSchema.parse(body)

      const updated = await withTenant(tenant.schemaName, async (db) => {
        const [order] = await db.select().from(orders).where(eq(orders.id, params.id)).limit(1)
        if (!order) return null

        const total = parseFloat(order.total ?? '0') + closeData.tipAmount

        // Normalizar pagos: soporta formato legado (paymentMethod único) y nuevo (payments[])
        let validPayments = closeData.payments.filter((p) => p.amount > 0)
        if (validPayments.length === 0 && closeData.paymentMethod) {
          validPayments = [{ method: closeData.paymentMethod, amount: total }]
        }

        const creditKeys = getCreditMethodKeys(tenant.posConfig)
        const isCredit = validPayments.length > 0 && creditKeys.has(validPayments[0].method)

        // Crédito: nombre del cliente y observación son obligatorios
        if (isCredit) {
          const hasName = closeData.customerName?.trim() || order.customerName
          if (!hasName) return 'CREDIT_NAME_REQUIRED' as const
          if (!closeData.paymentNotes?.trim()) return 'CREDIT_NOTES_REQUIRED' as const
        }

        const totalReceived = isCredit ? 0 : validPayments.reduce((s, p) => s + p.amount, 0)
        const changeGiven = isCredit ? 0 : Math.max(0, totalReceived - total)
        const primaryMethod = validPayments.length > 0 ? toDbMethod(validPayments[0].method) : 'other'

        const [updated] = await db
          .update(orders)
          .set({
            status: 'closed',
            paymentStatus: isCredit ? 'pending' : 'paid',
            paymentMethod: primaryMethod,
            paymentNotes: closeData.paymentNotes,
            customerName: isCredit && closeData.customerName?.trim()
              ? closeData.customerName.trim()
              : order.customerName,
            cashReceived: null,
            changeGiven: String(changeGiven),
            tipAmount: String(closeData.tipAmount),
            closedBy: session.sub,
            closedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(orders.id, params.id))
          .returning()

        // Free the table
        if (updated.tableId) {
          await db
            .update(tables)
            .set({ status: 'available' })
            .where(eq(tables.id, updated.tableId))
        }

        // Ensure a cash register is open
        let [openRegister] = await db
          .select()
          .from(cashRegisters)
          .where(eq(cashRegisters.status, 'open'))
          .orderBy(desc(cashRegisters.openedAt))
          .limit(1)

        if (!openRegister) {
          const defaultAmount = tenant.posConfig?.defaultOpeningAmount ?? 0
          ;[openRegister] = await db
            .insert(cashRegisters)
            .values({
              openedBy: session.sub,
              openingAmount: String(defaultAmount),
              status: 'open',
              openedAt: updated.closedAt ?? new Date(),
            })
            .returning()
        }

        // Crédito NO genera entrada de caja (no hay dinero recibido)
        if (openRegister && !isCredit) {
          let remainingTotal = total
          for (const payment of validPayments) {
            const dbMethod = toDbMethod(payment.method)
            // Cap each payment at remaining total so entries always sum to order total
            const effectiveAmount = Math.min(payment.amount, remainingTotal)
            remainingTotal -= effectiveAmount
            if (effectiveAmount <= 0) continue
            await db.insert(cashRegisterEntries).values({
              registerId: openRegister.id,
              orderId: updated.id,
              type: 'sale',
              amount: String(effectiveAmount),
              paymentMethod: dbMethod,
              notes: closeData.paymentNotes ?? null,
            })
          }
        }

        return updated
      })

      if (!updated) return NextResponse.json({ error: 'No encontrado' }, { status: 404 })
      if (updated === 'CREDIT_NAME_REQUIRED')
        return NextResponse.json({ error: 'El nombre del cliente es obligatorio para pagos pendientes' }, { status: 422 })
      if (updated === 'CREDIT_NOTES_REQUIRED')
        return NextResponse.json({ error: 'La observación del pago es obligatoria para pagos pendientes' }, { status: 422 })
      return NextResponse.json({ data: updated })
    }

    // Update payment methods on a closed order
    if (body.action === 'update_payment') {
      const payData = updatePaymentSchema.parse(body)
      const creditKeys = getCreditMethodKeys(tenant.posConfig as PosConfig | null)
      const result = await withTenant(tenant.schemaName, async (db) => {
        const [order] = await db.select().from(orders).where(eq(orders.id, params.id)).limit(1)
        if (!order) return null
        if (order.status !== 'closed') return 'not_closed' as const

        const total = parseFloat(order.total ?? '0')
        const validPayments = payData.payments.filter((p) => p.amount > 0)
        if (validPayments.length === 0) return 'no_payments' as const

        const primaryMethod = toDbMethod(validPayments[0].method)
        const isCredit = creditKeys.has(primaryMethod)

        if (!isCredit) {
          // Non-credit payment: find register BEFORE deleting entries, then replace
          const [existingEntry] = await db
            .select({ registerId: cashRegisterEntries.registerId })
            .from(cashRegisterEntries)
            .where(eq(cashRegisterEntries.orderId, params.id))
            .limit(1)

          let registerId = existingEntry?.registerId
          if (!registerId) {
            const [reg] = await db
              .select({ id: cashRegisters.id })
              .from(cashRegisters)
              .orderBy(desc(cashRegisters.openedAt))
              .limit(1)
            registerId = reg?.id
          }
          if (!registerId) return 'no_register' as const

          await db.delete(cashRegisterEntries).where(eq(cashRegisterEntries.orderId, params.id))

          let remaining = total
          for (const payment of validPayments) {
            const dbMethod = toDbMethod(payment.method)
            const effectiveAmount = Math.min(payment.amount, remaining)
            remaining -= effectiveAmount
            if (effectiveAmount <= 0) continue
            await db.insert(cashRegisterEntries).values({
              registerId,
              orderId: params.id,
              type: 'sale',
              amount: String(effectiveAmount),
              paymentMethod: dbMethod,
              notes: payData.paymentNotes ?? null,
            })
          }
        } else {
          // Credit method: just clear any stale entries
          await db.delete(cashRegisterEntries).where(eq(cashRegisterEntries.orderId, params.id))
        }

        const [updated] = await db
          .update(orders)
          .set({
            paymentMethod: primaryMethod,
            paymentNotes: payData.paymentNotes ?? null,
            paymentStatus: isCredit ? 'pending' : 'paid',
            updatedAt: new Date(),
          })
          .where(eq(orders.id, params.id))
          .returning()

        return updated
      })

      if (!result) return NextResponse.json({ error: 'No encontrado' }, { status: 404 })
      if (result === 'not_closed') return NextResponse.json({ error: 'Solo se puede editar el pago de pedidos cerrados' }, { status: 422 })
      if (result === 'no_payments') return NextResponse.json({ error: 'Debes ingresar al menos un pago' }, { status: 422 })
      if (result === 'no_register') return NextResponse.json({ error: 'No se encontró registro de caja' }, { status: 422 })
      return NextResponse.json({ data: result })
    }

    // Collect payment on a credit/fiado order
    if (body.action === 'collect_credit') {
      const payData = updatePaymentSchema.parse(body)
      const result = await withTenant(tenant.schemaName, async (db) => {
        const [order] = await db.select().from(orders).where(eq(orders.id, params.id)).limit(1)
        if (!order) return null
        if (order.status !== 'closed' || order.paymentStatus !== 'pending') return 'not_pending' as const

        const total = parseFloat(order.total ?? '0')
        const validPayments = payData.payments.filter((p) => p.amount > 0)
        if (validPayments.length === 0) return 'no_payments' as const

        // Use the open register, or the most recent one
        const [openReg] = await db
          .select({ id: cashRegisters.id })
          .from(cashRegisters)
          .where(eq(cashRegisters.status, 'open'))
          .orderBy(desc(cashRegisters.openedAt))
          .limit(1)
        const registerId = openReg?.id
        if (!registerId) return 'no_register' as const

        let remaining = total
        for (const payment of validPayments) {
          const effectiveAmount = Math.min(payment.amount, remaining)
          remaining -= effectiveAmount
          if (effectiveAmount <= 0) continue
          await db.insert(cashRegisterEntries).values({
            registerId,
            orderId: params.id,
            type: 'sale',
            amount: String(effectiveAmount),
            paymentMethod: toDbMethod(payment.method),
            notes: payData.paymentNotes ?? null,
          })
        }

        const primaryMethod = toDbMethod(validPayments[0].method)
        // Store original closed date in notes so the UI can show "fiado cobrado el X"
        const originalDate = order.closedAt
          ? order.closedAt.toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: 'short', year: 'numeric' })
          : null
        const collectedNotes = originalDate
          ? `[Crédito cobrado el ${originalDate}]${payData.paymentNotes ? ' ' + payData.paymentNotes : ''}`
          : (payData.paymentNotes ?? null)

        const [updated] = await db
          .update(orders)
          .set({
            paymentStatus: 'paid',
            paymentMethod: primaryMethod,
            paymentNotes: collectedNotes,
            closedAt: new Date(),  // move to collection date so it appears in today's reports
            updatedAt: new Date(),
          })
          .where(eq(orders.id, params.id))
          .returning()

        return updated
      })

      if (!result) return NextResponse.json({ error: 'No encontrado' }, { status: 404 })
      if (result === 'not_pending') return NextResponse.json({ error: 'El pedido no está pendiente de pago' }, { status: 422 })
      if (result === 'no_payments') return NextResponse.json({ error: 'Debes ingresar al menos un pago' }, { status: 422 })
      if (result === 'no_register') return NextResponse.json({ error: 'No hay caja abierta para registrar el cobro' }, { status: 422 })
      return NextResponse.json({ data: result })
    }

    // Add items to existing order
    if (body.action === 'add_items') {
      const addData = addItemsSchema.parse(body)

      const result = await withTenant(tenant.schemaName, async (db) => {
        const [order] = await db.select().from(orders).where(eq(orders.id, params.id)).limit(1)
        if (!order) return null
        if (order.status === 'closed' || order.status === 'cancelled') return 'locked'

        const productIds = Array.from(new Set(
          addData.items.filter((i) => i.productId).map((i) => i.productId!)
        ))
        const allProds: (typeof products.$inferSelect)[] = []
        for (const pid of productIds) {
          const [p] = await db.select().from(products).where(eq(products.id, pid)).limit(1)
          if (p) allProds.push(p)
        }

        const taxes = await db.select().from(taxRates)
        const taxMap = Object.fromEntries(taxes.map((t) => [t.id, t]))

        const cartItems = addData.items.map((item, idx) => {
          const prod = item.productId ? allProds.find((p) => p.id === item.productId) : null
          const unitPrice = item.productId ? parseFloat(prod?.price ?? '0') : (item.customPrice ?? 0)
          return {
            id: `new-${idx}`,
            productId: item.productId ?? null,
            productName: '',
            unitPrice,
            quantity: item.quantity,
            modifiers: item.modifiers,
            notes: item.notes ?? '',
          }
        })

        const prodsForCalc = allProds.map((p) => ({
          id: p.id,
          taxRateId: p.taxRateId ?? null,
          taxRate: p.taxRateId ? parseFloat(taxMap[p.taxRateId]?.rate ?? '0') : null,
          taxName: p.taxRateId ? taxMap[p.taxRateId]?.name : null,
        }))

        const addedTotals = calcOrderTotals(cartItems, prodsForCalc, { deliveryFee: 0 })

        // Fetch existing pending items for merge check
        const existingItems = await db
          .select()
          .from(orderItems)
          .where(and(eq(orderItems.orderId, order.id), eq(orderItems.status, 'pending')))

        let addedSubtotal = 0
        let addedTotal = 0

        for (const item of addData.items) {
          const prod = item.productId ? allProds.find((p) => p.id === item.productId) : null
          const cartItem = cartItems[addData.items.indexOf(item)]
          const unitPrice = item.productId ? parseFloat(prod?.price ?? '0') : (item.customPrice ?? 0)
          const noMods = item.modifiers.length === 0
          const itemNotes = item.notes ?? ''

          // Merge into existing row if same catalog product, no modifiers, same notes
          const existing = noMods && item.productId
            ? existingItems.find((ei) =>
                ei.productId === item.productId &&
                Array.isArray(ei.modifierSnapshot) && ei.modifierSnapshot.length === 0 &&
                (ei.notes ?? '') === itemNotes &&
                ei.status === 'pending'
              )
            : null

          if (existing) {
            const newQty = existing.quantity + item.quantity
            const newItemTotal = unitPrice * newQty
            const prevItemTotal = parseFloat(existing.itemTotal ?? '0')
            addedSubtotal += newItemTotal - prevItemTotal
            addedTotal += newItemTotal - prevItemTotal
            await db.update(orderItems)
              .set({ quantity: newQty, itemTotal: String(newItemTotal) })
              .where(eq(orderItems.id, existing.id))
            // Update in-memory list to prevent double-merge if same product appears twice in addData
            existing.quantity = newQty
            existing.itemTotal = String(newItemTotal)
          } else {
            const itemTotal = calcItemTotal(cartItem)
            addedSubtotal += itemTotal
            addedTotal += itemTotal
            await db.insert(orderItems).values({
              orderId: order.id,
              productId: item.productId ?? null,
              productSnapshot: { name: prod?.name ?? item.customName ?? '', price: prod?.price ?? String(item.customPrice ?? 0) },
              quantity: item.quantity,
              unitPrice: String(unitPrice),
              modifierSnapshot: item.modifiers.map((m) => ({ ...m, priceDelta: String(m.priceDelta) })),
              modifiersTotal: String(item.modifiers.reduce((s, m) => s + m.priceDelta, 0)),
              itemTotal: String(itemTotal),
              notes: item.notes,
              status: 'pending',
            })
          }
        }

        // Merge tax breakdown
        const existingTax = (order.taxBreakdown as { name: string; rate: number; amount: number }[]) ?? []
        const merged: Record<string, { name: string; rate: number; amount: number }> = {}
        for (const tl of existingTax) merged[tl.name] = { ...tl }
        for (const tl of addedTotals.taxLines) {
          merged[tl.name] = merged[tl.name]
            ? { ...merged[tl.name], amount: merged[tl.name].amount + tl.amount }
            : { ...tl }
        }

        const newSubtotal = parseFloat(order.subtotal ?? '0') + addedSubtotal
        const newTaxAmount = parseFloat(order.taxAmount ?? '0') + addedTotals.taxTotal
        const newTotal = parseFloat(order.total ?? '0') + addedTotal

        const [updatedOrder] = await db
          .update(orders)
          .set({
            subtotal: String(newSubtotal),
            taxAmount: String(newTaxAmount),
            taxBreakdown: Object.values(merged),
            total: String(newTotal),
            updatedAt: new Date(),
          })
          .where(eq(orders.id, params.id))
          .returning()

        return updatedOrder
      })

      if (result === null) return NextResponse.json({ error: 'No encontrado' }, { status: 404 })
      if (result === 'locked') return NextResponse.json({ error: 'No se pueden agregar productos a un pedido cerrado o cancelado' }, { status: 422 })
      return NextResponse.json({ data: result })
    }

    // Status update
    const data = updateSchema.parse(body)
    const updated = await withTenant(tenant.schemaName, async (db) => {
      const [order] = await db
        .update(orders)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(orders.id, params.id))
        .returning()

      // Free the table when cancelled
      if (order && data.status === 'cancelled' && order.tableId) {
        await db.update(tables).set({ status: 'available' }).where(eq(tables.id, order.tableId))
      }

      return order
    })

    if (!updated) return NextResponse.json({ error: 'No encontrado' }, { status: 404 })
    return NextResponse.json({ data: updated })
  } catch (err) {
    if (err instanceof z.ZodError) return NextResponse.json({ error: err.issues }, { status: 400 })
    console.error(err)
    return NextResponse.json({ error: apiError(err) }, { status: 500 })
  }
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireTenantSession()
  if (session.role !== 'admin') {
    return NextResponse.json({ error: 'Solo el administrador puede eliminar pedidos' }, { status: 403 })
  }
  const tenant = await requireActiveTenant()

  await withTenant(tenant.schemaName, async (db) => {
    const [order] = await db.select().from(orders).where(eq(orders.id, params.id)).limit(1)
    if (!order) return
    await db.delete(cashRegisterEntries).where(eq(cashRegisterEntries.orderId, params.id))
    await db.delete(orderItems).where(eq(orderItems.orderId, params.id))
    await db.delete(orders).where(eq(orders.id, params.id))
    if (order.tableId) {
      await db.update(tables).set({ status: 'available' }).where(eq(tables.id, order.tableId))
    }
  })

  return NextResponse.json({ ok: true })
}
