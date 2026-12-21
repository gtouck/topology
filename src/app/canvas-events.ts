// Graph 事件：拖动合并、尺寸调整、走线批次、连线创建。
import type { Node } from '@antv/x6';
import { cableAppearance } from '../cables';
import { movableSelection } from '../diagram';
import { diagramOf } from '../diagram-rendering';
import { parseDocument } from '../document';
import { moveSelection } from '../editor-commands';
import { edgeLabels } from '../rendering';
import { type DeviceData, devicePorts, linkTypes } from '../topology';
import { captureDocument, cellMovable, fitGraph, refreshSelection, selectCell, selectedCells, snapshot, updateZoom } from './canvas';
import { closeContextMenu, openContextMenu } from './context-menu';
import { applyEditorDocument } from './documents';
import { toast } from './dom';
import { finishEdgeEdit, finishGroupDrag, flushHistory, recordChange } from './history';
import { renderInspector } from './inspector';
import { updateRuntime } from './runtime';
import { edgeEditBatches, editor, filters, storage, view } from './state';

export function installCanvasEvents() {
  view.graph.on('selection:changed', refreshSelection);
  view.graph.on('node:click', ({ node }) => { if (editor.mode !== 'edit') selectCell(node); });
  view.graph.on('edge:click', ({ edge }) => { if (editor.mode !== 'edit') selectCell(edge); });
  view.graph.on('blank:click', () => selectCell(null));
  view.graph.on('node:mousedown', ({ node, e }) => {
    if (editor.mode === 'edit' && e.button === 0 && diagramOf(node)?.kind === 'group' && !cellMovable(node)) toast('区域或成员位置已锁定，请先解锁再整体移动', true);
    if (editor.mode !== 'edit' || !cellMovable(node) || e.button !== 0 || (e.target as Element).closest('.x6-port')) return;
    if ((e.ctrlKey || e.metaKey || e.shiftKey) && !view.graph.isSelected(node)) return;
    if (!view.graph.isSelected(node)) view.graph.resetSelection([node]);
    flushHistory(); clearTimeout(editor.recordTimer); clearTimeout(storage.draftSaveTimer);
    const position = node.getPosition();
    const before = snapshot(), movable = movableSelection(before, new Set(selectedCells().map((cell) => cell.id)));
    editor.dragSession = { nodeId: node.id, ids: movable.ids, before, x: position.x, y: position.y, skipped: movable.skipped.size };
  });
  view.graph.on('node:change:position', ({ node }) => {
    if (!editor.dragSession || editor.applyingDrag || node.id !== editor.dragSession.nodeId) return;
    editor.applyingDrag = true;
    try {
      const position = node.getPosition();
      const next = moveSelection(editor.dragSession.before, editor.dragSession.ids, { x: position.x - editor.dragSession.x, y: position.y - editor.dragSession.y });
      for (const record of [...next.nodes, ...(next.elements || [])]) if (record.id !== node.id && editor.dragSession.ids.has(record.id)) {
        const cell = view.graph.getCellById(record.id); if (cell.isNode()) cell.position(record.x, record.y, { groupMove: true });
      }
      for (const record of next.edges) if (editor.dragSession.ids.has(record.source.cell) && editor.dragSession.ids.has(record.target.cell)) {
        const cell = view.graph.getCellById(record.id); if (cell.isEdge()) cell.setVertices(record.vertices, { groupMove: true });
      }
    } catch (error) {
      for (const record of [...editor.dragSession.before.nodes, ...(editor.dragSession.before.elements || [])]) if (editor.dragSession.ids.has(record.id)) {
        const cell = view.graph.getCellById(record.id); if (cell.isNode()) cell.position(record.x, record.y, { groupMove: true });
      }
      for (const record of editor.dragSession.before.edges) if (editor.dragSession.ids.has(record.source.cell) && editor.dragSession.ids.has(record.target.cell)) {
        const cell = view.graph.getCellById(record.id); if (cell.isEdge()) cell.setVertices(record.vertices, { groupMove: true });
      }
      toast(error instanceof Error ? error.message : '无法移动选中节点', true);
    } finally { editor.applyingDrag = false; }
  });
  view.graph.on('node:mouseup', finishGroupDrag);
  view.graph.on('node:resize', () => { finishGroupDrag(); flushHistory(); clearTimeout(editor.recordTimer); clearTimeout(storage.draftSaveTimer); editor.resizeBefore = captureDocument(); });
  view.graph.on('node:resized', () => {
    if (!editor.resizeBefore) return;
    const before = editor.resizeBefore; editor.resizeBefore = null;
    try { parseDocument(captureDocument()); flushHistory(); renderInspector(); }
    catch (error) { applyEditorDocument(before); toast(error instanceof Error ? error.message : '尺寸超出范围', true); }
  });
  view.graph.on('node:contextmenu', ({ node, e }) => { e.preventDefault(); e.stopPropagation(); openContextMenu(e.clientX, e.clientY, node); });
  view.graph.on('edge:contextmenu', ({ edge, e }) => { e.preventDefault(); e.stopPropagation(); openContextMenu(e.clientX, e.clientY, edge); });
  view.graph.on('blank:contextmenu', ({ e }) => { e.preventDefault(); e.stopPropagation(); openContextMenu(e.clientX, e.clientY, null); });
  // X6 vertex and segment tools stop propagation, so node drag events do not
  // cover them. Nested add/move batches belong to the same undo operation.
  view.graph.on('batch:start', ({ name, data }) => {
    if (editor.loading || editor.mode !== 'edit' || !data.ui || !['add-vertex', 'move-vertex', 'move-segment'].includes(name)) return;
    if (!editor.edgeEditing) { finishGroupDrag(); flushHistory(); clearTimeout(editor.recordTimer); clearTimeout(storage.draftSaveTimer); editor.edgeEditing = true; }
    const key = `${data.toolId}:${name}`;
    edgeEditBatches.set(key, (edgeEditBatches.get(key) || 0) + 1);
  });
  view.graph.on('batch:stop', ({ name, data }) => {
    const key = `${data.toolId}:${name}`, count = edgeEditBatches.get(key);
    if (!count) return;
    if (count > 1) edgeEditBatches.set(key, count - 1); else edgeEditBatches.delete(key);
    if (!edgeEditBatches.size) finishEdgeEdit();
  });
  document.addEventListener('mouseup', () => { if (editor.dragSession || editor.edgeEditing) queueMicrotask(finishGroupDrag); });
  window.addEventListener('blur', finishGroupDrag);
  view.graph.on('node:added', recordChange);
  view.graph.on('cell:removed', recordChange);
  view.graph.on('cell:changed', ({ options }) => { if (!options?.runtime) recordChange(); });
  view.graph.on('edge:connected', ({ edge }) => {
    const node = edge.getSourceCell() as Node;
    const port = devicePorts(node.getData<DeviceData>()).find((p) => p.id === edge.getSourcePortId())!;
    edge.setData({ kind: port.kind, label: linkTypes[port.kind].short, appearance: cableAppearance(port.kind) });
    edge.setLabels(edgeLabels(linkTypes[port.kind].short));
    // User-created links start orthogonal. Once edited, vertices fully control the route.
    const source = edge.getSourcePoint(); const target = edge.getTargetPoint();
    if (source.x !== target.x && source.y !== target.y) {
      if (port.side === 'top' || port.side === 'bottom') edge.setVertices([{ x: source.x, y: (source.y + target.y) / 2 }, { x: target.x, y: (source.y + target.y) / 2 }]);
      else edge.setVertices([{ x: (source.x + target.x) / 2, y: source.y }, { x: (source.x + target.x) / 2, y: target.y }]);
    }
    edge.setVisible(filters.has(port.kind), { runtime: true });
    updateRuntime(); flushHistory(); selectCell(edge); toast(`已建立${linkTypes[port.kind].label}，可手动调整走线`);
  });
  view.graph.on('scale', () => { closeContextMenu(); updateZoom(); });
  view.graph.on('translate', () => closeContextMenu());
  document.addEventListener('fullscreenchange', () => setTimeout(fitGraph, 60));
}
