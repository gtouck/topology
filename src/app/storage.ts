// 存储同步：草稿保存、服务器确认、本机恢复副本与页面生命周期。
import { parseWorkspaceImport } from '../../shared/workspace-import';
import { newId, type TopologyDocument } from '../document';
import { downloadBlob, exportFilename } from '../exports';
import { escapeHtml as esc, icon } from '../icons';
import { LIBRARY_KEY, type TopologyLibrary, duplicateDocument, emptyLibrary } from '../library';
import { hasServerStorage, retryServerConnection, serverFetch } from '../server-connection';
import { ServerRecovery } from '../server-recovery';
import { type Workspace, WorkspaceConflict, WorkspaceStore, documentSignature } from '../workspace';
import { RemoteWorkspace } from '../workspace-client';
import { captureDocument } from './canvas';
import { openDocument, showLibrary, updateDocumentChrome } from './documents';
import { $, showModal, time, toast } from './dom';
import { finishGroupDrag, flushHistory } from './history';
import { updatePublicationLabel } from './publishing';
import { editor, editorHistory, serverMode, storage } from './state';

export function updateSaveStatus() {
  if (!storage.activeDocument) return;
  const current = documentSignature(captureDocument()), dirty = current !== storage.savedSignature;
  // During an acknowledged delete the canvas may still show its recovery copy.
  let draft;
  try { draft = storage.workspace?.document(storage.activeDocument.id).draft; } catch { draft = undefined; }
  const label = storage.error ? '草稿保存失败' : storage.pendingSaves ? '正在保存到服务器…' : dirty && current === storage.draftSignature ? `草稿已自动保存${serverMode ? '到服务器' : '到浏览器'} ${draft ? time(new Date(draft.savedAt)) : ''}` : dirty ? '有修改 · 等待自动保存' : serverMode ? '布局已保存到服务器' : '布局已保存到浏览器';
  $('#save-status').innerHTML = `${icon(storage.error ? 'CircleAlert' : dirty ? 'Clock3' : 'Check', 13)}${label}`;
  $('#save-status').classList.toggle('dirty', dirty);
  $('#save-status').classList.toggle('error', !!storage.error);
  $('#draft-notice').hidden = !storage.error;
  $('#draft-message').textContent = storage.error;
  $<HTMLButtonElement>('[data-action="retry-draft"]').disabled = storage.conflict || !storage.workspace;
}

export function adoptWorkspace(state: Workspace) {
  storage.library = { version: 1, activeId: state.activeId, documents: state.documents };
  storage.error = ''; storage.conflict = false;
  if (storage.activeDocument) updatePublicationLabel();
}

export function storageFailure(error: unknown) {
  storage.conflict = error instanceof WorkspaceConflict;
  storage.error = error instanceof WorkspaceConflict ? error.message : `${serverMode ? '服务器' : '本地'}保存失败：${error instanceof Error ? error.message : '存储不可用'}。当前画布仍可导出备份。`;
  clearTimeout(storage.draftSaveTimer); updateSaveStatus();
}

export function scheduleDraftSave() {
  clearTimeout(storage.draftSaveTimer);
  cacheRecovery();
  if (editor.loading || !storage.activeDocument || !storage.workspace || storage.conflict) return;
  if (documentSignature(captureDocument()) !== storage.draftSignature || hasUnconfirmedWrite()) storage.draftSaveTimer = setTimeout(saveDraftNow, 1000);
}

export function hasUnconfirmedWrite() { return storage.pendingSaves > 0 || (storage.workspace instanceof RemoteWorkspace && storage.workspace.hasPendingRequest); }

export function saveDraftNow(force = false) {
  if (storage.restoring) return false;
  clearTimeout(storage.draftSaveTimer);
  if (!storage.workspace || storage.conflict) return false;
  const current = captureDocument(), signature = documentSignature(current);
  if (signature === storage.draftSignature && !force && !hasUnconfirmedWrite()) return true;
  if (storage.workspace instanceof RemoteWorkspace) return saveRemoteDocument(current, false);
  try {
    adoptWorkspace((storage.workspace as WorkspaceStore).saveDraft(current));
    storage.activeDocument = current; storage.draftSignature = signature; updateSaveStatus(); return true;
  } catch (error) { storageFailure(error); return false; }
}

export function cacheRecovery() {
  if (!serverMode || !storage.activeDocument || !storage.workspace || !storage.recoveryCopies) return;
  const current = captureDocument();
  if (documentSignature(current) === storage.draftSignature && !hasUnconfirmedWrite()) return;
  try {
    const remote = storage.workspace.document(current.id);
    storage.recoveryCopies.save(current, documentSignature(remote.draft && !remote.stale ? remote.draft.document : remote.saved));
  } catch (error) {
    storage.error = `本机恢复副本无法写入：${error instanceof Error ? error.message : '浏览器存储不可用'}。请保持页面打开或导出当前图。`;
    updateSaveStatus();
  }
}

