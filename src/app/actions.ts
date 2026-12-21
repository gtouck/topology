// 操作表与全局点击、拖放、导入、快捷键分发。
import { handleBindingClick, readBindingForm } from '../binding-editor';
import type { ConnectionState } from '../data-freshness';
import { groupOf, setGroupMembers } from '../diagram';
import { fitRegion } from '../diagram-commands';
import { diagramOf } from '../diagram-rendering';
import { categories, parseDocument, sampleDocument } from '../document';
import { downloadBlob, exportFilename } from '../exports';
import { icon } from '../icons';
import type { LayoutAxis } from '../layout-commands';
import { parseLinkFlow, parseLinkStatus } from '../link-state';
import { PortEditor } from '../port-editor';
import { edgeLabels, updateNodeGeometry } from '../rendering';
import { applyTemplate } from '../template-commands';
import { type DeviceData, type DeviceKind, type DeviceStatus, type LinkKind, NODE_HEIGHT, NODE_WIDTH, assertConnectedPortsPreserved, devicePorts, devices } from '../topology';
import { clearFieldErrors, showFieldError } from '../ui-forms';
import { documentSignature } from '../workspace';
import { applyHighlight, captureDocument, deviceNodes, fitGraph, renderCable, selectCell, selectedCells } from './canvas';
import { addFromLibrary, changeLayer, copyNodes, createDiagram, deleteSelected, executeEditorCommand, moveSelected, pasteNodes, runDistribution, setSelectedLock } from './commands';
import { closeContextMenu, openContextMenu } from './context-menu';
import { applyEditorDocument, documentsForLibrary, handleDocumentAction, navigateBack, openChildTopology, openDocument, openIndependentViewer, renderLibraryResults, restoreLocalVersion, showDocumentInfo, showDraftHistory, showLibrary, updateDocumentChrome } from './documents';
import { $, showModal, toast } from './dom';
import { exportTopology } from './exporting';
import { finishGroupDrag, flushHistory, updateHistoryButtons } from './history';
import { applyDiagram, connectedPortIds, readCableControls, renderDevicePorts, renderInspector } from './inspector';
import { renderSidebar, setMode, updateCanvasTool } from './mode';
import { handlePublicationAction, publicationUrl, publishCurrent, showPublication } from './publishing';
import { configureFreshness, resetOutage, runtimeLinkState, setConnectionState, syncDataControls, updateRuntime } from './runtime';
import { editor, editorHistory, filters, linkDemonstration, runtime, serverMode, storage, telemetry, ui, view } from './state';
import { adoptWorkspace, browseLocal, browseServer, cacheRecovery, commitLibrary, copyToServer, handleRecoveryAction, openFileDocument, persistCurrent, restoreFromServer, retryDraftSave, runStorageAction, saveDraftNow, scheduleDraftSave, showServerStorage, storageFailure, updateSaveStatus } from './storage';
import { handleTemplateCommand, showTemplateEditor, showTemplateManager } from './templates';

export const storageActions = new Set(['open-child-topology', 'navigation-back', 'publication', 'publish-current', 'draft-history', 'library', 'create-document', 'apply-document-info', 'browse-server', 'browse-local', 'copy-to-server', 'restore-server']);

export function runAction(action: string) {
  if (!actions[action] || storage.busy) return;
  if (storageActions.has(action)) void runStorageAction(actions[action]);
  else { try { Promise.resolve(actions[action]()).catch(error => toast(error instanceof Error ? error.message : '操作失败', true)); } catch (error) { toast(error instanceof Error ? error.message : '操作失败', true); } }
}

