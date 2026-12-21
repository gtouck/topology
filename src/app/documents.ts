// 拓扑库、文档切换、子拓扑导航、草稿历史。
import { isDeviceNode } from '../diagram-rendering';
import { type TopologyDocument, categories, installEditorTemplates } from '../document';
import { escapeHtml as esc, icon } from '../icons';
import { duplicateDocument, removeDocument } from '../library';
import { viewerUrl, hasServerStorage } from '../server-connection';
import { type LibrarySort, categoryLabel, documentThumbnail, findDocuments } from '../library-presentation';
import { type DeviceData, type LinkKind, linkTypes } from '../topology';
import { type LocalVersion, documentSignature } from '../workspace';
import { captureDocument, loadTopology, selectCell } from './canvas';
import { $, showModal, time, toast } from './dom';
import { finishGroupDrag, flushHistory, updateHistoryButtons } from './history';
import { renderSidebar, setMode } from './mode';
import { updatePublicationLabel } from './publishing';
import { resetOutage } from './runtime';
import { editor, editorHistory, filters, navigationTrail, runtime, serverMode, storage, ui, view } from './state';
import { adoptWorkspace, commitLibrary, saveDraftNow, storageFailure, updateSaveStatus } from './storage';

export function applyEditorDocument(document: TopologyDocument, fit = false) {
  storage.activeDocument = structuredClone(document); installEditorTemplates(storage.activeDocument);
  loadTopology(storage.activeDocument.topology, fit, true);
  renderSidebar(); updateDocumentChrome();
}

export function openDocument(id: string, options: { fit?: boolean; preserveTrail?: boolean } = {}) {
  if (!options.preserveTrail) navigationTrail.length = 0;
  const doc = storage.library.documents.find((d) => d.id === id);
  if (!doc) return;
  if (serverMode) { try { localStorage.setItem('topology-server-active', id); } catch { /* A view preference is optional. */ } }
  clearTimeout(storage.draftSaveTimer);
  const recovery = storage.workspace?.document(id);
  const recovered = recovery?.draft && !recovery.stale ? recovery.draft.document : doc;
  storage.activeDocument = structuredClone(recovered); installEditorTemplates(storage.activeDocument);
  storage.savedSignature = documentSignature(doc); storage.draftSignature = documentSignature(recovered);
  resetOutage(); runtime.tick = 0; runtime.lastUpdate = new Date();
  filters.clear(); Object.keys(linkTypes).forEach((kind) => filters.add(kind as LinkKind));
  document.querySelectorAll<HTMLElement>('[data-filter]').forEach((button) => { button.classList.add('active'); button.setAttribute('aria-pressed', 'true'); });
  editorHistory.activate(storage.activeDocument);
  loadTopology(storage.activeDocument.topology, options.fit !== false);
  setMode(editor.mode); updateSaveStatus(); updateHistoryButtons();
  if (recovery?.draft) toast(recovery.stale ? '找到基于较早版本的草稿，请在“草稿与历史”中选择恢复' : `已恢复 ${time(new Date(recovery.draft.savedAt))} 自动保存的草稿`);
}

export function updateNavigationTrail() {
  const trail = $('#navigation-trail'); trail.hidden = !navigationTrail.length;
  if (navigationTrail.length) $('#navigation-parent').textContent = `返回 ${storage.library.documents.find(document => document.id === navigationTrail.at(-1)!.id)?.name || '上级拓扑'}`;
}

export async function openChildTopology() {
  if (!editor.selected || !isDeviceNode(editor.selected)) return;
  const target = editor.selected.getData<DeviceData>().childTopologyId;
  if (!target || !storage.library.documents.some(document => document.id === target)) { toast('当前库中未找到子拓扑，请导入目标拓扑或重新绑定', true); return; }
  if (!(await saveDraftNow())) return;
  const parent = { id: storage.activeDocument.id, zoom: view.graph.zoom(), translation: { ...view.graph.translate() }, selected: editor.selected.id };
  if (await commitLibrary({ ...storage.library, activeId: target })) {
    navigationTrail.push(parent); if (navigationTrail.length > 20) navigationTrail.shift();
    openDocument(target, { preserveTrail: true });
  }
}

