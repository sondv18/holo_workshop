// SPDX-License-Identifier: GPL-3.0-or-later
// Công đoạn (tổ / bước gia công) và máy với năng lực, đơn giá giờ công / giờ máy (docs/02-dac-ta.md A3).
import type { z } from 'zod';
import type { MachineDto, MachineInput, StageDto, StageInput } from '@workshop/shared';
import type { Actor, AppContext } from '../../core/context.ts';
import type { Row } from '../../db/database.ts';
import { conflict, notFound } from '../../core/errors.ts';
import { uuidv7 } from '../../core/ids.ts';
import { requireAny, requirePerm } from '../perm.ts';

/** Năng lực / ngày (phút) và đơn giá giờ máy bình quân của công đoạn, từ các máy đang dùng. */
export function stageCapacity(ctx: AppContext, stageId: string, manualMin: number): { capacityMinPerDay: number; machineRate: number; machines: number } {
  const ms = ctx.db.all<Row>("SELECT hours_per_day, rate_per_hour FROM ws_machines WHERE stage_id = ? AND status = 'active'", stageId);
  if (!ms.length) return { capacityMinPerDay: manualMin, machineRate: 0, machines: 0 };
  return {
    capacityMinPerDay: ms.reduce((n, m) => n + m.hours_per_day * 60, 0),
    machineRate: Math.round(ms.reduce((n, m) => n + m.rate_per_hour, 0) / ms.length),
    machines: ms.length,
  };
}

function stageDto(ctx: AppContext, r: Row): StageDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    sort: r.sort,
    laborRate: r.labor_rate,
    isQc: !!r.is_qc,
    manualCapacityMin: r.manual_capacity_min,
    ...stageCapacity(ctx, r.id, r.manual_capacity_min),
    active: !!r.active,
  };
}

export function requireStage(ctx: AppContext, id: string): Row {
  const r = ctx.db.get<Row>('SELECT * FROM ws_stages WHERE id = ?', id);
  if (!r) throw notFound('Công đoạn');
  return r;
}

export function listStages(ctx: AppContext, actor: Actor): StageDto[] {
  requireAny(actor, ['production.view', 'catalog.manage']);
  return ctx.db.all<Row>('SELECT * FROM ws_stages ORDER BY active DESC, sort, name').map((r) => stageDto(ctx, r));
}

export function saveStage(ctx: AppContext, actor: Actor, id: string | null, i: z.infer<typeof StageInput>): StageDto {
  requirePerm(actor, 'catalog.manage');
  const sid = id ?? uuidv7();
  const now = ctx.now();
  ctx.db.tx(() => {
    if (ctx.db.get('SELECT 1 FROM ws_stages WHERE code = ? COLLATE NOCASE AND id <> ?', i.code, sid)) throw conflict('DUPLICATE', 'Đã có công đoạn cùng mã');
    if (id) {
      requireStage(ctx, id);
      ctx.db.run(
        'UPDATE ws_stages SET code = ?, name = ?, sort = ?, labor_rate = ?, is_qc = ?, manual_capacity_min = ?, active = ?, updated_at = ? WHERE id = ?',
        i.code,
        i.name,
        i.sort,
        i.laborRate,
        i.isQc ? 1 : 0,
        i.manualCapacityMin,
        i.active ? 1 : 0,
        now,
        id,
      );
    } else {
      ctx.db.run(
        'INSERT INTO ws_stages(id, code, name, sort, labor_rate, is_qc, manual_capacity_min, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
        sid,
        i.code,
        i.name,
        i.sort,
        i.laborRate,
        i.isQc ? 1 : 0,
        i.manualCapacityMin,
        i.active ? 1 : 0,
        now,
        now,
      );
    }
    ctx.audit(actor, id ? 'stage.update' : 'stage.create', 'stage', sid, i);
  });
  ctx.notify('catalog');
  return stageDto(ctx, requireStage(ctx, sid));
}

function machineDto(r: Row): MachineDto {
  return { id: r.id, code: r.code, name: r.name, stageId: r.stage_id, stageName: r.stage_name ?? '', hoursPerDay: r.hours_per_day, ratePerHour: r.rate_per_hour, status: r.status, note: r.note };
}

export function listMachines(ctx: AppContext, actor: Actor): MachineDto[] {
  requireAny(actor, ['production.view', 'catalog.manage']);
  return ctx.db.all<Row>('SELECT m.*, s.name AS stage_name FROM ws_machines m JOIN ws_stages s ON s.id = m.stage_id ORDER BY s.sort, m.code').map(machineDto);
}

export function saveMachine(ctx: AppContext, actor: Actor, id: string | null, i: z.infer<typeof MachineInput>): MachineDto {
  requirePerm(actor, 'catalog.manage');
  const mid = id ?? uuidv7();
  const now = ctx.now();
  ctx.db.tx(() => {
    requireStage(ctx, i.stageId);
    if (ctx.db.get('SELECT 1 FROM ws_machines WHERE code = ? COLLATE NOCASE AND id <> ?', i.code, mid)) throw conflict('DUPLICATE', 'Đã có máy cùng mã');
    if (id) {
      if (!ctx.db.get('SELECT 1 FROM ws_machines WHERE id = ?', id)) throw notFound('Máy');
      ctx.db.run(
        'UPDATE ws_machines SET code = ?, name = ?, stage_id = ?, hours_per_day = ?, rate_per_hour = ?, status = ?, note = ?, updated_at = ? WHERE id = ?',
        i.code,
        i.name,
        i.stageId,
        i.hoursPerDay,
        i.ratePerHour,
        i.status,
        i.note,
        now,
        id,
      );
    } else {
      ctx.db.run(
        'INSERT INTO ws_machines(id, code, name, stage_id, hours_per_day, rate_per_hour, status, note, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
        mid,
        i.code,
        i.name,
        i.stageId,
        i.hoursPerDay,
        i.ratePerHour,
        i.status,
        i.note,
        now,
        now,
      );
    }
    ctx.audit(actor, id ? 'machine.update' : 'machine.create', 'machine', mid, i);
  });
  ctx.notify('catalog');
  return machineDto(ctx.db.get<Row>('SELECT m.*, s.name AS stage_name FROM ws_machines m JOIN ws_stages s ON s.id = m.stage_id WHERE m.id = ?', mid)!);
}
