import {
  pgTable,
  uuid,
  text,
  jsonb,
  timestamp,
  boolean,
  integer,
  numeric,
  pgEnum,
  real,
  date,
} from 'drizzle-orm/pg-core'

// ─── Enums ────────────────────────────────────────────────────────────────────

export const userRoleEnum = pgEnum('user_role', [
  'admin',
  'cajero',
  'mesero',
  'cocina',
])

export const tableStatusEnum = pgEnum('table_status', [
  'available',
  'occupied',
  'reserved',
  'cleaning',
])

export const selectionTypeEnum = pgEnum('selection_type', ['single', 'multiple'])

export const orderTypeEnum = pgEnum('order_type', ['table', 'bar', 'delivery', 'takeout'])

export const orderStatusEnum = pgEnum('order_status', [
  'new',
  'sent',
  'preparing',
  'ready',
  'delivered',
  'closed',
  'cancelled',
])

export const itemStatusEnum = pgEnum('item_status', [
  'pending',
  'preparing',
  'ready',
  'delivered',
  'cancelled',
])

export const paymentStatusEnum = pgEnum('payment_status', ['pending', 'paid'])


export const registerStatusEnum = pgEnum('register_status', ['open', 'closed'])

export const taxTypeEnum = pgEnum('tax_type', ['IVA', 'INC', 'none'])

// discountTypeEnum: reserved for future coupon/discount feature

export const entryTypeEnum = pgEnum('entry_type', [
  'sale',
  'refund',
  'adjustment',
  'tip',
])

export const inventoryMovementTypeEnum = pgEnum('inventory_movement_type', [
  'in',
  'out',
  'adjustment',
  'expired',
])

export const paymentHistoryActionEnum = pgEnum('payment_history_action', [
  'initial_close',
  'payment_update',
  'credit_collected',
])

// ─── Users & Auth ─────────────────────────────────────────────────────────────

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  name: text('name').notNull(),
  role: userRoleEnum('role').notNull().default('mesero'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
})

export const refreshTokens = pgTable('refresh_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  tokenHash: text('token_hash').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
})

// auditLogs: tabla definida en BD, pendiente de implementar escritura de auditoría

// ─── Tables / Mesas ───────────────────────────────────────────────────────────

export const tables = pgTable('tables', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  capacity: integer('capacity').notNull().default(4),
  zone: text('zone').notNull().default('Salón'),
  status: tableStatusEnum('status').notNull().default('available'),
  posX: real('pos_x').default(0),
  posY: real('pos_y').default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
})

// ─── Catalog ──────────────────────────────────────────────────────────────────

export const categories = pgTable('categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  color: text('color').default('#6b7280'),
  emoji: text('emoji'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
})

export const taxRates = pgTable('tax_rates', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  type: taxTypeEnum('type').notNull(),
  rate: numeric('rate', { precision: 5, scale: 2 }).notNull(),
  isDefault: boolean('is_default').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
})

export const products = pgTable('products', {
  id: uuid('id').primaryKey().defaultRandom(),
  categoryId: uuid('category_id').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  price: numeric('price', { precision: 12, scale: 2 }).notNull(),
  sku: text('sku'),
  taxRateId: uuid('tax_rate_id'),
  prepTimeMin: integer('prep_time_min').default(0),
  imageUrl: text('image_url'),
  isAvailable: boolean('is_available').notNull().default(true),
  inStock: boolean('in_stock').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  flavors: jsonb('flavors').$type<string[]>().notNull().default([]),
  tracksInventory: boolean('tracks_inventory').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
})

export const modifierGroups = pgTable('modifier_groups', {
  id: uuid('id').primaryKey().defaultRandom(),
  productId: uuid('product_id').notNull(),
  name: text('name').notNull(),
  selectionType: selectionTypeEnum('selection_type').notNull().default('single'),
  isRequired: boolean('is_required').notNull().default(false),
  minSelections: integer('min_selections').notNull().default(0),
  maxSelections: integer('max_selections'),
  sortOrder: integer('sort_order').notNull().default(0),
})

export const modifiers = pgTable('modifiers', {
  id: uuid('id').primaryKey().defaultRandom(),
  groupId: uuid('group_id').notNull(),
  name: text('name').notNull(),
  priceDelta: numeric('price_delta', { precision: 12, scale: 2 })
    .notNull()
    .default('0'),
  isDefault: boolean('is_default').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
})