export const actions: Record<string, () => unknown> = {
  'restore-server': restoreFromServer,
  'server-storage': showServerStorage,
  'export-server-library': () => { if (storage.workspace) downloadBlob(new Blob([JSON.stringify(storage.workspace.snapshot(), null, 2)], { type: 'application/json' }), 'topology-workspace.json'); },
  'import-server-library': () => $<HTMLInputElement>('#server-library-file').click(),
  'open-child-topology': openChildTopology,
  'navigation-back': navigateBack,
  publication: showPublication,
  'publish-current': publishCurrent,
  'preview-published': () => { if (storage.workspace?.published(storage.activeDocument.id)) window.open(publicationUrl(storage.activeDocument.id), '_blank', 'noopener'); },
  'export-published': () => {
    const publication = storage.workspace?.published(storage.activeDocument.id); if (!publication) return;
    downloadBlob(new Blob([JSON.stringify(publication.document, null, 2)], { type: 'application/json' }), exportFilename(`${publication.document.name}-r${publication.revision}`, 'topology.json'));
  },
  'add-group': () => createDiagram('group'),
  'add-note': () => createDiagram('note'),
  'add-legend': () => createDiagram('legend'),
  'apply-diagram': applyDiagram,
  'layer-front': () => changeLayer(true),
  'layer-back': () => changeLayer(false),
  'toggle-diagram-lock': () => { if (editor.selected && diagramOf(editor.selected)) setSelectedLock(!diagramOf(editor.selected)!.locked); },
  'fit-group': () => {
    if (editor.mode !== 'edit' || !editor.selected || diagramOf(editor.selected)?.kind !== 'group') return;
    try { executeEditorCommand(fitRegion(captureDocument(), editor.selected.id), [editor.selected.id]); }
    catch (error) { toast(error instanceof Error ? error.message : '无法适应成员', true); }
  },
  'toggle-sidebar': () => view.workbench.toggle('sidebar'),
  'close-sidebar': () => view.workbench.closeDrawer(),
  'toggle-inspector': () => view.workbench.toggle('inspector'),
  'clear-library-filters': () => {
    ui.libraryQuery = ui.libraryCategory = '';
    $<HTMLInputElement>('#library-search').value = ''; $<HTMLSelectElement>('#library-category').value = '';
    renderLibraryResults(); $('#library-search').focus();
  },
  'lock-selected': () => setSelectedLock(true),
  'unlock-selected': () => setSelectedLock(false),
  'toggle-node-lock': () => { if (editor.selected?.isNode()) setSelectedLock(!editor.selected.getData<DeviceData>().locked); },
  'apply-spacing': () => {
    const raw = $<HTMLInputElement>('#layout-gap').value.trim();
    if (!raw) { $('#spacing-error').textContent = '请输入节点间距'; return; }
    if (runDistribution($<HTMLSelectElement>('#layout-axis').value as LayoutAxis, Number(raw))) $<HTMLDialogElement>('#modal').close();
  },
  'tool-select': () => { editor.canvasTool = 'select'; updateCanvasTool(); },
  'tool-pan': () => { editor.canvasTool = 'pan'; updateCanvasTool(); },
  'select-all': () => { if (editor.mode === 'edit') view.graph.resetSelection(view.graph.getNodes()); },
  copy: () => { if (editor.mode === 'edit') copyNodes(); },
  paste: () => pasteNodes(),
  duplicate: () => pasteNodes(true),
  'draft-history': showDraftHistory,
  'retry-draft': async () => { if (await retryDraftSave()) toast(serverMode ? '已完成重试，与服务器同步' : '草稿已重新保存'); },
  'export-current-backup': () => { void exportTopology('json'); },
  'export-reload-backup': () => { void exportTopology('json'); },
  'storage-reload': () => showModal('重新读取拓扑库', `<p class="modal-description">${serverMode ? '重新读取会加载服务器最新内容。未确认的修改会保留为本机恢复副本，仍建议先导出备份。' : '重新读取会替换当前画布，未成功保存的内容无法自动保留。请先导出当前图作为备份。'}</p><div class="storage-reload-actions"><button class="button" data-action="export-reload-backup">导出当前图</button></div>`, { action: 'confirm-storage-reload' }),
  'confirm-storage-reload': () => { cacheRecovery(); storage.reloadRequested = true; location.reload(); },
  'export-options': () => showModal('导出拓扑', `<p class="modal-description">导出整张拓扑，包含尚未保存的修改。图片和网页保留导出时的参数、状态快照。</p><div class="export-formats">${[
    ['json', 'JSON', '通用拓扑文件', '包含节点模板和数据绑定，可导入后继续编辑。'],
    ['png', 'PNG', '高清图片', '默认 2 倍分辨率，适合报告、文档和分享。'],
    ['svg', 'SVG', '矢量图片', '可缩放的矢量图，适合大图展示和排版。'],
    ['html', 'HTML', '独立网页', '单文件离线打开，支持缩放、平移和宿主数据更新。'],
  ].map(([format, tag, title, description]) => `<button class="export-format" data-action="${format === 'json' ? 'export' : `export-${format}`}" data-requires-nodes="${format === 'png' || format === 'svg'}" ${(format === 'png' || format === 'svg') && !view.graph.getNodes().length ? 'disabled' : ''}><span>${tag}</span><strong>${title}</strong><small>${description}</small>${icon('Download', 17)}</button>`).join('')}</div><p class="export-note">HTML 中的数据默认停留在导出时刻，接入宿主数据后可实时更新。</p><p id="export-status" role="status" aria-live="polite"></p>`),
  'export-png': () => { void exportTopology('png'); },
  'export-svg': () => { void exportTopology('svg'); },
  'export-html': () => { void exportTopology('html'); },
  library: showLibrary,
  viewer: () => openIndependentViewer(storage.activeDocument.id),
  'document-info': () => showDocumentInfo(storage.activeDocument.id),
  'new-document': () => showModal('新建拓扑', `<label class="field">拓扑名称<input id="new-document-name" maxlength="100" placeholder="例如：运控中心机房" /></label><label class="field">起始内容<select id="new-document-kind">${Object.entries(categories).map(([key, label]) => `<option value="${key}">${label}${key === 'general' ? ' · 空白画布' : ' · 示例'}</option>`).join('')}</select></label><p class="modal-description">每张图独立保存。通用节点模板可用于节点连接、业务逻辑和子系统关系。</p>`, { action: 'create-document' }),
  'create-document': async () => {
    clearFieldErrors($('#modal-content'));
    const name = $<HTMLInputElement>('#new-document-name').value.trim();
    if (!name) { showFieldError('new-document-name', '请填写拓扑名称'); return; }
    const category = $<HTMLSelectElement>('#new-document-kind').value;
    if (!(await saveDraftNow())) return;
    const doc = sampleDocument(category, name);
    if (await commitLibrary({ ...storage.library, activeId: doc.id, documents: [...storage.library.documents, doc] })) { openDocument(doc.id); $<HTMLDialogElement>('#modal').close(); setMode('edit'); }
  },
  'apply-document-info': async () => {
    clearFieldErrors($('#modal-content'));
    const id = $<HTMLInputElement>('#metadata-document-id').value;
    const name = $<HTMLInputElement>('#metadata-name').value.trim();
    const category = $<HTMLInputElement>('#metadata-category').value.trim();
    const description = $<HTMLTextAreaElement>('#metadata-description').value;
    if (!name) { showFieldError('metadata-name', '请填写拓扑名称'); return; }
    if (!category) { showFieldError('metadata-category', '请填写分类'); return; }
    if (!(await saveDraftNow())) return;
    if (!storage.workspace) return;
    try {
      if (id === storage.activeDocument.id) flushHistory();
      const source = documentsForLibrary().find((d) => d.id === id)!;
      const { hasDraft: _hasDraft, ...document } = source;
      const updated = { ...document, name, category, description, updatedAt: new Date().toISOString() };
      adoptWorkspace(await storage.workspace.saveDraft(updated));
      if (id === storage.activeDocument.id) {
        storage.activeDocument = updated; storage.draftSignature = documentSignature(updated); flushHistory();
        updateDocumentChrome(); renderSidebar(); updateSaveStatus();
      }
      await showLibrary();
    } catch (error) { storageFailure(error); toast(storage.error, true); }
  },
  'data-settings': () => showModal('数据接入设置', `<p class="modal-description">宿主数据按节点、链路分别计时。过期时隐藏参数并停止流转；重连后需收到新数据才恢复。设置仅作用于当前页面，不写入拓扑文件。</p><label class="field">无新数据超时（秒，0 表示关闭）<input id="freshness-seconds" type="number" min="0" max="86400" step="0.1" value="${telemetry.freshness.staleAfterMs / 1000}" /></label><label class="field">数据连接状态<select id="freshness-connection"><option value="connected" ${telemetry.freshness.connection === 'connected' ? 'selected' : ''}>已连接</option><option value="disconnected" ${telemetry.freshness.connection === 'disconnected' ? 'selected' : ''}>已中断</option></select></label>`, { action: 'apply-data-settings' }),
  'apply-data-settings': () => {
    clearFieldErrors($('#modal-content'));
    try {
      if (!$<HTMLInputElement>('#freshness-seconds').value.trim()) throw new Error('请填写超时秒数，0 表示关闭');
      configureFreshness({ staleAfterMs: Number($<HTMLInputElement>('#freshness-seconds').value) * 1000 });
      const state = $<HTMLSelectElement>('#freshness-connection').value as ConnectionState;
      if (state !== telemetry.freshness.connection) setConnectionState(state);
      $<HTMLDialogElement>('#modal').close(); toast('数据接入设置已应用');
    } catch (error) { showFieldError('freshness-seconds', error instanceof Error ? error.message : '设置不合法'); }
  },
  'new-template': () => showTemplateEditor(),
  'manage-templates': showTemplateManager,
  'import-template': () => $<HTMLInputElement>('#template-import-file').click(),
  'create-template': () => {
    if (editor.mode !== 'edit' || !ui.templateEditor) return;
    clearFieldErrors($('#modal-content'));
    const template = ui.templateEditor.read(); if (!template) return;
    try {
      const next = applyTemplate(captureDocument(), template);
      executeEditorCommand(next, selectedCells().map(c => c.id));
      $<HTMLDialogElement>('#modal').close();
      toast('模板已应用，引用节点同步更新，可撤销');
    } catch (error) { showFieldError('template-metrics', error instanceof Error ? error.message : '模板配置不合法'); }
  },
  monitor: () => setMode('monitor'), edit: () => setMode('edit'), deselect: () => selectCell(null),
  fit: fitGraph, 'zoom-in': () => view.graph.zoom(.1), 'zoom-out': () => view.graph.zoom(-.1),
  save: async () => {
    const saved = await persistCurrent();
    if (!serverMode) await exportTopology('json');
    else if (saved) toast('当前拓扑已保存到服务器');
  },
  'save-file': () => exportTopology('json'),
  'browse-server': browseServer,
  'browse-local': browseLocal,
  'copy-to-server': copyToServer,
  export: () => { void exportTopology('json'); },
  import: () => $<HTMLInputElement>('#import-file').click(),
  undo: () => { if (editor.mode !== 'edit') return; finishGroupDrag(); flushHistory(); const previous = editorHistory.undo(); if (!previous) return; applyEditorDocument(previous); scheduleDraftSave(); updateHistoryButtons(); toast('已撤销上一步'); },
  redo: () => { if (editor.mode !== 'edit') return; finishGroupDrag(); flushHistory(); const next = editorHistory.redo(); if (!next) return; applyEditorDocument(next); scheduleDraftSave(); updateHistoryButtons(); toast('已重做'); },
  delete: deleteSelected,
  pause: () => { if (telemetry.mode !== 'simulation') return; runtime.paused = !runtime.paused; syncDataControls(); updateRuntime(); },
  outage: () => {
    if (telemetry.mode !== 'simulation') return;
    const node = runtime.outage && runtime.outageNodeId ? view.graph.getCellById(runtime.outageNodeId) : view.graph.getCellById('srv-01') || deviceNodes().find((n) => n.getData<DeviceData>().kind === 'server') || deviceNodes()[0];
    if (!node?.isNode()) { resetOutage(); toast('当前图中没有可演示的节点', true); return; }
    runtime.outage = !runtime.outage; runtime.outageNodeId = runtime.outage ? node.id : null;
    const el = document.querySelector<HTMLElement>('[data-action="outage"]')!;
    el.classList.toggle('outage-active', runtime.outage); el.innerHTML = `${icon('Unplug', 16)}<span>${runtime.outage ? '恢复在线' : '离线演示'}</span>`;
    updateRuntime(); if (editor.mode === 'monitor' && editor.selected?.id === node.id) renderInspector();
    toast(runtime.outage ? `已模拟“${node.getData<DeviceData>().title}”离线，关联链路已变灰` : '节点已恢复在线');
  },
  'apply-device': () => {
    if (editor.mode !== 'edit' || !editor.selected?.isNode()) return;
    clearFieldErrors($('#inspector'));
    const title = $<HTMLInputElement>('#device-title').value.trim();
    const deviceId = $<HTMLInputElement>('#device-id').value.trim();
    const visibleMetrics = [...document.querySelectorAll<HTMLInputElement>('input[name="visible-metric"]:checked')].map((el) => el.value);
    if (!title) { showFieldError('device-title', '请填写节点名称'); return; }
    if (!deviceId) { showFieldError('device-id', '请填写业务对象 ID'); return; }
    if (visibleMetrics.length > 2) { showFieldError('visible-metrics', '卡片最多展示 2 项参数'); return; }
    const binding = readBindingForm($('#inspector'), devices[editor.selected.getData<DeviceData>().kind]);
    if (!binding) return;
    try {
      let document = captureDocument();
      const record = document.topology.nodes.find((node) => node.id === editor.selected!.id)!;
      record.data = { ...record.data, title, deviceId, address: $<HTMLInputElement>('#device-address').value.trim(), status: $<HTMLSelectElement>('#device-status').value as DeviceStatus, visibleMetrics, binding };
      const childTopologyId = $<HTMLSelectElement>('#child-topology-id').value;
      if (childTopologyId) record.data.childTopologyId = childTopologyId; else delete record.data.childTopologyId;
      const owner = groupOf(document.topology, editor.selected.id), target = $<HTMLSelectElement>('#node-group').value;
      if (owner?.id !== target) {
        if (owner) document.topology = setGroupMembers(document.topology, owner.id, owner.members.filter((id) => id !== editor.selected!.id));
        if (target) { const group = document.topology.elements?.find((e) => e.id === target); if (group?.kind === 'group') document.topology = setGroupMembers(document.topology, target, [...group.members, editor.selected.id]); }
      }
      executeEditorCommand(parseDocument(document), [editor.selected.id]);
      toast('节点属性已应用，草稿将自动保存');
    } catch (error) { showFieldError('node-group', error instanceof Error ? error.message : '分组配置不合法'); }

  },
  'configure-ports': () => {
    if (editor.mode !== 'edit' || !editor.selected?.isNode()) return;
    const node = editor.selected;
    showModal(`配置端口 · ${node.getData<DeviceData>().title}`, '', { action: 'apply-ports' });
    $('#modal').classList.add('port-config-modal');
    ui.portEditorNode = node;
    ui.portEditor = new PortEditor($('#modal-content'), node.getData<DeviceData>(), connectedPortIds(node));
  },
  'apply-ports': () => {
    if (editor.mode !== 'edit' || !ui.portEditor || !ui.portEditorNode) return;
    try {
      const node = ui.portEditorNode;
      if (!view.graph.getCellById(node.id)) throw new Error('节点已不存在');
      const configuration = ui.portEditor.read();
      if (!ui.portEditor.hasChanges()) {
        $<HTMLDialogElement>('#modal').close();
        toast('端口配置未修改');
        return;
      }
      const old = node.getData<DeviceData>();
      assertConnectedPortsPreserved(devicePorts(old), configuration.ports, connectedPortIds(node));
      flushHistory();
      const data = { ...old, ...configuration };
      node.setData(data, { overwrite: true });
      updateNodeGeometry(node);
      flushHistory();
      $<HTMLDialogElement>('#modal').close();
      updateRuntime(); applyHighlight();
      // Port changes are a separate form: keep pending node properties intact.
      $('#inspector [data-property-section="ports"]').outerHTML = renderDevicePorts(node);
      toast('端口配置已应用，可调整周围走线后保存布局');
    } catch (error) { ui.portEditor?.showError(error instanceof Error ? error.message : '端口配置不合法'); }
  },
  'apply-edge': () => {
    if (editor.mode !== 'edit' || !editor.selected?.isEdge()) return;
    const appearance = readCableControls();
    const status = parseLinkStatus($<HTMLSelectElement>('#edge-status').value);
    const flow = parseLinkFlow({ enabled: $<HTMLInputElement>('#edge-flow-enabled').checked, direction: $<HTMLSelectElement>('#edge-flow-direction').value, speed: $<HTMLSelectElement>('#edge-flow-speed').value });
    flushHistory();
    const label = $<HTMLInputElement>('#edge-label-input').value.trim();
    editor.selected.setData({ ...editor.selected.getData(), label, appearance, status, flow });
    editor.selected.setLabels(edgeLabels(label));
    renderCable(editor.selected); flushHistory(); renderInspector();
    toast('链路样式、初始状态和流转设置已更新');
  },
  'toggle-link-demo': () => {
    if (editor.mode !== 'monitor' || telemetry.mode !== 'simulation' || !editor.selected?.isEdge()) return;
    linkDemonstration.set(editor.selected.id, { status: runtimeLinkState(editor.selected).status === 'down' ? 'up' : 'down' });
    updateRuntime(); renderInspector();
  },
  fullscreen: () => {
    const panel = $('.topology-panel');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => toast('无法退出全屏', true));
    else panel.requestFullscreen().catch(() => toast('浏览器未允许全屏，可使用浏览器全屏功能', true));
  },
  help: () => {
    showModal('使用指南', `<p class="modal-description">这是用于制作和复用拓扑的工作台。编辑节点与连接，在查看模式下验证参数及状态。</p><ol class="help-list"><li><strong>编辑布局</strong><p>切换“拓扑编辑”。点击或拖入左侧节点；拖动节点时会按 10 px 网格吸附。</p></li><li><strong>连接节点</strong><p>从节点边缘的彩色端口拖向另一个同色端口。紫色 RF、金色 IF、绿色以太网。网络允许形成环路，禁止节点连到自身。</p></li><li><strong>多选与复制</strong><p>使用框选工具或按住 Ctrl、⌘、Shift 点选节点。Ctrl / ⌘ C / V 复制粘贴，Ctrl / ⌘ D 创建副本。内部连线随节点复制；副本生成新的业务对象 ID，需重新确认绑定。拖动已选节点整体移动，方向键微移，Shift 加速。</p></li><li><strong>调整走线</strong><p>点击连线，拖动圆点或线段中间的绿色手柄。点击线条增加拐点，双击拐点删除。走线采用手动控制，拖动节点后可按需调整邻接线段。</p></li><li><strong>对齐与锁定</strong><p>工具栏和右键菜单支持六种对齐、等距分布和指定间距；锁定节点会跳过移动及批量删除，所有批量操作可一步撤销。</p></li><li><strong>工作区与属性</strong><p>顶部左侧按钮折叠节点库，画布右上角按钮折叠属性栏。拖动侧栏分隔线调整宽度，方向键微调，双击恢复默认。属性按分区展开，输入错误会就地提示。</p></li><li><strong>保存与恢复</strong><p>“打开拓扑”可选择本机文件或当前位置的图。保存到本机文件会下载可编辑的 JSON。服务器上的图自动保存到服务器，本机文件的草稿保存在此浏览器。“草稿与历史”可恢复旧版本。</p></li><li><strong>查看模式</strong><p>每两秒更新模拟参数，布局保持不变。点击节点查看详情；点击“离线演示”验证状态变化。</p></li></ol><div class="shortcut-list"><span>Ctrl / ⌘ S <b>保存</b></span><span>Ctrl / ⌘ Z <b>撤销</b></span><span>Delete <b>删除选中</b></span><span>Esc <b>取消选择</b></span><span>E / M <b>编辑 / 查看</b></span></div><button class="button" data-action="reset">${icon('RotateCcw', 15)}恢复示例拓扑</button>`);
    $('#modal').classList.add('help-modal');
  },

  'close-modal': () => $<HTMLDialogElement>('#modal').close(),
  reset: () => showModal('恢复示例拓扑', '<p class="modal-description">将当前图的节点、连接和模板替换为当前分类的示例。确认后可通过撤销恢复原布局。</p>', { action: 'confirm-reset' }),
  'confirm-reset': () => { flushHistory(); resetOutage(); const sample = sampleDocument(storage.activeDocument.category); applyEditorDocument({ ...storage.activeDocument, templates: sample.templates, topology: sample.topology }, true); flushHistory(); $<HTMLDialogElement>('#modal').close(); setMode(editor.mode); toast('已恢复当前分类的示例，可撤销'); },
};

