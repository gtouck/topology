// X6 画布：创建、节点与连线渲染、快照载入、选择与高亮。
import { type Cell, type Edge, Graph, Snapline, Transform } from '@antv/x6';
import { cableAppearance, cableAttributes } from '../cables';
import { addDiagramNode, diagramOf, isDeviceNode, syncDrawingLayers } from '../diagram-rendering';
import { type TopologyDocument, templatesFromDefinitions } from '../document';
import { EditorSelection } from '../editor-selection';
import { GraphNavigation } from '../graph-navigation';
import { renderLink } from '../link-rendering';
import { addRenderedNode, edgeLabels, installCableTexture, registerTopologyShapes } from '../rendering';
import { type DeviceData, type DeviceRecord, type LinkKind, type LinkRecord, type Snapshot, devicePorts, devices } from '../topology';
import { $ } from './dom';
import { finishEdgeEdit, updateHistoryButtons } from './history';
import { renderInspector } from './inspector';
import { metricValue, runtimeFreshness, runtimeLabel, runtimeLinkState, runtimePending, runtimeStatus, updateLinkBadge, updateRuntime } from './runtime';
import { edgeEditBatches, editor, filters, linkDemonstration, linkFreshness, runtime, storage, telemetry, view } from './state';
import { updateSaveStatus } from './storage';

export function deviceNodes() { return view.graph.getNodes().filter(isDeviceNode); }

export function elementNodes() { return view.graph.getNodes().filter((node) => !!diagramOf(node)); }

export function cellLocked(cell: Cell): boolean {
  if (diagramOf(cell)) return !!diagramOf(cell)!.locked;
  return !!(cell.getData<DeviceData>()?.locked || elementNodes().some((node) => { const e = diagramOf(node)!; return e.kind === 'group' && e.locked && e.members.includes(cell.id); }));
}

export function cellMovable(cell: Cell): boolean {
  const e = diagramOf(cell);
  return !cellLocked(cell) && !(e?.kind === 'group' && e.members.some((id) => { const member = view.graph.getCellById(id); return member && cellLocked(member); }));
}

export function renderCable(edge: Edge) {
  const kind = (edge.getData()?.kind || 'ethernet') as LinkKind;
  const appearance = cableAppearance(kind, edge.getData()?.appearance);
  const state = runtimeLinkState(edge);
  renderLink(view.graph, edge, appearance, state, { flow: edge.getData()?.flow, animate: editor.mode === 'monitor' && !(telemetry.mode === 'simulation' && runtime.paused) });
  if (editor.selected?.id === edge.id) updateLinkBadge(state);
}

export function addDevice(record: DeviceRecord) {
  return addRenderedNode(view.graph, record, {
    definitions: devices, editor: true, status: runtimeStatus, locked: cellLocked,
    pending: runtimePending, freshness: (node) => runtimeFreshness(node).phase,
    value: (node, key) => runtimeStatus(node) === 'offline' ? '—' : metricValue(node, key),
    selected: (node) => editor.mode === 'edit' ? view.graph.isSelected(node) : editor.selected?.id === node.id,
    statusLabel: runtimeLabel,
  });
}

export function addLink(record: LinkRecord) {
  return view.graph.addEdge({ id: record.id, shape: 'station-cable', source: record.source, target: record.target, vertices: record.vertices,
    router: 'normal', connector: { name: 'rounded', args: { radius: 8 } },
    data: { kind: record.kind, label: record.label, ...(record.appearance ? { appearance: structuredClone(record.appearance) } : {}), ...(record.status ? { status: record.status } : {}), ...(record.flow ? { flow: structuredClone(record.flow) } : {}) }, labels: edgeLabels(record.label),
    attrs: cableAttributes(cableAppearance(record.kind, record.appearance)), zIndex: 0,
  });
}

export function snapshot(): Snapshot {
  return {
    nodes: deviceNodes().map((node) => ({ id: node.id, ...node.getPosition(), data: structuredClone(node.getData<DeviceData>()) })),
    ...(editor.elementsPresent || elementNodes().length ? { elements: elementNodes().map((node) => ({ ...structuredClone(diagramOf(node)!), ...node.getPosition(), ...node.size() })) } : {}),
    ...(editor.layerOrder ? { order: [...editor.layerOrder.filter((id) => view.graph.getCellById(id)?.isNode()), ...view.graph.getNodes().map((node) => node.id).filter((id) => !editor.layerOrder!.includes(id))] } : {}),
    edges: view.graph.getEdges().filter((e) => e.getSourceCellId() && e.getTargetCellId()).map((edge) => ({ id: edge.id, source: { cell: edge.getSourceCellId(), port: edge.getSourcePortId() }, target: { cell: edge.getTargetCellId(), port: edge.getTargetPortId() }, kind: edge.getData()?.kind || 'ethernet', label: edge.getData()?.label || '', vertices: edge.getVertices().map((p) => ({ x: p.x, y: p.y })), ...(edge.getData()?.appearance ? { appearance: structuredClone(edge.getData().appearance) } : {}), ...(edge.getData()?.status ? { status: edge.getData().status } : {}), ...(edge.getData()?.flow ? { flow: structuredClone(edge.getData().flow) } : {}) })),
  };
}

