'use client'

import { useState } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { InventoryItem } from '@/lib/db/schema/tenant'

const UNITS = ['unidad', 'kg', 'g', 'L', 'mL', 'lb', 'oz', 'porción']

interface Props {
  item?: InventoryItem
  onClose: () => void
  onSaved: (item: InventoryItem) => void
  currencySign: string
}

export function ItemModal({ item, onClose, onSaved, currencySign }: Props) {
  const [name,        setName]        = useState(item?.name ?? '')
  const [unit,        setUnit]        = useState(item?.unit ?? 'unidad')
  const [stock,       setStock]       = useState(item ? String(parseFloat(item.stock)) : '0')
  const [minStock,    setMinStock]    = useState(item ? String(parseFloat(item.minStock)) : '0')
  const [costPerUnit, setCostPerUnit] = useState(item?.costPerUnit ? String(parseFloat(item.costPerUnit)) : '')
  const [expiresAt,   setExpiresAt]   = useState(item?.expiresAt ?? '')
  const [notes,       setNotes]       = useState(item?.notes ?? '')
  const [loading,     setLoading]     = useState(false)
  const [error,       setError]       = useState('')

  async function save() {
    if (!name.trim()) { setError('El nombre es obligatorio'); return }
    setLoading(true); setError('')
    try {
      const url  = item ? `/api/tenant/inventory/items/${item.id}` : '/api/tenant/inventory/items'
      const method = item ? 'PATCH' : 'POST'
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          unit,
          stock:       parseFloat(stock) || 0,
          minStock:    parseFloat(minStock) || 0,
          costPerUnit: costPerUnit ? parseFloat(costPerUnit) : undefined,
          expiresAt:   expiresAt || undefined,
          notes:       notes.trim() || undefined,
        }),
      })
      if (!res.ok) { const d = await res.json(); setError(d.error ?? 'Error'); return }
      const { data } = await res.json()
      onSaved(data)
      onClose()
    } catch {
      setError('Error de conexión')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{item ? 'Editar insumo' : 'Nuevo insumo'}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1">
            <Label>Nombre</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej: Pulpa de guanábana" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Unidad</Label>
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
              >
                {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label>Stock actual</Label>
              <Input type="number" min="0" step="0.001" value={stock} onChange={(e) => setStock(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Stock mínimo</Label>
              <Input type="number" min="0" step="0.001" value={minStock} onChange={(e) => setMinStock(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Costo / {unit} ({currencySign})</Label>
              <Input type="number" min="0" step="1" value={costPerUnit} onChange={(e) => setCostPerUnit(e.target.value)} placeholder="Opcional" />
            </div>
          </div>
          <div className="space-y-1">
            <Label>Fecha de caducidad</Label>
            <Input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Notas</Label>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Opcional" />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} disabled={loading}>{loading ? 'Guardando…' : 'Guardar'}</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