export function installActions() {
  document.addEventListener('click', async (event) => {
    const target = event.target as HTMLElement;
    handleBindingClick(target);
    if (target.closest('[data-publication-action]')) { await runStorageAction(() => handlePublicationAction(target)); return; }
    const recoveryButton = target.closest<HTMLElement>('[data-recovery-action]');
    if (recoveryButton) { await runStorageAction(() => handleRecoveryAction(recoveryButton)); return; }
    if (handleTemplateCommand(target)) return;
    const preview = target.closest<HTMLElement>('[data-preview-document]');
    if (preview) { await runStorageAction(() => handleDocumentAction('open', preview.dataset.previewDocument!)); return; }
    const restore = target.closest<HTMLElement>('[data-restore-version]');
    if (restore && !(restore as HTMLButtonElement).disabled) { await runStorageAction(() => restoreLocalVersion(restore.dataset.restoreVersion!)); return; }
    const docAction = target.closest<HTMLElement>('[data-document-action]');
    if (docAction && !(docAction as HTMLButtonElement).disabled) { await runStorageAction(() => handleDocumentAction(docAction.dataset.documentAction!, docAction.dataset.documentId!)); return; }
    const action = target.closest<HTMLElement>('[data-action]')?.dataset.action;
    if (action && actions[action]) { if (target.closest('#sidebar')) view.workbench.closeDrawer(); runAction(action); return; }
    const device = target.closest<HTMLElement>('[data-device]')?.dataset.device as DeviceKind;
    if (device && Object.hasOwn(devices, device)) { addFromLibrary(device); view.workbench.closeDrawer(); return; }
    const filterButton = target.closest<HTMLButtonElement>('[data-filter]');
    if (filterButton) {
      const kind = filterButton.dataset.filter as LinkKind;
      if (filters.has(kind)) filters.delete(kind); else filters.add(kind);
      filterButton.classList.toggle('active', filters.has(kind)); filterButton.setAttribute('aria-pressed', String(filters.has(kind)));
      view.graph.getEdges().forEach((edge) => edge.setVisible(filters.has(edge.getData()?.kind || 'ethernet'), { runtime: true }));
      if (editor.selected?.isEdge() && !editor.selected.isVisible()) selectCell(null);
      return;
    }
    const cellId = target.closest<HTMLElement>('[data-select-cell]')?.dataset.selectCell;
    if (cellId) selectCell(view.graph.getCellById(cellId));

  });
  document.addEventListener('dragstart', (event) => {
    const kind = (event.target as HTMLElement).closest<HTMLElement>('[data-device]')?.dataset.device;
    if (kind && event.dataTransfer) { event.dataTransfer.setData('application/station-device', kind); event.dataTransfer.effectAllowed = 'copy'; }
  });
  $('#canvas-wrap').addEventListener('dragover', (event) => { if (editor.mode === 'edit' && event.dataTransfer?.types.includes('application/station-device')) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } });
  $('#canvas-wrap').addEventListener('drop', (event) => {
    event.preventDefault(); const kind = event.dataTransfer?.getData('application/station-device') as DeviceKind;
    if (kind && Object.hasOwn(devices, kind)) addFromLibrary(kind, view.graph.clientToLocal(event.clientX - NODE_WIDTH * view.graph.zoom() / 2, event.clientY - NODE_HEIGHT * view.graph.zoom() / 2));
  });
  $<HTMLInputElement>('#import-file').addEventListener('change', async (event) => {
    const input = event.target as HTMLInputElement; const file = input.files?.[0]; if (!file) return;
    await runStorageAction(async () => {
    try {
      if (file.size > 3 * 1024 * 1024) throw new Error('文件不能超过 3 MB');
      const parsed = parseDocument(JSON.parse(await file.text()));
      await openFileDocument(parsed);
    } catch (error) { toast(error instanceof Error ? error.message : '导入失败，文件格式不合法', true); }
    finally { input.value = ''; }
    });
  });
  document.addEventListener('keydown', (event) => {
    if (storage.busy || !storage.activeDocument) return;
    const target = event.target as HTMLElement;
    if (target.closest('#canvas-context-menu')) return;
    if (target.id === 'layout-gap' && event.key === 'Enter') { event.preventDefault(); actions['apply-spacing'](); return; }
    if (!$('#canvas-context-menu').hidden && event.key === 'Escape') { event.preventDefault(); closeContextMenu(true); return; }
    if (target.closest('input, textarea, select, [contenteditable="true"]') || document.querySelector('dialog[open]')) return;
    if (event.key === '/') { event.preventDefault(); view.navigation?.focusSearch(); return; }
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault();
      const bounds = $('#graph').getBoundingClientRect();
      openContextMenu(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, selectedCells()[0] || null); return;
    }
    const key = event.key.toLowerCase();
    if (editor.mode === 'edit' && (event.ctrlKey || event.metaKey) && ['a', 'c', 'v', 'd'].includes(key)) {
      event.preventDefault();
      actions[({ a: 'select-all', c: 'copy', v: 'paste', d: 'duplicate' } as Record<string, string>)[key]](); return;
    }
    if (editor.mode === 'edit' && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) && selectedCells().some((cell) => cell.isNode())) {
      event.preventDefault(); const step = event.shiftKey ? 50 : 10;
      moveSelected(event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0, event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0); return;
    }
    if ((event.ctrlKey || event.metaKey) && key === 's') { event.preventDefault(); runAction('save'); }
    else if ((event.ctrlKey || event.metaKey) && key === 'z') { event.preventDefault(); if (event.shiftKey) actions.redo(); else actions.undo(); }
    else if ((event.ctrlKey || event.metaKey) && key === 'y') { event.preventDefault(); actions.redo(); }
    else if (event.key === 'Delete' || event.key === 'Backspace') { if (editor.mode === 'edit' && selectedCells().length) { event.preventDefault(); actions.delete(); } }
    else if (event.key === 'Escape') { finishGroupDrag(); selectCell(null); }
    else if (!event.ctrlKey && !event.metaKey && !event.altKey && key === 'e') setMode('edit');
    else if (!event.ctrlKey && !event.metaKey && !event.altKey && key === 'm') setMode('monitor');
  });
}
