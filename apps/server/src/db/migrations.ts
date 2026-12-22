// SPDX-License-Identifier: GPL-3.0-or-later
// Migration chỉ THÊM MỚI, không sửa migration đã phát hành. Thời gian lưu mili-giây UTC.
// Mô hình xưởng sản xuất: vật tư / bán thành phẩm / thành phẩm theo lô (ws_items, ws_lots, ws_moves) — định mức
// BOM có phiên bản (ws_boms, ws_bom_lines, ws_bom_ops) — công đoạn & máy (ws_stages, ws_machines) — lệnh sản xuất
// (ws_work_orders, ws_wo_materials, ws_wo_ops, ws_op_reports, ws_wo_events) — đơn hàng & giao hàng (ws_sales_orders,
// ws_so_lines, ws_so_payments, ws_deliveries, ws_so_events) — ca thu tiền (cash_shifts). Xem docs/02-dac-ta.md.

export interface Migration {
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    name: '0001_init',
    sql: `
CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at INTEGER NOT NULL);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','manager','planner','storekeeper','worker','qc','sales')),
  active INTEGER NOT NULL DEFAULT 1,
  last_login_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  meta_json TEXT,
  ip TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_audit_time ON audit_log(created_at);
`,
  },
  {
    // Xưởng sản xuất (bản 0.1). Số lượng kho: số nguyên phần nghìn đơn vị (milli). Tiền: số nguyên đồng.
    name: '0002_workshop',
    sql: `
CREATE TABLE ws_items (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('material','semi','finished')),
  unit TEXT NOT NULL,
  min_milli INTEGER NOT NULL DEFAULT 0,
  std_cost INTEGER NOT NULL DEFAULT 0,
  sale_price INTEGER NOT NULL DEFAULT 0,
  shelf_days INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_ws_items_kind ON ws_items(kind, active);

CREATE TABLE ws_stages (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  labor_rate INTEGER NOT NULL DEFAULT 0,
  is_qc INTEGER NOT NULL DEFAULT 0,
  manual_capacity_min INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE ws_machines (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  stage_id TEXT NOT NULL REFERENCES ws_stages(id),
  hours_per_day INTEGER NOT NULL DEFAULT 8,
  rate_per_hour INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','maintenance','retired')),
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE ws_boms (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES ws_items(id),
  version INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  activated_at INTEGER,
  UNIQUE (item_id, version)
);
CREATE UNIQUE INDEX idx_ws_boms_active ON ws_boms(item_id) WHERE status = 'active';

CREATE TABLE ws_bom_lines (
  bom_id TEXT NOT NULL REFERENCES ws_boms(id) ON DELETE CASCADE,
  component_id TEXT NOT NULL REFERENCES ws_items(id),
  qty_milli INTEGER NOT NULL,
  PRIMARY KEY (bom_id, component_id)
);

CREATE TABLE ws_bom_ops (
  bom_id TEXT NOT NULL REFERENCES ws_boms(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  stage_id TEXT NOT NULL REFERENCES ws_stages(id),
  std_sec INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bom_id, seq)
);

-- Đơn hàng của khách
CREATE TABLE ws_sales_orders (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  client_key TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','confirmed','delivered','cancelled')),
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  due_at INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0,
  discount_reason TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  confirmed_at INTEGER,
  delivered_at INTEGER,
  cancelled_at INTEGER,
  cancel_reason TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_ws_so_status ON ws_sales_orders(status, due_at);

CREATE TABLE ws_so_lines (
  id TEXT PRIMARY KEY,
  so_id TEXT NOT NULL REFERENCES ws_sales_orders(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES ws_items(id),
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  qty INTEGER NOT NULL,
  unit_price INTEGER NOT NULL,
  delivered_qty INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_ws_so_lines_so ON ws_so_lines(so_id);

CREATE TABLE ws_so_payments (
  id TEXT PRIMARY KEY,
  so_id TEXT NOT NULL REFERENCES ws_sales_orders(id),
  kind TEXT NOT NULL CHECK (kind IN ('payment','refund')),
  method TEXT NOT NULL,
  amount INTEGER NOT NULL,
  ref TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  client_key TEXT UNIQUE,
  user_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_ws_so_pay_time ON ws_so_payments(created_at);

CREATE TABLE ws_deliveries (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  so_id TEXT NOT NULL REFERENCES ws_sales_orders(id),
  client_key TEXT UNIQUE,
  receiver TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL DEFAULT 0,
  cogs INTEGER NOT NULL DEFAULT 0,
  lines_json TEXT NOT NULL DEFAULT '[]',
  user_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_ws_deliveries_so ON ws_deliveries(so_id);
CREATE INDEX idx_ws_deliveries_time ON ws_deliveries(created_at);

CREATE TABLE ws_so_events (
  id TEXT PRIMARY KEY,
  so_id TEXT NOT NULL REFERENCES ws_sales_orders(id),
  action TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  user_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_ws_so_events ON ws_so_events(so_id, created_at);

-- Lệnh sản xuất: BOM chốt vào lệnh lúc lập (vật tư cần + tuyến công đoạn), giá định mức chốt / 1 sản phẩm
CREATE TABLE ws_work_orders (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  client_key TEXT UNIQUE,
  item_id TEXT NOT NULL REFERENCES ws_items(id),
  bom_id TEXT NOT NULL REFERENCES ws_boms(id),
  qty INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','released','in_progress','closed','cancelled')),
  plan_day TEXT NOT NULL,
  due_at INTEGER,
  so_id TEXT REFERENCES ws_sales_orders(id),
  so_line_id TEXT REFERENCES ws_so_lines(id),
  unit_material_std INTEGER NOT NULL DEFAULT 0,
  unit_labor_std INTEGER NOT NULL DEFAULT 0,
  unit_machine_std INTEGER NOT NULL DEFAULT 0,
  received_qty INTEGER NOT NULL DEFAULT 0,
  actual_unit_cost INTEGER,
  note TEXT NOT NULL DEFAULT '',
  close_note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  released_at INTEGER,
  started_at INTEGER,
  closed_at INTEGER,
  cancelled_at INTEGER,
  cancel_reason TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_ws_wo_status ON ws_work_orders(status, plan_day);
CREATE INDEX idx_ws_wo_so ON ws_work_orders(so_id);

CREATE TABLE ws_wo_materials (
  wo_id TEXT NOT NULL REFERENCES ws_work_orders(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES ws_items(id),
  per_unit_milli INTEGER NOT NULL,
  std_unit_cost INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (wo_id, item_id)
);

CREATE TABLE ws_wo_ops (
  id TEXT PRIMARY KEY,
  wo_id TEXT NOT NULL REFERENCES ws_work_orders(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  stage_id TEXT NOT NULL REFERENCES ws_stages(id),
  stage_name TEXT NOT NULL,
  is_qc INTEGER NOT NULL DEFAULT 0,
  std_sec INTEGER NOT NULL DEFAULT 0,
  UNIQUE (wo_id, seq)
);

CREATE TABLE ws_op_reports (
  id TEXT PRIMARY KEY,
  wo_id TEXT NOT NULL REFERENCES ws_work_orders(id),
  op_id TEXT NOT NULL REFERENCES ws_wo_ops(id),
  machine_id TEXT REFERENCES ws_machines(id),
  good_qty INTEGER NOT NULL DEFAULT 0,
  scrap_qty INTEGER NOT NULL DEFAULT 0,
  rework_qty INTEGER NOT NULL DEFAULT 0,
  machine_min INTEGER NOT NULL DEFAULT 0,
  labor_min INTEGER NOT NULL DEFAULT 0,
  labor_cost INTEGER NOT NULL DEFAULT 0,
  machine_cost INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  client_key TEXT UNIQUE,
  user_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_ws_op_reports_wo ON ws_op_reports(wo_id, created_at);
CREATE INDEX idx_ws_op_reports_time ON ws_op_reports(created_at);

CREATE TABLE ws_wo_events (
  id TEXT PRIMARY KEY,
  wo_id TEXT NOT NULL REFERENCES ws_work_orders(id),
  kind TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  client_key TEXT UNIQUE,
  user_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_ws_wo_events ON ws_wo_events(wo_id, created_at);

-- Kho theo lô: không lô nào âm; giá vốn theo lô (thành phẩm: định mức khi nhập, thực tế khi quyết toán)
CREATE TABLE ws_lots (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  item_id TEXT NOT NULL REFERENCES ws_items(id),
  qty_in_milli INTEGER NOT NULL,
  qty_left_milli INTEGER NOT NULL CHECK (qty_left_milli >= 0),
  unit_cost INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL CHECK (source IN ('purchase','output','opening')),
  wo_id TEXT REFERENCES ws_work_orders(id),
  supplier TEXT NOT NULL DEFAULT '',
  supplier_lot TEXT NOT NULL DEFAULT '',
  received_at INTEGER NOT NULL,
  expires_at INTEGER,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT
);
CREATE INDEX idx_ws_lots_item ON ws_lots(item_id, qty_left_milli, received_at);
CREATE INDEX idx_ws_lots_wo ON ws_lots(wo_id);

CREATE TABLE ws_moves (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES ws_items(id),
  lot_id TEXT NOT NULL REFERENCES ws_lots(id),
  kind TEXT NOT NULL CHECK (kind IN ('in','issue','return','output','deliver','scrap','count')),
  qty_milli INTEGER NOT NULL,
  unit_cost INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL DEFAULT 0,
  wo_id TEXT REFERENCES ws_work_orders(id),
  delivery_id TEXT REFERENCES ws_deliveries(id),
  reason TEXT NOT NULL DEFAULT '',
  client_key TEXT UNIQUE,
  user_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_ws_moves_item ON ws_moves(item_id, created_at);
CREATE INDEX idx_ws_moves_lot ON ws_moves(lot_id);
CREATE INDEX idx_ws_moves_wo ON ws_moves(wo_id);
CREATE INDEX idx_ws_moves_delivery ON ws_moves(delivery_id);
CREATE INDEX idx_ws_moves_time ON ws_moves(created_at);

-- Ca thu tiền & đối soát
CREATE TABLE cash_shifts (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  opening_cash INTEGER NOT NULL DEFAULT 0,
  counted_cash INTEGER,
  expected_cash INTEGER,
  summary_json TEXT,
  note TEXT NOT NULL DEFAULT '',
  opened_by TEXT,
  opened_at INTEGER NOT NULL,
  closed_by TEXT,
  closed_at INTEGER
);
CREATE INDEX idx_shifts_status ON cash_shifts(status, opened_at);
`,
  },
];
