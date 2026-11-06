'use client'

import { useState, useEffect } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Trash2, Plus } from 'lucide-react'
import type { InventoryItem } from '@/lib/db/schema/tenant'

interface RecipeRow { inventoryItemId: string; quantity: number }
interface SavedRow extends RecipeRow { id: string; itemName: string; itemUnit: string }
interface TrackedProduct { id: string; name: string }

interface Props {
  product: TrackedProduct
  items: InventoryItem[]
  onClose: () => void
}

export function RecetaModal({ product, items, onClose }: Props) {
  const [rows,    setRows]    = useState<{ inventoryItemId: string; quantity: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [saving,  setSaving]  = useState(false)
  const [error,   setError]   = useState('')

  useEffect(() => {
    fetch(`/api/tenant/products/${product.id}/recipe`)
      .then((r) => r.json())
      .then(({ data }: { data: SavedRow[] }) => {
        setRows(data.map((r) => ({ inventoryItemId: r.inventoryItemId, quantity: String(r.quantity) })))
      })
      .finally(() => setLoading(false))
  }, [product.id])

  function addRow() {
    const firstAvailable = items.find((i) => !rows.some((r) => r.inventoryItemId === i.id))
    if (!firstAvailable) return
    setRows((p) => [...p, { inventoryItemId: firstAvailable.id, quantity: '1' }])
  }

  function removeRow(idx: number) {
    setRows((p) => p.filter((_, i) => i !== idx))
  }

  function updateRow(idx: number, field: 'inventoryItemId' | 'quantity', val: string) {
    setRows((p) => { const next = [...p]; next[idx] = { ...next[idx], [field]: val }; return next })
  }

  async function save() {
    const ingredients = rows
      .filter((r) => r.inventoryItemId && parseFloat(r.quantity) > 0)
      .map((r) => ({ inventoryItemId: r.inventoryItemId, quantity: parseFloat(r.quantity) }))

    setSaving(true); setError('')
    try {
      const res = await fetch(`/api/tenant/products/${product.id}/recipe`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ingredients }),
      })
      if (!res.ok) { const d = await res.json(); setError(d.error ?? 'Error'); return }
      onClose()
    } catch {
      setError('Error de conexión')
    } finally {
      setSaving(false)
    }
  }

  const itemUnit = (id: string) => items.find((i) => i.id === id)?.unit ?? ''

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Receta — {product.name}</DialogTitle>
        </DialogHeader>
        <p className="text-xs text-muted-foreground">
          Insumos que se descuentan del inventario al vender 1 unidad de este producto.
        </p>

        {loading ? (
          <p className="text-sm text-muted-foreground py-4 text-center">Cargando…</p>
        ) : (
          <div className="space-y-2 py-2">
            {rows.map((row, idx) => (
              <div key={idx} className="flex gap-2 items-center">
                <select
                  value={row.inventoryItemId}
                  onChange={(e) => updateRow(idx, 'inventoryItemId', e.target.value)}
                  className="flex-1 h-9 rounded-md border border-input bg-background px-3 text-sm"
                >
                  {items.map((i) => (
                    <option key={i.id} value={i.id} disabled={rows.some((r, j) => j !== idx && r.inventoryItemId === i.id)}>
                      {i.name}
                    </option>
                  ))}
                </select>
                <Input
                  type="number" min="0.001" step="0.001"
                  value={row.quantity}
                  onChange={(e) => updateRow(idx, 'quantity', e.target.value)}
                  className="w-24"
                />
                <span className="text-xs text-muted-foreground w-12 shrink-0">{itemUnit(row.inventoryItemId)}</span>
                <Button size="icon" variant="ghost" onClick={() => removeRow(idx)}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            ))}
            {items.length > rows.length && (
              <Button variant="outline" size="sm" onClick={addRow}>
                <Plus className="h-4 w-4" /> Agregar insumo
              </Button>
            )}
            {rows.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-4">
                Sin receta — agrega al menos un insumo
              </p>
            )}
          </div>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} disabled={saving || loading}>
            {saving ? 'Guardando…' : 'Guardar receta'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