export async function saveRemoteDocument(current: TopologyDocument, manual: boolean) {
  if (!(storage.workspace instanceof RemoteWorkspace)) return false;
  cacheRecovery(); storage.pendingSaves++; updateSaveStatus();
  const signature = documentSignature(current);
  try {
    adoptWorkspace(await (manual ? storage.workspace.saveDocument(current) : storage.workspace.saveDraft(current)));
    if (storage.activeDocument.id === current.id) {
      // The ACK confirms the captured snapshot, never the edits made while it was in flight.
      if (manual) storage.savedSignature = signature;
      storage.draftSignature = signature;
      if (documentSignature(captureDocument()) === signature) storage.activeDocument = current;
      else scheduleDraftSave();
    }
    storage.recoveryCopies?.acknowledge(current); updateServerNotice(); return true;
  } catch (error) { storageFailure(error); return false; }
  finally { storage.pendingSaves--; updateSaveStatus(); }
}

export async function retryDraftSave() {
  if (storage.workspace instanceof RemoteWorkspace) {
    try {
      const current = captureDocument(), state = await storage.workspace.retry();
      if (!state.documents.some(document => document.id === current.id)) {
        // A delete may have committed even when its response never arrived.
        // Preserve the visible drawing before switching to a surviving one.
        storage.recoveryCopies?.save(current, storage.draftSignature);
        adoptWorkspace(state); editorHistory.forget(current.id); openDocument(state.activeId); updateServerNotice(); return true;
      }
      adoptWorkspace(state); storage.savedSignature = documentSignature(storage.workspace.document(current.id).saved);
    }
    catch (error) { storageFailure(error); return false; }
  }
  return saveDraftNow(true);
}

export async function commitLibrary(next: TopologyLibrary) {
  if (!storage.workspace) { toast('拓扑库无法读取，请导出当前图并检查存档', true); return false; }
  try { adoptWorkspace(await storage.workspace.updateLibrary(next)); return true; }
  catch (error) { storageFailure(error); toast(storage.error, true); return false; }
}

export async function persistCurrent() {
  finishGroupDrag(); flushHistory();
  clearTimeout(storage.draftSaveTimer);
  const current = captureDocument();
  if (!storage.workspace) return false;
  if (storage.workspace instanceof RemoteWorkspace) return saveRemoteDocument(current, true);
  try {
    adoptWorkspace(await storage.workspace.saveDocument(current));
    storage.activeDocument = current; storage.savedSignature = storage.draftSignature = documentSignature(current); updateSaveStatus(); return true;
  } catch (error) { storageFailure(error); toast(storage.error, true); return false; }
}

function switchWorkspace(local: boolean, documentId?: string) {
  const url = new URL(location.href);
  if (local) url.searchParams.set('workspace', 'local'); else url.searchParams.delete('workspace');
  if (documentId) url.searchParams.set('openDocument', documentId); else url.searchParams.set('browse', '1');
  location.assign(url.href);
}

export async function browseServer() {
  if (hasServerStorage() && await saveDraftNow()) switchWorkspace(false);
}

export async function restoreFromServer() {
  const previous = storage.workspace;
  if (!(previous instanceof RemoteWorkspace)) return;
  finishGroupDrag(); flushHistory();
  clearTimeout(storage.draftSaveTimer);
  storage.restoring = true;
  try {
    const current = captureDocument();
    const latest = await previous.readLatest();
    const state = latest.select(current.id);
    if (!state.documents.some(doc => doc.id === current.id)) throw new Error('服务器上已没有这张拓扑，当前画布已保留');
    if (documentSignature(current) !== storage.draftSignature || previous.hasPendingRequest) {
      if (!storage.recoveryCopies) throw new Error('无法保留未同步修改，请先保存到本机文件');
      storage.recoveryCopies.save(current, storage.draftSignature);
      storage.recoveryCopies = new ServerRecovery(localStorage);
    }
    storage.workspace = latest;
    adoptWorkspace(state);
    openDocument(current.id, { preserveTrail: true, fit: false });
    updateServerNotice();
    toast('已从服务器恢复当前拓扑');
  } finally {
    storage.restoring = false;
    if (storage.workspace === previous) scheduleDraftSave();
  }
}

export async function browseLocal() {
  if (serverMode && await saveDraftNow()) switchWorkspace(true);
}

