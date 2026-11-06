'use client'

import { useState } from 'react'
import { Boxes, Plus, AlertTriangle, Calendar, Package, ChevronDown, ChevronUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ItemModal } from './item-modal'
import { KardexModal } from './kardex-modal'
import { RecetaModal } from './receta-modal'
import type { InventoryItem } from '@/lib/db/schema/tenant'

interface TrackedProduct { id: string; name: string }

interface Props {
  items: InventoryItem[]
  trackedProducts: TrackedProduct[]
  canEdit: boolean
  currencySign: string
}

function fmt(n: string | number | null | undefined, decimals = 3) {
  if (n == null) return '—'
  const num = typeof n === 'string' ? parseFloat(n) : n
  return isNaN(num) ? '—' : num.toLocaleString('es-CO', { maximumFractionDigits: decimals })
}

function stockBadge(item: InventoryItem) {
  const stock = parseFloat(item.stock ?? '0')
  const min   = parseFloat(item.minStock ?? '0')
  if (stock <= 0)       return <Badge variant="destructive">Sin stock</Badge>
  if (min > 0 && stock <= min) return <Badge className="bg-amber-500 text-white">Stock bajo</Badge>
  return <Badge variant="outline" className="text-green-600 border-green-400">OK</Badge>
}

function expiryBadge(item: InventoryItem) {
  if (!item.expiresAt) return null
  const diff = Math.ceil((new Date(item.expiresAt).getTime() - Date.now()) / 86400000)
  if (diff < 0)   return <Badge variant="destructive">Vencido</Badge>
  if (diff <= 7)  return <Badge className="bg-orange-500 text-white">Vence en {diff}d</Badge>
  if (diff <= 30) return <Badge className="bg-yellow-500 text-white">Vence en {diff}d</Badge>
  return null
}

