'use client'

import { useState, useEffect } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import type { InventoryItem } from '@/lib/db/schema/tenant'

interface Movement {
  id: string
  type: 'in' | 'out' | 'adjustment' | 'expired'
  quantity: string
  referenceType: string | null
  notes: string | null
  createdAt: string | null
}

interface Props {
  item: InventoryItem
  onClose: () => void
  onMovement: (updated: InventoryItem) => void
  canEdit: boolean
  currencySign: string
}

const TYPE_LABELS: Record<string, string> = {
  in: 'Entrada', out: 'Salida', adjustment: 'Ajuste', expired: 'Merma/vencido',
}
const TYPE_COLORS: Record<string, string> = {
  in: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
  out: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400',
  adjustment: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400',
  expired: 'bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400',
}

export function KardexModal({ item, onClose, onMovement, canEdit }: Props) {
  const [movements, setMovements] = useState<Movement[]>([])
  const [loading,   setLoading]   = useState(true)
  const [type,      setType]      = useState<'in' | 'out' | 'adjustment' | 'expired'>('in')
  const [qty,       setQty]       = useState('')
  const [notes,     setNotes]     = useState('')
  const [saving,    setSaving]    = useState(false)
  const [error,     setError]     = useState('')

  useEffect(() => {
    fetch(`/api/tenant/inventory/items/${item.id}/movements`)
      .then((r) => r.json())
      .then(({ data }) => setMovements(data ?? []))
      .finally(() => setLoading(false))
  }, [item.id])

  async function addMovement() {
    if (!qty || parseFloat(qty) <= 0) { setError('Cantidad inválida'); return }
    setSaving(true); setError('')
    try {
      const res = await fetch(`/api/tenant/inventory/items/${item.id}/movements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, quantity: parseFloat(qty), notes: notes.trim() || undefined }),
      })
      if (!res.ok) { const d = await res.json(); setError(d.error ?? 'Error'); return }
      const { data: newMov } = await res.json()
      setMovements((p) => [newMov, ...p])

      // Recalculate stock locally
      const delta = (type === 'out' || type === 'expired') ? -parseFloat(qty) : parseFloat(qty)
      const updatedItem = { ...item, stock: String(parseFloat(item.stock) + delta) }
      onMovement(updatedItem as InventoryItem)

      setQty(''); setNotes('')
    } catch {
      setError('Error de conexión')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Kardex — {item.name}</DialogTitle>
        </DialogHeader>

        <div className="text-sm text-muted-foreground mb-2">
          Stock actual: <span className="font-semibold text-foreground">
            {parseFloat(item.stock).toLocaleString('es-CO', { maximumFractionDigits: 3 })} {item.unit}
          </span>
        </div>

        {/* Nuevo movimiento manual */}
        {canEdit && (
          <div className="rounded-lg border p-3 space-y-3 bg-muted/30">
            <p className="text-sm font-medium">Registrar movimiento</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Tipo</Label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as typeof type)}
                  className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="in">Entrada</option>
                  <option value="out">Salida manual</option>
                  <option value="adjustment">Ajuste</option>
                  <option value="expired">Merma/vencido</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Cantidad ({item.unit})</Label>
                <Input type="number" min="0.001" step="0.001" value={qty} onChange={(e) => setQty(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Notas</Label>
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Opcional" />
            </div>
            {error && <p className="text-xs text-destructive">{error}</p>}
            <Button size="sm" onClick={addMovement} disabled={saving}>
              {saving ? 'Guardando…' : 'Registrar'}
            </Button>
          </div>
        )}

        {/* Historial */}
        <div className="max-h-64 overflow-y-auto space-y-1 mt-1">
          {loading ? (
            <p className="text-sm text-muted-foreground py-4 text-center">Cargando…</p>
          ) : movements.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4 text-center">Sin movimientos</p>
          ) : movements.map((m) => (
            <div key={m.id} className="flex items-center gap-3 text-sm py-2 border-b last:border-0">
              <span className={`px-2 py-0.5 rounded text-xs font-medium ${TYPE_COLORS[m.type]}`}>
                {TYPE_LABELS[m.type]}
              </span>
              <span className="tabular-nums font-medium">
                {parseFloat(m.quantity) > 0 ? '+' : ''}{parseFloat(m.quantity).toLocaleString('es-CO', { maximumFractionDigits: 3 })} {item.unit}
              </span>
              <span className="text-muted-foreground text-xs ml-auto">
                {m.referenceType === 'order' ? '🛒 Venta' : m.notes || '—'}
              </span>
              <span className="text-muted-foreground text-xs">
                {m.createdAt ? new Date(m.createdAt).toLocaleDateString('es-CO') : ''}
              </span>
            </div>
          ))}
        </div>

        <div className="flex justify-end">
          <Button variant="outline" onClick={onClose}>Cerrar</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