export async function openFileDocument(parsed: TopologyDocument) {
  if (!(await saveDraftNow())) return;
  const local = serverMode ? new WorkspaceStore(localStorage) : storage.workspace;
  if (!local) throw new Error('浏览器存储不可用，无法打开本机文件');
  const library = local.snapshot();
  const doc = library.documents.some(d => d.id === parsed.id)
    ? { ...parsed, id: newId(), name: `${parsed.name.slice(0, 96)} 导入` } : parsed;
  const next = { version: library.version, activeId: doc.id, documents: [...library.documents, doc] };
  if (serverMode) { await local.updateLibrary(next); switchWorkspace(true, doc.id); return; }
  if (!(await commitLibrary(next))) return;
  openDocument(doc.id);
  $<HTMLDialogElement>('#modal').close();
  toast('已从本机打开，草稿保存在此浏览器');
}

export async function copyToServer() {
  if (serverMode || !hasServerStorage() || !(await saveDraftNow())) return;
  $('#app').inert = true;
  const current = captureDocument();
  const remote = await RemoteWorkspace.connect(serverFetch);
  const library = remote.snapshot();
  const pending = storage.pendingServerCopy;
  const id = pending?.sourceId === current.id ? pending.targetId : current.id;
  const existing = library.documents.find(doc => doc.id === id);
  if (pending?.sourceId === current.id && existing && documentSignature(existing) === documentSignature({ ...current, id })) {
    switchWorkspace(false, id); return;
  }
  const doc = { ...current, id: existing ? newId() : id };
  storage.pendingServerCopy = { sourceId: current.id, targetId: doc.id };
  await remote.updateLibrary({ version: library.version, activeId: doc.id, documents: [...library.documents, doc] });
  switchWorkspace(false, doc.id);
}

export function updateServerNotice() {
  if (!serverMode) return;
  try {
    const count = storage.recoveryCopies?.entries().length || 0;
    $('#server-pending-notice').hidden = !count;
    $('#server-pending-message').textContent = count ? `有 ${count} 份未确认同步的本机恢复副本` : '';
  } catch { $('#server-pending-notice').hidden = false; $('#server-pending-message').textContent = '本机恢复副本无法读取，请先导出当前图备份'; }
}

export function showServerStorage() {
  if (!(storage.workspace instanceof RemoteWorkspace)) return;
  const entries = storage.recoveryCopies?.entries() || [];
  showModal('整库备份与本机副本', `<p class="modal-description">文档、模板、草稿、历史与发布版本保存在服务器。其他浏览器访问同一服务器即可继续使用。运行参数仍由宿主系统接入。</p><div class="server-storage-summary"><strong>${storage.library.documents.length} 张拓扑</strong><span>库版本 ${storage.workspace.serverRevision}</span></div><div class="server-storage-actions"><button class="button" data-action="export-server-library">导出完整拓扑库</button><button class="button" data-action="import-server-library">导入完整库备份</button><button class="button" data-action="storage-reload">重新读取服务器</button></div><input id="server-library-file" type="file" accept=".json,application/json" hidden /><p class="modal-description">导入完整库备份会保留文档、草稿、历史和发布记录；同 ID 内容不一致时拒绝导入。</p><p id="server-storage-error" role="alert"></p><h3>本机恢复副本</h3><p class="modal-description">网络中断或关闭页面前保留的未确认修改。恢复为新图可保留服务器当前内容；确认无用后可移除副本。</p>${entries.map(entry => `<article class="server-recovery-entry" data-recovery-key="${esc(entry.key)}"><strong>${esc(entry.document.name)}</strong><p>${esc(new Date(entry.savedAt).toLocaleString('zh-CN'))} · ${entry.document.topology.nodes.length} 个节点</p><div class="server-storage-actions"><button class="button" data-recovery-action="copy">恢复为新图</button><button class="button" data-recovery-action="export">导出副本</button><button class="button" data-recovery-action="delete">移除副本</button></div></article>`).join('') || '<p class="muted">没有待处理的本机恢复副本。</p>'}`);
  $<HTMLInputElement>('#server-library-file').onchange = async event => {
    const input = event.target as HTMLInputElement, file = input.files?.[0]; if (!file) return;
    await runStorageAction(async () => {
      try {
        if (file.size > 32 * 1024 * 1024) throw new Error('完整库备份不能超过 32 MB');
        const source = parseWorkspaceImport(JSON.parse(await file.text())); await importWorkspace(source);
      } catch (error) { $('#server-storage-error').textContent = error instanceof Error ? error.message : '导入失败'; }
      finally { input.value = ''; }
    });
  };
}

