// SPDX-License-Identifier: GPL-3.0-or-later
import { roleCan, type Permission } from '@workshop/shared';
import type { Actor } from '../core/context.ts';
import { forbidden } from '../core/errors.ts';

/** Máy chủ luôn kiểm quyền, giao diện chỉ ẩn/hiện cho gọn. */
export function requirePerm(actor: Actor, p: Permission): void {
  if (!roleCan(actor.role, p)) throw forbidden();
}

/** Cần ít nhất một trong các quyền. */
export function requireAny(actor: Actor, ps: Permission[]): void {
  if (!ps.some((p) => roleCan(actor.role, p))) throw forbidden();
}