export async function navigateBack() {
  const parent = navigationTrail.at(-1); if (!parent || !(await saveDraftNow())) return;
  if (!storage.library.documents.some(document => document.id === parent.id)) { navigationTrail.pop(); updateNavigationTrail(); toast('上级拓扑已不存在', true); return; }
  if (await commitLibrary({ ...storage.library, activeId: parent.id })) {
    navigationTrail.pop(); openDocument(parent.id, { preserveTrail: true, fit: false });
    view.graph.zoomTo(parent.zoom); view.graph.translate(parent.translation.tx, parent.translation.ty);
    if (parent.selected) selectCell(view.graph.getCellById(parent.selected));
  }
}

export function updateDocumentChrome() {
  if (!storage.activeDocument) return;
  $('#library-count').textContent = String(storage.library.documents.length);
  $('.station-picker').innerHTML = `<span class="station-avatar">${icon('Network', 17)}</span><span><strong title="${esc(storage.activeDocument.name)}">${esc(storage.activeDocument.name)}</strong><small>${esc(categoryLabel(storage.activeDocument.category))}</small></span>${icon('ChevronDown', 14)}`;
  $('#crumb-document').textContent = storage.activeDocument.name;
  $('#page-title').title = storage.activeDocument.name;
  $('.canvas-watermark').innerHTML = `${esc(storage.activeDocument.name)}<span>${esc(categoryLabel(storage.activeDocument.category))}</span>`;
  $('.panel-title h2').textContent = '画布';
  $('.panel-title .tag').textContent = categoryLabel(storage.activeDocument.category);
  document.title = `${storage.activeDocument.name} · Topology`;
  document.body.dataset.documentId = storage.activeDocument.id;
  updatePublicationLabel(); updateNavigationTrail();
}

export function documentsForLibrary() {
  return storage.library.documents.map((saved) => {
    const recovery = storage.workspace?.document(saved.id);
    const document = saved.id === storage.activeDocument.id ? captureDocument() : recovery?.draft && !recovery.stale ? recovery.draft.document : saved;
    return { ...document, updatedAt: saved.id === storage.activeDocument.id ? storage.activeDocument.updatedAt : document.updatedAt, hasDraft: !!recovery?.draft || documentSignature(document) !== documentSignature(saved) };
  });
}

export async function showLibrary() {
  finishGroupDrag(); flushHistory(); await saveDraftNow();
  const categoryOptions = [...new Set(documentsForLibrary().map((doc) => doc.category))].sort((a, b) => categoryLabel(a).localeCompare(categoryLabel(b), 'zh-CN'));
  if (!categoryOptions.includes(ui.libraryCategory)) ui.libraryCategory = '';
  showModal('打开拓扑', `<div class="library-dialog-heading"><p>${serverMode ? '从服务器打开' : '从此浏览器打开'}</p><button class="button" data-action="import">从本机打开文件</button>${serverMode ? '<button class="button" data-action="browse-local">浏览此浏览器的拓扑</button>' : hasServerStorage() ? '<button class="button" data-action="browse-server">从服务器打开</button>' : ''}${serverMode ? '<button class="text-button" data-action="server-storage">整库备份文件</button>' : ''}<button class="button primary" data-action="new-document">${icon('Plus', 15)}新建拓扑</button></div><div class="library-filters"><label class="library-search">${icon('Search', 16)}<input id="library-search" type="search" aria-label="搜索拓扑" placeholder="搜索名称、说明或分类" value="${esc(ui.libraryQuery)}" /></label><label class="field">分类<select id="library-category"><option value="">全部分类</option>${categoryOptions.map((category) => `<option value="${esc(category)}" ${category === ui.libraryCategory ? 'selected' : ''}>${esc(categoryLabel(category))}</option>`).join('')}</select></label><label class="field">排序<select id="library-sort"><option value="modified" ${ui.librarySort === 'modified' ? 'selected' : ''}>最近修改</option><option value="name" ${ui.librarySort === 'name' ? 'selected' : ''}>名称</option></select></label></div><div class="library-result-summary"><span id="library-result-count" role="status" aria-live="polite"></span><button class="text-button" data-action="clear-library-filters">清除筛选</button></div><div class="document-grid" id="library-results"></div>`);
  $('#modal').classList.add('library-modal');
  $('#library-search').addEventListener('input', (event) => { ui.libraryQuery = (event.target as HTMLInputElement).value; renderLibraryResults(); });
  $('#library-category').addEventListener('change', (event) => { ui.libraryCategory = (event.target as HTMLSelectElement).value; renderLibraryResults(); });
  $('#library-sort').addEventListener('change', (event) => { ui.librarySort = (event.target as HTMLSelectElement).value as LibrarySort; renderLibraryResults(); });
  renderLibraryResults();
}