export function loadTopology(data: Snapshot, fit = false, preserveTelemetry = false) {
  cancelAnimationFrame(editor.fitFrame); view.navigation?.reset();
  editor.loading = true; clearTimeout(editor.recordTimer); editor.selected = null;
  editor.dragSession = null; editor.edgeEditing = false; edgeEditBatches.clear(); editor.resizeBefore = null; view.transform.clearWidgets(); view.graph.cleanSelection();
  if (preserveTelemetry) {
    telemetry.prune(new Set(data.nodes.map((node) => node.id)));
    const ids = new Set(data.edges.map(edge => edge.id)); linkFreshness.prune(ids);
    runtime.linkData = Object.fromEntries(Object.entries(runtime.linkData).filter(([id]) => ids.has(id)));
    for (const id of linkDemonstration.keys()) if (!ids.has(id)) linkDemonstration.delete(id);
  } else { telemetry.clear(); linkFreshness.clear(); runtime.linkData = {}; linkDemonstration.clear(); }
  editor.layerOrder = data.order ? [...data.order] : undefined; editor.elementsPresent = data.elements !== undefined; editor.legendEdgesKey = '';
  view.graph.clearCells(); data.nodes.forEach(addDevice); data.edges.forEach(addLink);
  for (const element of data.elements || []) addDiagramNode(view.graph, element, snapshot);
  syncDrawingLayers(view.graph, data);
  view.graph.getEdges().forEach((edge) => edge.setVisible(filters.has(edge.getData()?.kind || 'ethernet'), { runtime: true }));
  editor.loading = false;
  updateRuntime(); renderInspector(); updateSaveStatus(); updateCounts();
  $('#canvas-empty').hidden = data.nodes.length > 0 || !!data.elements?.length;
  if (fit) editor.fitFrame = requestAnimationFrame(() => { editor.fitFrame = 0; fitGraph(); });
}

export function fitGraph() {
  if (!view.graph.getNodes().length) { view.graph.zoomTo(1); view.graph.translate(80, 80); return; }
  view.graph.zoomToFit({ padding: { top: 60, right: 38, bottom: 50, left: 38 }, maxScale: 1 });
  updateZoom();
}

export function updateZoom() { $('#zoom-label').textContent = `${Math.round(view.graph.zoom() * 100)}%`; }

export function selectedCells(): Cell[] {
  return editor.mode === 'edit' ? view.graph.getSelectedCells().filter((cell) => !!view.graph.getCellById(cell.id)) : editor.selected ? [editor.selected] : [];
}

export function selectCell(cell: Cell | null) {
  if (editor.mode === 'edit') view.graph.resetSelection(cell ? [cell] : []);
  else editor.selected = cell;
  refreshSelection();
}

export function refreshSelection() {
  if (editor.loading) return;
  finishEdgeEdit();
  const cells = selectedCells();
  if (editor.selected?.isEdge()) editor.selected.removeTools();
  editor.selected = cells.length === 1 ? cells[0] : null;
  if (editor.selected?.isEdge() && editor.mode === 'edit') editor.selected.addTools([
    { name: 'vertices', args: { attrs: { r: 4, fill: '#fff', stroke: '#20866f', strokeWidth: 2 } } },
    { name: 'segments', args: { attrs: { fill: '#20866f', stroke: '#fff', width: 14, height: 5, x: -7, y: -2.5 }, threshold: 25, anchor: () => ({ name: 'center' }) } },
  ]);
  view.transform.clearWidgets();
  if (editor.mode === 'edit' && editor.selected?.isNode() && diagramOf(editor.selected) && !cellLocked(editor.selected)) view.transform.createWidget(editor.selected);
  view.navigation?.setSelection(editor.selected?.id ?? null);
  applyHighlight(); renderInspector(); updateHistoryButtons();
}

export function applyHighlight() {
  const ids = new Set(selectedCells().map((cell) => cell.id));
  $('#graph').querySelectorAll<HTMLElement>('.device-card').forEach((el) => el.classList.toggle('selected', ids.has(el.dataset.deviceNode!)));
  $('#graph').querySelectorAll<HTMLElement>('.diagram-element').forEach((el) => el.classList.toggle('selected', editor.mode === 'edit' && ids.has(el.dataset.diagramElement!)));
  view.graph.getNodes().forEach(node => { const container = view.graph.findViewByCell(node)?.container as SVGElement | undefined; if (container) container.style.opacity = !editor.focusedIds || editor.focusedIds.has(node.id) ? '1' : '.16'; });
  view.graph.getEdges().forEach((edge) => {
    const active = editor.focusedIds ? editor.focusedIds.has(edge.id) : !ids.size || ids.has(edge.id) || ids.has(edge.getSourceCellId()) || ids.has(edge.getTargetCellId());
    const el = view.graph.findViewByCell(edge)?.container as SVGElement | undefined;
    if (el) { el.style.opacity = active ? '1' : '.22'; el.classList.toggle('selected-edge', editor.selected?.id === edge.id); }
  });
}