export async function importWorkspace(source: Workspace) {
  if (!(storage.workspace instanceof RemoteWorkspace)) return;
  if (!(await saveDraftNow())) { $('#server-storage-error').textContent = storage.error; return; }
  try {
    adoptWorkspace(await storage.workspace.importWorkspace(source));
    if (!storage.library.documents.some(document => document.id === storage.activeDocument.id)) openDocument(storage.library.activeId);
    updateDocumentChrome(); updateServerNotice(); showServerStorage(); toast('完整拓扑库已导入服务器');
  } catch (error) { storageFailure(error); $('#server-storage-error').textContent = error instanceof Error ? error.message : '导入失败'; }
}

export async function handleRecoveryAction(button: HTMLElement) {
  const key = button.closest<HTMLElement>('[data-recovery-key]')?.dataset.recoveryKey;
  const entry = storage.recoveryCopies?.entries().find(entry => entry.key === key); if (!entry) return;
  if (button.dataset.recoveryAction === 'export') {
    downloadBlob(new Blob([JSON.stringify(entry.document, null, 2)], { type: 'application/json' }), exportFilename(entry.document.name, 'recovery.topology.json')); return;
  }
  if (button.dataset.recoveryAction === 'copy') {
    if (!(await saveDraftNow())) return;
    const copy = duplicateDocument(entry.document); copy.name = `${entry.document.name.slice(0, 90)} 恢复副本`;
    if (!(await commitLibrary({ ...storage.library, activeId: copy.id, documents: [...storage.library.documents, copy] }))) return;
    openDocument(copy.id); toast('已恢复为新图，服务器原图保留');
  }
  storage.recoveryCopies!.remove(entry.key); updateServerNotice(); showServerStorage();
}

export async function runStorageAction(action: () => unknown) {
  if (storage.busy) return;
  storage.busy = true;
  if (serverMode) $('#app').inert = true;
  try { await action(); }
  catch (error) { toast(error instanceof Error ? error.message : '操作失败，请重试', true); }
  finally { storage.busy = false; $('#app').inert = false; }
}

export async function initializeWorkspace() {
  if (serverMode) {
    $('#app').inert = true;
    while (true) {
      try { storage.workspace = await RemoteWorkspace.connect(serverFetch); break; }
      catch (error) { await retryServerConnection(error); }
    }
    try {
      storage.recoveryCopies = new ServerRecovery(localStorage);
      (storage.workspace as RemoteWorkspace).select(localStorage.getItem('topology-server-active') || '');
    } catch { storage.error = '浏览器存储不可用，未同步修改无法在关闭页面后恢复，请及时保存到服务器或导出。'; }
    storage.library = storage.workspace.snapshot(); $('#app').inert = false;
  } else {
    try { storage.workspace = new WorkspaceStore(localStorage); storage.library = storage.workspace.snapshot(); }
    catch (error) {
      storage.library = emptyLibrary();
      storage.error = `存档无法读取：${error instanceof Error ? error.message : '请导入备份'}。已打开临时空图，原存档未覆盖。`;
      toast(storage.error, true);
    }
  }
  const url = new URL(location.href);
  const requested = url.searchParams.get('openDocument');
  const browse = url.searchParams.has('browse');
  if (requested || browse) {
    url.searchParams.delete('openDocument'); url.searchParams.delete('browse');
    history.replaceState(null, '', url);
  }
  openDocument(storage.library.documents.find(doc => doc.id === requested)?.id ?? storage.library.activeId);
  updateServerNotice();
  if (browse) await showLibrary();
}

export function installLifecycle() {
  window.addEventListener('beforeunload', (event) => {
    if (storage.reloadRequested || !storage.activeDocument) return;
    finishGroupDrag();
    if (serverMode) cacheRecovery(); else saveDraftNow();
    const signature = documentSignature(captureDocument());
    if (hasUnconfirmedWrite() || (signature !== storage.savedSignature && signature !== storage.draftSignature)) event.preventDefault();
  });
  window.addEventListener('pagehide', () => { if (!storage.reloadRequested && storage.activeDocument) { if (serverMode) cacheRecovery(); else saveDraftNow(); } });
  document.addEventListener('visibilitychange', () => { if (storage.activeDocument && document.visibilityState === 'hidden') { cacheRecovery(); void saveDraftNow(); } });
  window.addEventListener('storage', (event) => {
    try {
      if (!serverMode && (event.key === LIBRARY_KEY || event.key === null) && storage.workspace?.changedElsewhere()) storageFailure(new WorkspaceConflict());
    } catch (error) { storageFailure(error); }
  });
}
