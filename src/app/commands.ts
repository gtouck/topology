// 编辑命令：增删、复制粘贴、移动、锁定、对齐分布、层次。
import { type DiagramElement, elementLabels, groupOf, movableSelection, reorder } from '../diagram';
import { addDiagramElement } from '../diagram-commands';
import { diagramOf, isDeviceNode, syncDrawingLayers } from '../diagram-rendering';
import { type TopologyDocument, parseDocument } from '../document';
import { copySelection, deleteSelection, moveSelection, pasteSelection, setPositionLocks } from '../editor-commands';
import { type Alignment, type LayoutAxis, type LayoutResult, MAX_LAYOUT_GAP, alignNodes, alignmentLabels, distributeNodes } from '../layout-commands';
import { type DeviceData, type DeviceKind, NODE_HEIGHT, NODE_WIDTH, devices, newDevice } from '../topology';
import { documentSignature } from '../workspace';
import { addDevice, captureDocument, cellLocked, deviceNodes, refreshSelection, selectCell, selectedCells, selectedIds, snapshot } from './canvas';
import { applyEditorDocument } from './documents';
import { $, showModal, toast } from './dom';
import { finishGroupDrag, flushHistory, updateHistoryButtons } from './history';
import { preserveInspectorDraft } from './inspector';
import { updateRuntime } from './runtime';
import { editor, view } from './state';

export function createDiagram(kind: DiagramElement['kind']) {
  if (editor.mode !== 'edit') return;
  try {
    const bounds = $('#graph').getBoundingClientRect();
    const point = view.graph.clientToLocal(bounds.x + bounds.width / 2 - 140, bounds.y + bounds.height / 2 - 80);
    const result = addDiagramElement(captureDocument(), kind, selectedIds(), { x: Math.round(point.x / 10) * 10, y: Math.round(point.y / 10) * 10 });
    executeEditorCommand(result.document, [result.id]); toast(`已添加${elementLabels[kind]}，可在属性栏修改`);
  } catch (error) { toast(error instanceof Error ? error.message : '添加图面元素失败', true); }
}

export function addFromLibrary(kind: DeviceKind, point?: { x: number; y: number }) {
  if (editor.mode !== 'edit') return;
  if (deviceNodes().length >= 300) { toast('每张拓扑最多添加 300 个节点', true); return; }
  const rect = $('#graph').getBoundingClientRect();
  const p = point || view.graph.clientToLocal(rect.x + rect.width / 2 - NODE_WIDTH * view.graph.zoom() / 2, rect.y + rect.height / 2 - NODE_HEIGHT * view.graph.zoom() / 2);
  const count = deviceNodes().length + 1;
  const node = addDevice(newDevice(kind, p.x, p.y, count));
  syncDrawingLayers(view.graph, snapshot());
  selectCell(node); updateRuntime(); flushHistory(); toast(`已添加${devices[kind].label}，可拖动调整位置`);
}

export function executeEditorCommand(document: TopologyDocument, selectIds: string[] = []) {
  if (editor.mode !== 'edit') return false;
  finishGroupDrag(); flushHistory();
  if (documentSignature(document) === documentSignature(captureDocument())) return false;
  applyEditorDocument(document);
  view.graph.resetSelection(selectIds.map((id) => view.graph.getCellById(id)).filter(Boolean));
  refreshSelection(); flushHistory();
  return true;
}

export function copyNodes() {
  const result = copySelection(captureDocument(), new Set(selectedCells().map((cell) => cell.id)));
  if (!result) { toast('请选择要复制的节点', true); return; }
  editor.clipboard = result; editor.pasteCount = 0; updateHistoryButtons();
  toast(`已复制 ${result.nodes.length} 个节点${result.elements?.length ? ` / ${result.elements.length} 个图面元素` : ''}和 ${result.edges.length} 条内部连线`);
}

export function pasteNodes(duplicate = false, at?: { x: number; y: number }) {
  if (editor.mode !== 'edit') return;
  const content = duplicate ? copySelection(captureDocument(), new Set(selectedCells().map((cell) => cell.id))) : editor.clipboard;
  if (!content) return;
  try {
    const offset = duplicate ? 40 : (editor.pasteCount + 1) * 40;
    const shift = at ? { x: Math.round(at.x / 10) * 10 - Math.min(...[...content.nodes, ...(content.elements || [])].map((node) => node.x)), y: Math.round(at.y / 10) * 10 - Math.min(...[...content.nodes, ...(content.elements || [])].map((node) => node.y)) } : { x: offset, y: offset };
    const result = pasteSelection(captureDocument(), content, shift);
    executeEditorCommand(result.document, result.nodeIds);
    if (!duplicate) editor.pasteCount++;
    if (result.nodeIds.length) view.graph.centerCell(view.graph.getCellById(result.nodeIds[0]));
    toast(`已粘贴 ${result.nodeIds.length} 个图形对象，节点副本需确认数据绑定`);
  } catch (error) { toast(error instanceof Error ? error.message : '粘贴失败', true); }
}

