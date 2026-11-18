import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, rm, mkdir, writeFile, stat, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ServerOptions } from '../../server/index';
import type { WorkspaceResponse } from '../../shared/api';

const resources: { application: Awaited<ReturnType<typeof createServer>>; directory: string; options: ServerOptions }[] = [];
async function start(options: Partial<ServerOptions> = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'topology-http-')), siteDir = join(directory, 'site');
  await mkdir(siteDir); await writeFile(join(siteDir, 'index.html'), '<!doctype html><html><head><title>Tool</title></head><body>工具</body></html>');
  await writeFile(join(siteDir, 'viewer.html'), '<html><head></head><body>展示</body></html>');
  const config: ServerOptions = { dataDir: join(directory, 'data'), siteDir, hostname: '127.0.0.1', port: 0, ...options };
  const application = await createServer(config), resource = { application, directory, options: config }; resources.push(resource);
  const origin = () => `http://127.0.0.1:${resource.application.server.port}`;
  const request = (path: string, body?: unknown, headers: Record<string, string> = {}) => fetch(`${origin()}${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { ...(body === undefined ? {} : { 'content-type': 'application/json', origin: origin() }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { resource, origin, request };
}
afterEach(async () => {
  for (const resource of resources.splice(0)) { await resource.application.close(); await rm(resource.directory, { recursive: true, force: true }); }
});

describe('HTTP 服务与共享拓扑库', () => {
  test('无需身份认证即可读写，重启时读取原库并忽略旧版账户文件', async () => {
    const app = await start();
    expect((await app.request('/api/health')).status).toBe(200);
    const response = await app.request('/api/workspace');
    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toBeNull();
    const before = await response.json() as WorkspaceResponse;
    const document = { ...before.workspace.documents[0], name: '重启后仍可读' };
    const write = await app.request('/api/workspace/commands', { expectedRevision: before.revision, requestId: 'request-persistent', command: { type: 'saveDocument', document } });
    expect(write.status).toBe(200);
    expect(write.headers.get('set-cookie')).toBeNull();
    const credentialFile = join(app.resource.options.dataDir!, 'admin-credentials.json');
    expect(await stat(credentialFile).catch((error: NodeJS.ErrnoException) => error.code)).toBe('ENOENT');
    await writeFile(credentialFile, '{旧版账户文件损坏');
    await app.resource.application.close(); app.resource.application = await createServer(app.resource.options);
    expect((await (await app.request('/api/workspace')).json() as WorkspaceResponse).workspace.documents[0].name).toBe(document.name);
  });

  test('旧版登录、退出和会话路由返回 404', async () => {
    const app = await start();
    expect((await app.request('/api/login', {})).status).toBe(404);
    expect((await app.request('/api/logout', {})).status).toBe(404);
    expect((await app.request('/api/session')).status).toBe(404);
  });

  test('独立请求可以读取已提交内容，过期版本写入返回 409', async () => {
    const app = await start();
    const state = await (await app.request('/api/workspace')).json() as WorkspaceResponse;
    const first = { expectedRevision: state.revision, requestId: 'first-browser-write', command: { type: 'saveDraft', document: { ...state.workspace.documents[0], name: '浏览器 A 草稿' } } };
    expect((await app.request('/api/workspace/commands', first)).status).toBe(200);
    const failed = await app.request('/api/workspace/commands', { ...first, requestId: 'second-browser-write' });
    expect(failed.status).toBe(409); expect((await failed.json()).error.code).toBe('WORKSPACE_CONFLICT');
    const other = await (await app.request('/api/workspace')).json() as WorkspaceResponse;
    expect(other.workspace.editing.drafts[0].document.name).toBe('浏览器 A 草稿');
  });

  test('rejects cross-origin writes, malformed JSON, unknown fields and oversized bodies without leaking server errors', async () => {
    const app = await start({ maxBodyBytes: 4096 });
    const originResponse = await app.request('/api/workspace/commands', {}, { origin: 'https://untrusted.example' });
    expect(originResponse.status).toBe(403); expect((await originResponse.json()).error.code).toBe('ORIGIN_REJECTED');
    const before = await (await app.request('/api/workspace')).json() as WorkspaceResponse;
    const removedMigration = await app.request('/api/workspace/commands', { expectedRevision: before.revision, requestId: 'removed-browser-migration', command: { type: 'migrateWorkspace', workspace: {} } });
    expect(removedMigration.status).toBe(422); expect((await removedMigration.json()).error.code).toBe('INVALID_INPUT');
    const unknownField = await app.request('/api/workspace/commands', { expectedRevision: before.revision, requestId: 'unknown-field', command: { type: 'discardDraft', documentId: before.workspace.documents[0].id, extra: true } });
    expect(unknownField.status).toBe(422);
    expect(await (await app.request('/api/workspace')).json()).toEqual(before);
    const malformed = await fetch(`${app.origin()}/api/workspace/commands`, { method: 'POST', headers: { origin: app.origin(), 'content-type': 'application/json' }, body: '{broken' });
    expect(malformed.status).toBe(422);
    const large = await app.request('/api/workspace/commands', { text: 'x'.repeat(5000) });
    expect(large.status).toBe(413); expect((await large.json()).error.code).toBe('BODY_TOO_LARGE');
    expect((await app.request('/api/workspace')).status).toBe(200);
  });

  test('serves no-store HTML with server marker, falls back only to older assets and never exposes data or symlinks outside site', async () => {
    const releasesDir = await mkdtemp(join(tmpdir(), 'topology-releases-'));
    try {
      await mkdir(join(releasesDir, '20250101', 'site', 'assets'), { recursive: true });
      await writeFile(join(releasesDir, '20250101', 'site', 'assets', 'old-ABCDEF123.js'), 'export const old = true;');
      await writeFile(join(releasesDir, '20250101', 'site', 'old.html'), '<html>old</html>');
      const app = await start({ releasesDir });
      const page = await app.request('/'); expect(page.headers.get('cache-control')).toBe('no-store');
      expect(await page.text()).toContain('<meta name="topology-storage" content="server">');
      expect(await (await app.request('/viewer.html')).text()).toContain('topology-storage');
      const asset = await app.request('/assets/old-ABCDEF123.js'); expect(asset.status).toBe(200); expect(asset.headers.get('cache-control')).toContain('immutable');
      expect((await app.request('/old.html')).status).toBe(404);
      expect((await app.request('/data/workspace.sqlite')).status).toBe(404);
      expect((await app.request('/%2e%2e/data/workspace.sqlite')).status).toBe(404);
      try {
        await symlink(join(app.resource.options.dataDir!, 'workspace.sqlite'), join(app.resource.options.siteDir!, 'workspace.sqlite'));
        expect((await app.request('/workspace.sqlite')).status).toBe(404);
      } catch (error) {
        if (process.platform !== 'win32' || !['EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
        console.warn('跳过符号链接检查：当前 Windows 账户无法创建符号链接');
      }
      expect((await app.request('/api/health')).headers.get('cache-control')).toBe('no-store');
    } finally { await rm(releasesDir, { recursive: true, force: true }); }
  });

});
