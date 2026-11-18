import { escapeHtml } from './icons';
import './server-storage.css';

export const hasServerStorage = () => document.querySelector('meta[name="topology-storage"]')?.getAttribute('content') === 'server';
export const isServerMode = () => hasServerStorage() && new URL(location.href).searchParams.get('workspace') !== 'local';

export function viewerUrl() {
  const url = new URL('./viewer.html', location.href);
  if (hasServerStorage() && !isServerMode()) url.searchParams.set('workspace', 'local');
  return url;
}
export async function serverFetch(path: string, init: RequestInit = {}) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 20_000);
  try { return await fetch(path, { ...init, cache: 'no-store', signal: controller.signal }); }
  catch (error) { throw new Error(error instanceof Error && error.name === 'AbortError' ? '服务器响应超时，请检查连接后重试' : '无法连接服务器，请检查网络后重试'); }
  finally { clearTimeout(timer); }
}

export async function retryServerConnection(error: unknown): Promise<void> {
  const dialog = document.createElement('dialog'); dialog.className = 'server-reconnect';
  dialog.innerHTML = `<h2>服务器暂时不可用</h2><p role="alert">${escapeHtml(error instanceof Error ? error.message : '无法读取拓扑库')}</p><p>服务器中的图和本机未同步副本会保留。连接恢复后可继续。</p><button class="button primary" id="server-reconnect">重新连接</button>`;
  if (!location.pathname.endsWith('viewer.html')) {
    const local = document.createElement('a');
    local.className = 'button'; local.textContent = '打开本机拓扑';
    const url = new URL(location.href); url.searchParams.set('workspace', 'local'); url.searchParams.set('browse', '1');
    url.searchParams.delete('openDocument'); local.href = url.href; dialog.append(local);
  }
  document.body.append(dialog); dialog.showModal(); dialog.addEventListener('cancel', event => event.preventDefault());
  await new Promise<void>(resolve => { dialog.querySelector('button')!.onclick = () => { dialog.close(); dialog.remove(); resolve(); }; });
}

export function showServerError(error: unknown): void {
  let notice = document.querySelector<HTMLElement>('#server-connection-error');
  if (!notice) { notice = document.createElement('div'); notice.id = 'server-connection-error'; notice.setAttribute('role', 'status'); document.body.append(notice); }
  notice.textContent = error instanceof Error ? error.message : '服务器数据更新失败';
}