export function deleteSelected() {
  if (editor.mode !== 'edit') return;
  const cells = selectedCells(); if (!cells.length) return;
  const skipped = cells.filter((cell) => cell.isNode() && cellLocked(cell));
  const result = deleteSelection(captureDocument(), new Set(cells.map((cell) => cell.id)));
  const keptIds = skipped.map((cell) => cell.id);
  const changed = executeEditorCommand(result, keptIds);
  toast(`${changed ? '已删除选中对象及关联连线，可一步撤销' : '没有可删除的对象'}${skipped.length ? `；跳过 ${skipped.length} 个锁定节点` : ''}`);
}

export function moveSelected(dx: number, dy: number) {
  if (editor.mode !== 'edit') return;
  const ids = selectedCells().filter((cell) => cell.isNode()).map((node) => node.id);
  if (!ids.length) return;
  try {
    const document = captureDocument(), movement = movableSelection(document.topology, new Set(ids)); document.topology = moveSelection(document.topology, new Set(ids), { x: dx, y: dy });
    executeEditorCommand(document, ids);
    const skipped = movement.skipped.size;
    if (skipped) toast(`移动已跳过 ${skipped} 个锁定节点`);
  } catch (error) { toast(error instanceof Error ? error.message : '无法移动', true); }
}

export function setSelectedLock(locked: boolean) {
  if (editor.mode !== 'edit') return;
  const cells = selectedCells(), nodes = cells.filter((cell) => cell.isNode());
  if (!nodes.length) return;
  const changed = nodes.filter((node) => !!(diagramOf(node)?.locked || node.getData<DeviceData>().locked) !== locked).length;
  const inherited = nodes.filter((node) => isDeviceNode(node) && groupOf(snapshot(), node.id)?.locked).length;
  const restoreDraft = preserveInspectorDraft();
  executeEditorCommand(setPositionLocks(captureDocument(), selectedIds(), locked), cells.map((cell) => cell.id));
  restoreDraft();
  toast(`${changed ? `已${locked ? '锁定' : '解锁'} ${changed} 个对象的位置` : '所选对象的锁定状态未改变'}${!locked && inherited ? '；所属区域仍锁定，请解锁区域' : ''}`);
}

export function applyLayout(result: LayoutResult, label: string) {
  if (result.moved) executeEditorCommand(result.document, selectedCells().map((cell) => cell.id));
  toast(`${result.moved ? `${label}：调整 ${result.moved} 个节点` : '节点已处于目标布局'}${result.skipped ? `；跳过 ${result.skipped} 个锁定节点` : ''}`);
}

export function runAlignment(alignment: Alignment) {
  if (editor.mode !== 'edit') return;
  try { applyLayout(alignNodes(captureDocument(), selectedIds(), alignment), alignmentLabels[alignment]); }
  catch (error) { toast(error instanceof Error ? error.message : '对齐失败', true); }
}

export function runDistribution(axis: LayoutAxis, gap?: number) {
  if (editor.mode !== 'edit') return false;
  try {
    applyLayout(distributeNodes(captureDocument(), selectedIds(), axis, gap), gap === undefined ? '等距分布' : `间距 ${gap} px`);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : '分布失败';
    const inline = document.querySelector('#spacing-error'); if (inline) inline.textContent = message;
    toast(message, true); return false;
  }
}

export function showSpacingDialog() {
  if (editor.mode !== 'edit') return;
  const nodes = selectedCells().filter(isDeviceNode), movable = nodes.filter((node) => !cellLocked(node));
  if (movable.length < 2) { toast('指定间距至少需要两个未锁定节点', true); return; }
  showModal('指定节点间距', `<p class="modal-description">固定排序后的第一个节点，按实际尺寸依次排布，另一坐标轴保持原位。${nodes.length - movable.length ? `将跳过 ${nodes.length - movable.length} 个锁定节点。` : ''}</p><label class="field">方向<select id="layout-axis"><option value="horizontal">水平间距</option><option value="vertical">垂直间距</option></select></label><label class="field">节点之间的空隙（px）<input id="layout-gap" type="number" min="0" max="${MAX_LAYOUT_GAP}" step="any" value="24" /></label><p id="spacing-error" class="spacing-error" role="alert"></p>`, { action: 'apply-spacing' });
}

export function changeLayer(front: boolean) {
  if (editor.mode !== 'edit') return;
  const document = captureDocument(); document.topology = reorder(document.topology, selectedIds(), front);
  const restoreDraft = preserveInspectorDraft();
  executeEditorCommand(parseDocument(document), [...selectedIds()]); restoreDraft(); toast(front ? '已置顶，可撤销' : '已置底，可撤销');
}

export function installToolbarCommands() {
  $('#align-command').addEventListener('change', (event) => {
    const select = event.target as HTMLSelectElement, value = select.value; select.value = '';
    if (value) runAlignment(value as Alignment);
  });
  $('#distribute-command').addEventListener('change', (event) => {
    const select = event.target as HTMLSelectElement, value = select.value; select.value = '';
    if (value === 'gap') showSpacingDialog();
    else if (value) runDistribution(value as LayoutAxis);
  });
  $('#layer-command').addEventListener('change', (event) => {
    const select = event.target as HTMLSelectElement, value = select.value; select.value = '';
    if (value) changeLayer(value === 'front');
  });
}