// combos, comboItems, coupons: tablas reservadas para funcionalidad futura
// Existen en la BD pero no tienen rutas API ni UI implementadas aún

// ─── Orders ───────────────────────────────────────────────────────────────────

export const orders = pgTable('orders', {
  id: uuid('id').primaryKey().defaultRandom(),
  localId: uuid('local_id').unique(),
  displayCode: text('display_code'),
  type: orderTypeEnum('type').notNull(),
  tableId: uuid('table_id'),
  status: orderStatusEnum('status').notNull().default('new'),
  // Delivery fields
  customerName: text('customer_name'),
  customerPhone: text('customer_phone'),
  customerAddress: text('customer_address'),
  customerNotes: text('customer_notes'),
  deliveryFee: numeric('delivery_fee', { precision: 12, scale: 2 }).default('0'),
  // Totals (snapshot on close)
  subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull().default('0'),
  discountAmount: numeric('discount_amount', { precision: 12, scale: 2 })
    .notNull()
    .default('0'),
  couponId: uuid('coupon_id'),
  taxBreakdown: jsonb('tax_breakdown').$type<TaxBreakdownEntry[]>(),
  taxAmount: numeric('tax_amount', { precision: 12, scale: 2 })
    .notNull()
    .default('0'),
  tipAmount: numeric('tip_amount', { precision: 12, scale: 2 })
    .notNull()
    .default('0'),
  total: numeric('total', { precision: 12, scale: 2 }).notNull().default('0'),
  // Payment
  paymentStatus: paymentStatusEnum('payment_status').notNull().default('pending'),
  paymentMethod: text('payment_method'),
  cashReceived: numeric('cash_received', { precision: 12, scale: 2 }),
  changeGiven: numeric('change_given', { precision: 12, scale: 2 }),
  paymentNotes: text('payment_notes'),
  // Meta
  notes: text('notes'),
  servedBy: uuid('served_by'),
  closedBy: uuid('closed_by'),
  cancelReason: text('cancel_reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
})

export const orderItems = pgTable('order_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id').notNull(),
  productId: uuid('product_id'),
  productSnapshot: jsonb('product_snapshot')
    .notNull()
    .$type<ProductSnapshot>(),
  quantity: integer('quantity').notNull().default(1),
  unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull(),
  modifierSnapshot: jsonb('modifier_snapshot').$type<ModifierSnapshot[]>(),
  modifiersTotal: numeric('modifiers_total', { precision: 12, scale: 2 })
    .notNull()
    .default('0'),
  itemTotal: numeric('item_total', { precision: 12, scale: 2 }).notNull(),
  notes: text('notes'),
  status: itemStatusEnum('status').notNull().default('pending'),
})

// ─── Cash Register / Caja ─────────────────────────────────────────────────────