export function renderLibraryResults() {
  const documents = documentsForLibrary(), results = findDocuments(documents, ui.libraryQuery, ui.libraryCategory, ui.librarySort);
  $('#library-result-count').textContent = `显示 ${results.length} / ${documents.length} 张拓扑`;
  $('#library-results').innerHTML = results.map((d) => `<article class="document-card ${d.id === storage.activeDocument.id ? 'current' : ''}" data-library-document="${esc(d.id)}"><button class="document-preview" data-preview-document="${esc(d.id)}" aria-label="打开${esc(d.name)}">${documentThumbnail(d)}</button><div class="document-card-top"><span>${esc(categoryLabel(d.category))}</span>${d.id === storage.activeDocument.id ? '<b>当前</b>' : ''}${d.hasDraft ? '<b>含草稿</b>' : ''}</div><h3 title="${esc(d.name)}">${esc(d.name)}</h3><p>${esc(d.description || '暂无说明')}</p><div class="document-card-meta">${d.topology.nodes.length} 个节点 · ${d.topology.edges.length} 条连接<time datetime="${esc(d.updatedAt)}" title="${esc(new Date(d.updatedAt).toLocaleString('zh-CN'))}">${new Date(d.updatedAt).toLocaleDateString('zh-CN')}</time></div><div class="document-card-actions">${['open', 'viewer', 'rename', 'copy', 'delete'].map((action, i) => `<button type="button" data-document-action="${action}" data-document-id="${esc(d.id)}" ${action === 'delete' && storage.library.documents.length === 1 ? 'disabled title="至少保留一张图"' : ''}>${['打开', '独立预览', '信息', '复制', '删除'][i]}</button>`).join('')}</div></article>`).join('') || `<div class="library-empty">${icon('Search', 25)}<strong>未找到匹配的拓扑</strong><p>试试其他关键词或分类，也可以清除筛选。</p></div>`;
}

export function showDocumentInfo(id: string) {
  const doc = documentsForLibrary().find((d) => d.id === id)!;
  showModal('拓扑信息', `<input type="hidden" id="metadata-document-id" value="${esc(id)}"/><label class="field">名称<input id="metadata-name" maxlength="100" value="${esc(doc.name)}" /></label><label class="field">分类<input id="metadata-category" maxlength="60" value="${esc(doc.category)}" list="document-categories" /></label><datalist id="document-categories">${Object.keys(categories).map((key) => `<option value="${key}">${categoryLabel(key)}</option>`).join('')}</datalist><label class="field">说明<textarea id="metadata-description" maxlength="1000" rows="4">${esc(doc.description)}</textarea></label><p class="modal-description">文件格式：Topology v3<br>文档 ID：${esc(doc.id)}</p>`, { action: 'apply-document-info' });
}

