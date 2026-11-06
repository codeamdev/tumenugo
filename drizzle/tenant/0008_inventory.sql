-- Módulo de inventario: materias primas, recetas y kardex

CREATE TYPE inventory_movement_type AS ENUM ('in', 'out', 'adjustment', 'expired');

-- Materias primas / insumos
CREATE TABLE inventory_items (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name           TEXT NOT NULL,
  unit           TEXT NOT NULL DEFAULT 'unidad',
  stock          NUMERIC(12, 3) NOT NULL DEFAULT 0,
  min_stock      NUMERIC(12, 3) NOT NULL DEFAULT 0,
  cost_per_unit  NUMERIC(12, 2),
  expires_at     DATE,
  notes          TEXT,
  is_active      BOOLEAN NOT NULL DEFAULT true,
  created_at     TIMESTAMPTZ DEFAULT now(),
  updated_at     TIMESTAMPTZ DEFAULT now()
);

-- Recetas: qué insumos consume 1 unidad de cada producto terminado
CREATE TABLE product_recipes (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id          UUID NOT NULL,
  inventory_item_id   UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  quantity            NUMERIC(12, 3) NOT NULL,
  UNIQUE (product_id, inventory_item_id)
);

-- Kardex: movimientos de inventario
CREATE TABLE inventory_movements (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_item_id   UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  type                inventory_movement_type NOT NULL,
  quantity            NUMERIC(12, 3) NOT NULL,
  reference_type      TEXT,
  reference_id        UUID,
  notes               TEXT,
  created_by          UUID,
  created_at          TIMESTAMPTZ DEFAULT now()
);

-- Flag en productos: si maneja inventario con receta
ALTER TABLE products ADD COLUMN IF NOT EXISTS tracks_inventory BOOLEAN NOT NULL DEFAULT false;
