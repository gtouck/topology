// 发布与版本。
import { escapeHtml as esc } from '../icons';
import { clearFieldErrors, showFieldError } from '../ui-forms';
import { viewerUrl } from '../server-connection';
import { WorkspaceConflict, documentSignature } from '../workspace';
import { captureDocument } from './canvas';
import { $, showModal, toast } from './dom';
import { finishGroupDrag, flushHistory } from './history';
import { serverMode, storage } from './state';
import { adoptWorkspace, saveDraftNow, storageFailure } from './storage';

export function updatePublicationLabel() {
  const label = document.querySelector<HTMLElement>('#publication-label');
  if (!label || !storage.activeDocument) return;
  const current = storage.workspace?.published(storage.activeDocument.id);
  label.textContent = current ? `r${current.revision}` : '未发布';
}

export function publicationUrl(id: string, revision?: number, publicationId?: string) {
  const url = viewerUrl(); url.searchParams.set('published', id);
  if (revision !== undefined) url.searchParams.set('revision', String(revision));
  if (publicationId) url.searchParams.set('publication', publicationId);
  return url.href;
}

export async function showPublication() {
  finishGroupDrag(); flushHistory(); await saveDraftNow(); if (!storage.workspace) return;
  const current = storage.workspace.published(storage.activeDocument.id), entries = storage.workspace.publications(storage.activeDocument.id);
  const changed = !current || documentSignature(current.document) !== documentSignature(captureDocument());
  showModal('发布与版本', `<p class="modal-description">${serverMode ? '发布保存在服务器，其他浏览器可直接查看。' : '发布保存在当前浏览器。'}自动保存草稿和手动保存拓扑均不改变已发布版本；跨软件使用可导出发布配置或接入宿主存储。</p><div class="publication-summary"><strong>${current ? `当前发布 r${current.revision}` : '尚未发布'}</strong><span>${changed ? '当前草稿含未发布内容' : '草稿与当前发布内容一致'}</span><button class="button" data-action="preview-published" ${current ? '' : 'disabled'}>打开当前发布</button><button class="button" data-action="export-published" ${current ? '' : 'disabled'}>导出发布配置</button></div><input id="publication-expected-revision" type="hidden" value="${current?.revision ?? 0}"/><label class="field">本次发布说明<textarea id="publication-note" maxlength="500" rows="2" placeholder="例如：补充机房业务网连接"></textarea></label><h3>发布历史</h3><p class="field-hint">回滚将创建新的发布版本，不覆盖草稿。每图最多保留 10 版，容量不足时清理较早历史，当前发布始终保留。</p><div class="publication-list">${entries.map(p => `<article class="publication-entry" data-publication-id="${esc(p.id)}"><div><strong>r${p.revision}${current?.id === p.id ? ' · 当前发布' : ''}</strong><time>${esc(new Date(p.publishedAt).toLocaleString('zh-CN'))}</time></div><p>${esc(p.note || '无发布说明')}</p><small>${p.document.topology.nodes.length} 个节点 · ${p.document.topology.edges.length} 条连接${p.rollbackOf ? ` · 回滚来源 ${esc(p.rollbackOf)}` : ''}</small><div class="publication-actions"><button class="button" data-publication-action="preview" data-publication-revision="${p.revision}">查看此版</button><button class="button" data-publication-action="rollback" data-publication-id="${esc(p.id)}" ${p.id === current?.id ? 'disabled' : ''}>回滚到此版</button></div></article>`).join('') || '<p class="muted">还没有发布版本。发布当前配置后，展示入口才能使用。</p>'}</div>`, { action: 'publish-current' });
  $('#modal').classList.add('publication-modal');
}

export function handlePublicationFailure(error: unknown) {
  if (error instanceof WorkspaceConflict) storageFailure(error);
  showFieldError('publication-note', error instanceof Error ? error.message : '发布失败，原发布保持不变');
}

export async function publishCurrent() {
  if (!storage.workspace) return;
  clearFieldErrors($('#modal-content')); flushHistory(); if (!(await saveDraftNow())) { showFieldError('publication-note', storage.error || '草稿未能保存，请先导出备份并重试'); return; }
  try {
    const expected = Number($<HTMLInputElement>('#publication-expected-revision').value), note = $<HTMLTextAreaElement>('#publication-note').value.trim();
    adoptWorkspace(await storage.workspace.publish(captureDocument(), expected, note));
    await showPublication(); toast('已发布当前草稿，发布展示已切换');
  } catch (error) { handlePublicationFailure(error); }
}

export async function handlePublicationAction(target: HTMLElement) {
  const button = target.closest<HTMLButtonElement>('[data-publication-action]');
  if (!button || button.disabled) return false;
  if (button.dataset.publicationAction === 'preview') window.open(publicationUrl(storage.activeDocument.id, Number(button.dataset.publicationRevision), button.closest<HTMLElement>('.publication-entry')?.dataset.publicationId), '_blank', 'noopener');
  if (button.dataset.publicationAction === 'rollback' && storage.workspace) {
    clearFieldErrors($('#modal-content'));
    try {
      adoptWorkspace(await storage.workspace.rollbackPublication(storage.activeDocument.id, button.dataset.publicationId!, Number($<HTMLInputElement>('#publication-expected-revision').value)));
      await showPublication(); toast('已创建回滚发布，草稿和编辑历史保留');
    } catch (error) { handlePublicationFailure(error); }
  }
  return true;
}