export async function showDraftHistory() {
  flushHistory(); await saveDraftNow();
  if (!storage.workspace) { toast('本地存储无法读取，当前图仍可导出备份', true); return; }
  const recovery = storage.workspace.document(storage.activeDocument.id), current = documentSignature(captureDocument());
  const reason: Record<LocalVersion['reason'], string> = { manual: '手动保存', auto: '自动检查点', 'before-restore': '恢复前备份', previous: '原保存版本' };
  const row = (id: string, title: string, date: string, document: TopologyDocument) => `<article class="history-entry"><div><strong>${esc(title)}</strong><small>${esc(new Date(date).toLocaleString('zh-CN'))} · ${document.topology.nodes.length} 个节点 · ${document.topology.edges.length} 条连接</small></div><button class="button" data-restore-version="${esc(id)}" ${current === documentSignature(document) ? 'disabled' : ''}>恢复到草稿</button></article>`;
  showModal('草稿与历史', `<p class="modal-description">自动草稿与手动保存分别保留。恢复前会备份当前内容，恢复操作可撤销。每图最多 10 个历史版本，全库最多 40 个，并按容量清理较早历史。</p><div class="history-summary">${recovery.draft ? row('draft', recovery.stale ? '较早基准的自动草稿 · 需手动恢复' : '最近自动保存的草稿', recovery.draft.savedAt, recovery.draft.document) : '<p class="muted">当前没有自动草稿。</p>'}${row('saved', '手动保存版本', recovery.saved.updatedAt, recovery.saved)}</div><h3 class="history-heading">历史版本</h3><div class="history-list">${storage.workspace.history(storage.activeDocument.id).map((entry) => row(entry.id, reason[entry.reason], entry.savedAt, entry.document)).join('') || '<p class="muted">手动保存或持续编辑后会生成历史版本。</p>'}</div>`);
  $('#modal').classList.add('library-modal');
}

export async function restoreLocalVersion(id: string) {
  if (!storage.workspace) return;
  flushHistory();
  try {
    adoptWorkspace(await storage.workspace.restoreDraft(storage.activeDocument.id, id, captureDocument()));
    const recovery = storage.workspace.document(storage.activeDocument.id);
    const target = recovery.draft?.document || recovery.saved;
    storage.draftSignature = documentSignature(target);
    applyEditorDocument(target, true); flushHistory();
    $<HTMLDialogElement>('#modal').close();
    toast('已恢复到草稿，恢复前内容已备份；可撤销或手动保存');
  } catch (error) { storageFailure(error); toast(storage.error, true); }
}

export async function openIndependentViewer(id: string) {
  const opened = window.open('about:blank', '_blank');
  if (opened) opened.opener = null;
  if (!(await saveDraftNow())) { opened?.close(); return; }
  const url = viewerUrl(); url.searchParams.set('document', id);
  url.searchParams.set('draft', '1');
  if (opened) opened.location.href = url.href;
  else toast('浏览器阻止了新窗口，请允许本站打开展示页', true);
}

export async function handleDocumentAction(action: string, id: string) {
  if (!storage.library.documents.some((d) => d.id === id)) return;
  if (action === 'rename') { showDocumentInfo(id); return; }
  if (action === 'viewer') { await openIndependentViewer(id); return; }
  if (action === 'delete') {
    const doc = storage.library.documents.find((d) => d.id === id)!;
    showModal('删除拓扑', `<p class="modal-description">删除“${esc(doc.name)}”及其草稿、历史和发布版本。需要保留时请先打开并导出通用文件。</p>`, { action: 'confirm-delete', documentId: id, danger: true }); return;
  }
  if (!(await saveDraftNow())) return;
  if (action === 'open') {
    if (await commitLibrary({ ...storage.library, activeId: id })) { openDocument(id); $<HTMLDialogElement>('#modal').close(); }
  } else if (action === 'copy') {
    const source = documentsForLibrary().find((d) => d.id === id)!;
    const { hasDraft: _hasDraft, ...document } = source;
    const copy = duplicateDocument(document);
    if (await commitLibrary({ ...storage.library, activeId: copy.id, documents: [...storage.library.documents, copy] })) { openDocument(copy.id); await showLibrary(); }
  } else if (action === 'confirm-delete') {
    const deletingActive = id === storage.activeDocument.id;
    try { if (await commitLibrary(removeDocument(storage.library, id))) { editorHistory.forget(id); if (deletingActive) openDocument(storage.library.activeId); await showLibrary(); updateDocumentChrome(); } }
    catch (error) { toast(error instanceof Error ? error.message : '无法删除', true); }
  }
}
