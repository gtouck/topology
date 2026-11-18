import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBackup } from '../scripts/backup';

test('运行中的 WAL 数据库能备份为独立一致快照，旧版账户文件留在原目录', () => {
  const root = mkdtempSync(join(tmpdir(), 'topology-backup-'));
  const db = new Database(join(root, 'workspace.sqlite'));
  try {
    db.exec('PRAGMA journal_mode=WAL; CREATE TABLE documents (name TEXT); INSERT INTO documents VALUES (\'first\')');
    writeFileSync(join(root, 'admin-auth.json'), '{"passwordHash":"test-only"}');
    const backup = createBackup(root);
    db.exec('INSERT INTO documents VALUES (\'later\')');
    const snapshot = new Database(join(backup, 'workspace.sqlite'), { readonly: true });
    try {
      expect(snapshot.query('SELECT name FROM documents').all()).toEqual([{ name: 'first' }]);
      expect(snapshot.query('PRAGMA quick_check').get()).toEqual({ quick_check: 'ok' });
    } finally { snapshot.close(); }
    expect(existsSync(join(backup, 'admin-auth.json'))).toBe(false);
    expect(existsSync(join(root, 'admin-auth.json'))).toBe(true);
    expect(existsSync(join(backup, 'workspace.sqlite-wal'))).toBe(false);
    if (process.platform !== 'win32') {
      expect(statSync(join(backup, 'workspace.sqlite')).mode & 0o777).toBe(0o600);
    }
  } finally { db.close(); rmSync(root, { recursive: true, force: true }); }
});

test('数据库不存在时备份明确失败，不创建空数据库', () => {
  const root = mkdtempSync(join(tmpdir(), 'topology-backup-'));
  try {
    expect(() => createBackup(root)).toThrow('数据库不存在');
    expect(existsSync(join(root, 'workspace.sqlite'))).toBe(false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