export function InventarioClient({ items: initialItems, trackedProducts, canEdit, currencySign }: Props) {
  const [items, setItems]             = useState<InventoryItem[]>(initialItems)
  const [itemModal, setItemModal]     = useState<{ open: boolean; item?: InventoryItem }>({ open: false })
  const [kardexItem, setKardexItem]   = useState<InventoryItem | null>(null)
  const [recetaProduct, setReceta]    = useState<TrackedProduct | null>(null)
  const [tab, setTab]                 = useState<'insumos' | 'recetas'>('insumos')

  const lowStock = items.filter((i) => {
    const s = parseFloat(i.stock ?? '0'), m = parseFloat(i.minStock ?? '0')
    return s <= 0 || (m > 0 && s <= m)
  })
  const expiringSoon = items.filter((i) => {
    if (!i.expiresAt) return false
    const diff = Math.ceil((new Date(i.expiresAt).getTime() - Date.now()) / 86400000)
    return diff >= 0 && diff <= 7
  })

  function onSaved(updated: InventoryItem) {
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.id === updated.id)
      if (idx >= 0) { const next = [...prev]; next[idx] = updated; return next }
      return [updated, ...prev]
    })
  }

  return (
    <div className="p-4 md:p-8 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Inventario</h1>
          <p className="text-muted-foreground">{items.length} insumos · {trackedProducts.length} productos con receta</p>
        </div>
        {canEdit && tab === 'insumos' && (
          <Button onClick={() => setItemModal({ open: true })}>
            <Plus className="h-4 w-4" />
            Nuevo insumo
          </Button>
        )}
      </div>

      {/* Alertas */}
      {(lowStock.length > 0 || expiringSoon.length > 0) && (
        <div className="flex flex-wrap gap-3">
          {lowStock.length > 0 && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 px-4 py-2 text-sm text-amber-800 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4" />
              {lowStock.length} insumo(s) con stock bajo
            </div>
          )}
          {expiringSoon.length > 0 && (
            <div className="flex items-center gap-2 rounded-lg border border-orange-300 bg-orange-50 dark:bg-orange-950/30 px-4 py-2 text-sm text-orange-800 dark:text-orange-300">
              <Calendar className="h-4 w-4" />
              {expiringSoon.length} insumo(s) vencen pronto
            </div>
          )}
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 border-b">
        {(['insumos', 'recetas'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-medium capitalize transition-colors border-b-2 -mb-px ${
              tab === t ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {t === 'insumos' ? `Insumos (${items.length})` : `Recetas (${trackedProducts.length})`}
          </button>
        ))}
      </div>

      {/* Tab: Insumos */}
      {tab === 'insumos' && (
        <>
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-16 gap-3">
              <Package className="h-12 w-12 text-muted-foreground" />
              <p className="text-muted-foreground">No hay insumos registrados</p>
              {canEdit && (
                <Button variant="outline" onClick={() => setItemModal({ open: true })}>
                  Agregar el primero
                </Button>
              )}
            </div>
          ) : (
            <div className="rounded-lg border overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-muted/40">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium">Insumo</th>
                    <th className="text-left px-4 py-3 font-medium">Stock</th>
                    <th className="text-left px-4 py-3 font-medium hidden md:table-cell">Mín.</th>
                    <th className="text-left px-4 py-3 font-medium hidden lg:table-cell">Caducidad</th>
                    <th className="text-left px-4 py-3 font-medium hidden lg:table-cell">Costo/u</th>
                    <th className="text-left px-4 py-3 font-medium">Estado</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {items.map((item) => (
                    <tr key={item.id} className="hover:bg-muted/20 transition-colors">
                      <td className="px-4 py-3 font-medium">{item.name}</td>
                      <td className="px-4 py-3 tabular-nums">
                        {fmt(item.stock)} {item.unit}
                      </td>
                      <td className="px-4 py-3 tabular-nums hidden md:table-cell text-muted-foreground">
                        {fmt(item.minStock)} {item.unit}
                      </td>
                      <td className="px-4 py-3 hidden lg:table-cell text-muted-foreground">
                        {item.expiresAt ? new Date(item.expiresAt + 'T00:00:00').toLocaleDateString('es-CO') : '—'}
                        {' '}{expiryBadge(item)}
                      </td>
                      <td className="px-4 py-3 tabular-nums hidden lg:table-cell text-muted-foreground">
                        {item.costPerUnit ? `${currencySign}${fmt(item.costPerUnit, 0)}` : '—'}
                      </td>
                      <td className="px-4 py-3">{stockBadge(item)}</td>
                      <td className="px-4 py-3">
                        <div className="flex gap-2 justify-end">
                          <Button size="sm" variant="outline" onClick={() => setKardexItem(item)}>
                            Kardex
                          </Button>
                          {canEdit && (
                            <Button size="sm" variant="ghost" onClick={() => setItemModal({ open: true, item })}>
                              Editar
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* Tab: Recetas */}
      {tab === 'recetas' && (
        <>
          {trackedProducts.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-16 gap-3">
              <Boxes className="h-12 w-12 text-muted-foreground" />
              <p className="text-muted-foreground">
                Ningún producto tiene activado &quot;maneja inventario&quot;
              </p>
              <p className="text-xs text-muted-foreground">Actívalo en la edición del producto</p>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {trackedProducts.map((p) => (
                <div key={p.id} className="rounded-lg border p-4 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium text-sm">{p.name}</p>
                    <p className="text-xs text-muted-foreground">Maneja inventario</p>
                  </div>
                  {canEdit && (
                    <Button size="sm" variant="outline" onClick={() => setReceta(p)}>
                      Receta
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Modales */}
      {itemModal.open && (
        <ItemModal
          item={itemModal.item}
          onClose={() => setItemModal({ open: false })}
          onSaved={onSaved}
          currencySign={currencySign}
        />
      )}
      {kardexItem && (
        <KardexModal
          item={kardexItem}
          onClose={() => setKardexItem(null)}
          onMovement={(updated) => onSaved(updated)}
          canEdit={canEdit}
          currencySign={currencySign}
        />
      )}
      {recetaProduct && (
        <RecetaModal
          product={recetaProduct}
          items={items}
          onClose={() => setReceta(null)}
        />
      )}
    </div>
  )
}
