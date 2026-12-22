// SPDX-License-Identifier: GPL-3.0-or-later
// Các file đi kèm bản phát hành không còn sót tên của khuôn dựng (HOLO Salon).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
const files = ['THIRD_PARTY_LICENSES.txt', 'launcher/app.manifest', 'deploy/.env.example', 'docs/04-cai-dat-vps.md'].filter((f) => fs.existsSync(path.join(root, f)));

describe('file phát hành', () => {
  it.each(files)('%s không còn tên của khuôn (Salon)', (f) => {
    expect(read(f)).not.toMatch(/salon/i);
  });
  // Cài VPS: không còn tên của khuôn HOLO Eat (thư mục /opt/holo-eat, biến EAT_*, repo holo_eat, eat.db)
  const vps = ['deploy/install.sh', 'deploy/backup-now.sh', 'deploy/docker-compose.yml', 'deploy/.env.example', 'deploy/Caddyfile', 'Dockerfile', 'docs/04-cai-dat-vps.md'];
  it.each(vps)('%s không còn tên của khuôn HOLO Eat', (f) => {
    const s = read(f);
    expect(s).not.toMatch(/holo[ _-]?eat|\bEAT_|eat\.db|\beat-/i);
  });
  it('install.sh mặc định cài vào /opt/holo-workshop, ghi .env tiền tố WS_; ví dụ phiên bản khớp 0.x', () => {
    const sh = read('deploy/install.sh');
    expect(sh).toContain('DIR=${WS_INSTALL_DIR:-/opt/holo-workshop}');
    expect(sh).toMatch(/printf 'WS_DOMAIN=%s\\nWS_SECRET=%s/);
    const compose = read('deploy/docker-compose.yml');
    for (const m of compose.matchAll(/\$\{(\w+):\?/g)) expect(sh, m[1]).toContain(`${m[1]}=`);
    expect(read('deploy/.env.example')).not.toMatch(/\b0\.2\b/);
    const major = JSON.parse(read('package.json')).version.split('.')[0];
    expect(read('docs/04-cai-dat-vps.md')).not.toMatch(new RegExp(`\`${Number(major) + 1}\\.`));
  });
  it('số phiên bản trùng nhau ở 4 package.json, bộ cài, manifest và launcher', () => {
    const v = JSON.parse(read('package.json')).version as string;
    expect(v).toMatch(/^\d+\.\d+\.\d+$/);
    for (const p of ['apps/server/package.json', 'apps/web/package.json', 'packages/shared/package.json']) expect(JSON.parse(read(p)).version, p).toBe(v);
    expect(read('installer/WorkshopHoloAI.nsi')).toContain(`!define VERSION "${v}"`);
    expect(read('launcher/app.manifest')).toContain(`version="${v}.0"`);
    expect(read('launcher/WorkshopHoloAI.cs')).toContain(`AssemblyInformationalVersion("${v}")`);
    expect(fs.existsSync(path.join(root, `docs/release-notes/v${v}.md`))).toBe(true);
  });
  it('manifest của launcher mang tên WorkshopHoloAI', () => {
    expect(read('launcher/app.manifest')).toContain('name="WorkshopHoloAI.Launcher"');
  });
  it('file giấy phép bên thứ ba ghi tên HOLO Workshop', () => {
    expect(read('THIRD_PARTY_LICENSES.txt').split(/\r?\n/)[0]).toMatch(/^HOLO Workshop /);
  });
});