export function updateCounts() {
  const key = JSON.stringify(view.graph.getEdges().map((edge) => [edge.getData()?.kind, edge.getData()?.appearance]));
  if (key !== editor.legendEdgesKey) {
    editor.legendEdgesKey = key;
    elementNodes().filter((node) => diagramOf(node)?.kind === 'legend').forEach((node) => node.setData({ element: structuredClone(diagramOf(node)!) }, { runtime: true }));
  }
  const nodes = deviceNodes();
  $('#stat-total').textContent = String(nodes.length);
  $('#stat-links').textContent = String(view.graph.getEdges().length);
}

export function captureDocument(): TopologyDocument {
  return { ...storage.activeDocument, updatedAt: new Date().toISOString(), templates: templatesFromDefinitions(devices), topology: snapshot() };
}

export function selectedIds() { return new Set(selectedCells().map((cell) => cell.id)); }

export function createCanvas() {
  registerTopologyShapes();
  view.graph = new Graph({
    container: $('#graph'), autoResize: true, async: false,
    background: { color: '#f9fbfa' },
    grid: { size: 10, visible: true, type: 'dot', args: { color: '#d9e2de', thickness: 1 } },
    scaling: { min: .25, max: 2 },
    panning: { enabled: true, eventTypes: ['leftMouseDown', 'mouseWheelDown'] },
    mousewheel: { enabled: true, modifiers: null, minScale: .25, maxScale: 2, factor: 1.08 },
    interacting: (cellView) => ({ nodeMovable: editor.mode === 'edit' && cellMovable(cellView.cell), edgeMovable: false, edgeLabelMovable: false, magnetConnectable: editor.mode === 'edit', arrowheadMovable: editor.mode === 'edit', vertexMovable: editor.mode === 'edit', vertexAddable: editor.mode === 'edit', vertexDeletable: editor.mode === 'edit' }),
    connecting: {
      snap: { radius: 24 }, allowBlank: false, allowLoop: false, allowNode: false, allowEdge: false,
      allowMulti: 'withPort', highlight: true, anchor: 'center', connectionPoint: 'anchor',
      router: 'normal', connector: { name: 'rounded', args: { radius: 8 } },
      createEdge() { return this.createEdge({ shape: 'station-cable', attrs: cableAttributes(cableAppearance('ethernet')), zIndex: 0 }); },
      validateConnection({ sourceCell, sourcePort, targetCell, targetPort }) {
        if (editor.mode !== 'edit' || !isDeviceNode(sourceCell) || !isDeviceNode(targetCell) || sourceCell.id === targetCell.id) return false;
        const a = devicePorts(sourceCell.getData<DeviceData>()).find((p) => p.id === sourcePort);
        const b = devicePorts(targetCell.getData<DeviceData>()).find((p) => p.id === targetPort);
        return !!a && !!b && a.kind === b.kind;
      },
    },
    highlighting: { magnetAvailable: { name: 'stroke', args: { attrs: { stroke: '#21957b', strokeWidth: 3 } } }, magnetAdsorbed: { name: 'stroke', args: { attrs: { stroke: '#21957b', strokeWidth: 3 } } } },
  });
  view.graph.use(new Snapline({ enabled: true, sharp: true, tolerance: 8 }));
  view.graph.use(new EditorSelection({
    enabled: false, rubberband: true, rubberNode: true, rubberEdge: false,
    multiple: true, multipleSelectionModifiers: ['ctrl', 'meta', 'shift'],
    showNodeSelectionBox: true, showEdgeSelectionBox: false,
    pointerEvents: 'auto', movable: false, eventTypes: ['leftMouseDown'],
  }));
  view.transform = new Transform({ rotating: false, resizing: { enabled: (node) => editor.mode === 'edit' && !!diagramOf(node) && !cellLocked(node), minWidth: 160, maxWidth: 10000, minHeight: 80, maxHeight: 10000, orthogonal: false, allowReverse: false } });
  view.graph.use(view.transform);
  installCableTexture(view.graph, 'station-cable-braid');
}

export function installNavigation() {
  view.navigation = new GraphNavigation(view.graph, $('#canvas-wrap'), { definition: captureDocument, select: id => {
    const cell = view.graph.getCellById(id);
    if (cell?.isEdge() && !cell.isVisible()) {
      const kind: LinkKind = cell.getData()?.kind || 'ethernet';
      filters.add(kind);
      const button = document.querySelector<HTMLElement>(`[data-filter="${kind}"]`);
      button?.classList.add('active'); button?.setAttribute('aria-pressed', 'true');
      view.graph.getEdges().forEach(edge => edge.setVisible(filters.has(edge.getData()?.kind || 'ethernet'), { runtime: true }));
    }
    selectCell(cell);
  }, highlight: ids => { editor.focusedIds = ids; applyHighlight(); } });
}
