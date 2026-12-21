// 撤销记录合并，以及拖动、走线编辑结束时的收尾。
import { isDeviceNode } from '../diagram-rendering';
import { captureDocument, cellLocked, selectedCells, updateCounts } from './canvas';
import { $, toast } from './dom';
import { edgeEditBatches, editor, editorHistory, view } from './state';
import { scheduleDraftSave, updateSaveStatus } from './storage';

export function recordChange() {
  if (editor.loading || editor.dragSession || editor.edgeEditing || editor.resizeBefore) return;
  clearTimeout(editor.recordTimer);
  editor.recordTimer = setTimeout(flushHistory, 250);
}

export function flushHistory() {
  if (editor.dragSession || editor.edgeEditing || editor.resizeBefore) return;
  clearTimeout(editor.recordTimer);
  const current = captureDocument();
  editorHistory.record(current);
  updateSaveStatus(); updateHistoryButtons(); updateCounts();
  $('#canvas-empty').hidden = view.graph.getNodes().length > 0;
  scheduleDraftSave();
}

export function updateHistoryButtons() {
  const undo = document.querySelector<HTMLButtonElement>('[data-action="undo"]');
  if (undo) undo.disabled = !editorHistory.canUndo;
  const redo = document.querySelector<HTMLButtonElement>('[data-action="redo"]');
  if (redo) redo.disabled = !editorHistory.canRedo;
  const del = document.querySelector<HTMLButtonElement>('[data-action="delete"]');
  const cells = selectedCells(), nodeCells = cells.filter((cell) => cell.isNode()), nodes = nodeCells.length;
  const locked = nodeCells.filter(cellLocked).length, movable = nodes - locked;
  const devicesOnly = nodeCells.filter(isDeviceNode), movableDevices = devicesOnly.filter((node) => !cellLocked(node)).length;
  if (del) del.disabled = !cells.some((cell) => cell.isEdge() || !cellLocked(cell));
  for (const action of ['copy', 'duplicate']) {
    const button = document.querySelector<HTMLButtonElement>(`[data-action="${action}"]`);
    if (button) button.disabled = nodes === 0;
  }
  $<HTMLButtonElement>('[data-action="paste"]').disabled = !editor.clipboard;
  const edges = cells.length - nodes;
  $('#selection-count').textContent = cells.length ? `已选 ${devicesOnly.length} 节点${nodes > devicesOnly.length ? ` / ${nodes - devicesOnly.length} 图面` : ''}${edges ? ` / ${edges} 连线` : ''}${locked ? ` · ${locked} 已锁定` : ''}` : '未选择';
  $<HTMLSelectElement>('#align-command').disabled = devicesOnly.length < 2 || movableDevices === 0;
  $<HTMLSelectElement>('#distribute-command').disabled = movableDevices < 2;
  for (const axis of ['horizontal', 'vertical']) $<HTMLOptionElement>(`#distribute-command option[value="${axis}"]`).disabled = movableDevices < 3;
  $<HTMLSelectElement>('#layer-command').disabled = !nodes;
  $<HTMLButtonElement>('[data-action="lock-selected"]').disabled = movable === 0;
  $<HTMLButtonElement>('[data-action="unlock-selected"]').disabled = locked === 0;
}

export function finishEdgeEdit() {
  if (!editor.edgeEditing) return;
  editor.edgeEditing = false; edgeEditBatches.clear(); flushHistory();
}

export function finishGroupDrag() {
  finishEdgeEdit();
  if (!editor.dragSession) return;
  const session = editor.dragSession;
  editor.dragSession = null; flushHistory();
  const changed = [...session.before.nodes, ...(session.before.elements || [])].some((node) => {
    if (!session.ids.has(node.id)) return false;
    const cell = view.graph.getCellById(node.id);
    return cell?.isNode() && (cell.getPosition().x !== node.x || cell.getPosition().y !== node.y);
  });
  if (changed && session.skipped) toast(`移动已跳过 ${session.skipped} 个锁定节点`);
}