export const cashRegisters = pgTable('cash_registers', {
  id: uuid('id').primaryKey().defaultRandom(),
  openedBy: uuid('opened_by').notNull(),
  closedBy: uuid('closed_by'),
  openedAt: timestamp('opened_at', { withTimezone: true }).defaultNow(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  openingAmount: numeric('opening_amount', { precision: 12, scale: 2 })
    .notNull()
    .default('0'),
  expectedCash: numeric('expected_cash', { precision: 12, scale: 2 }),
  countedCash: numeric('counted_cash', { precision: 12, scale: 2 }),
  difference: numeric('difference', { precision: 12, scale: 2 }),
  countedByMethod: jsonb('counted_by_method').$type<Record<string, number>>(),
  notes: text('notes'),
  status: registerStatusEnum('status').notNull().default('open'),
})

export const cashRegisterEntries = pgTable('cash_register_entries', {
  id: uuid('id').primaryKey().defaultRandom(),
  registerId: uuid('register_id').notNull(),
  orderId: uuid('order_id'),
  type: entryTypeEnum('type').notNull(),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  paymentMethod: text('payment_method').notNull(),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
})

// ─── Inventory / Inventario ───────────────────────────────────────────────────

export const inventoryItems = pgTable('inventory_items', {
  id:          uuid('id').primaryKey().defaultRandom(),
  name:        text('name').notNull(),
  unit:        text('unit').notNull().default('unidad'),
  stock:       numeric('stock', { precision: 12, scale: 3 }).notNull().default('0'),
  minStock:    numeric('min_stock', { precision: 12, scale: 3 }).notNull().default('0'),
  costPerUnit: numeric('cost_per_unit', { precision: 12, scale: 2 }),
  expiresAt:   date('expires_at'),
  notes:       text('notes'),
  isActive:    boolean('is_active').notNull().default(true),
  createdAt:   timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt:   timestamp('updated_at', { withTimezone: true }).defaultNow(),
})

export const productRecipes = pgTable('product_recipes', {
  id:              uuid('id').primaryKey().defaultRandom(),
  productId:       uuid('product_id').notNull(),
  inventoryItemId: uuid('inventory_item_id').notNull(),
  quantity:        numeric('quantity', { precision: 12, scale: 3 }).notNull(),
})

export const inventoryMovements = pgTable('inventory_movements', {
  id:              uuid('id').primaryKey().defaultRandom(),
  inventoryItemId: uuid('inventory_item_id').notNull(),
  type:            inventoryMovementTypeEnum('type').notNull(),
  quantity:        numeric('quantity', { precision: 12, scale: 3 }).notNull(),
  referenceType:   text('reference_type'),
  referenceId:     uuid('reference_id'),
  notes:           text('notes'),
  createdBy:       uuid('created_by'),
  createdAt:       timestamp('created_at', { withTimezone: true }).defaultNow(),
})

// ─── Payment History ──────────────────────────────────────────────────────────

export interface PaymentEntry { method: string; amount: number }

export const orderPaymentHistory = pgTable('order_payment_history', {
  id:             uuid('id').primaryKey().defaultRandom(),
  orderId:        uuid('order_id').notNull(),
  action:         paymentHistoryActionEnum('action').notNull(),
  paymentsBefore: jsonb('payments_before').$type<PaymentEntry[]>(),
  paymentsAfter:  jsonb('payments_after').notNull().$type<PaymentEntry[]>(),
  paymentNotes:   text('payment_notes'),
  changedBy:      uuid('changed_by'),
  changedAt:      timestamp('changed_at', { withTimezone: true }).defaultNow(),
})

// ─── Purchases / Compras ──────────────────────────────────────────────────────

export const purchaseProducts = pgTable('purchase_products', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  description: text('description'),
  unit: text('unit').notNull().default('unidad'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
})

export const purchases = pgTable('purchases', {
  id: uuid('id').primaryKey().defaultRandom(),
  purchaseProductId: uuid('purchase_product_id'),
  productName: text('product_name').notNull(),
  quantity: numeric('quantity', { precision: 12, scale: 3 }).notNull().default('1'),
  value: numeric('value', { precision: 12, scale: 2 }).notNull(),
  description: text('description'),
  purchasedAt: timestamp('purchased_at', { withTimezone: true }).notNull().defaultNow(),
  registeredBy: uuid('registered_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
})

// ─── Inferred types ───────────────────────────────────────────────────────────

export type User = typeof users.$inferSelect
export type UserInsert = typeof users.$inferInsert
export type Table = typeof tables.$inferSelect
export type Category = typeof categories.$inferSelect
export type TaxRate = typeof taxRates.$inferSelect
export type Product = typeof products.$inferSelect
export type ModifierGroup = typeof modifierGroups.$inferSelect
export type Modifier = typeof modifiers.$inferSelect
export type Order = typeof orders.$inferSelect
export type OrderItem = typeof orderItems.$inferSelect
export type CashRegister = typeof cashRegisters.$inferSelect
export type PurchaseProduct = typeof purchaseProducts.$inferSelect
export type Purchase = typeof purchases.$inferSelect
export type InventoryItem = typeof inventoryItems.$inferSelect
export type OrderPaymentHistoryRow = typeof orderPaymentHistory.$inferSelect
export type ProductRecipe = typeof productRecipes.$inferSelect
export type InventoryMovement = typeof inventoryMovements.$inferSelect

export interface TaxBreakdownEntry {
  name: string
  rate: number
  amount: number
}

export interface ProductSnapshot {
  name: string
  price: string
  sku?: string | null
  taxRateId?: string | null
  taxRate?: number | null
  taxName?: string | null
}

export interface ModifierSnapshot {
  groupName: string
  modifierName: string
  priceDelta: string
}
