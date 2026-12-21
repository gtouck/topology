// 查看/编辑模式切换、侧栏内容与画布工具。
import { escapeHtml as esc, icon } from '../icons';
import { categoryLabel } from '../library-presentation';
import { devices } from '../topology';
import { refreshSelection, renderCable, selectedCells } from './canvas';
import { closeContextMenu } from './context-menu';
import { updateDocumentChrome } from './documents';
import { $ } from './dom';
import { finishGroupDrag } from './history';
import { dataModeLabel, syncDataControls } from './runtime';
import { type Mode, editor, storage, view } from './state';

export function renderSidebar() {
  $('#sidebar-content').innerHTML = editor.mode === 'edit' ? `<div class="nav-label">节点模板 <span>点击 / 拖入</span></div><div class="device-library">${Object.entries(devices).map(([kind, def]) => `<button class="library-item" draggable="true" data-device="${esc(kind)}" title="添加${esc(def.label)}" aria-label="添加${esc(def.label)}"><span>${icon(def.icon, 19)}</span><span>${esc(def.label)}<small>${esc(def.en)}</small></span>${icon('Plus', 13)}</button>`).join('')}</div><button class="button template-add" data-action="new-template" aria-label="新建节点模板" title="新建节点模板">${icon('Plus', 14)}<span>新建节点模板</span></button><button class="button template-add" data-action="manage-templates" aria-label="管理模板 / 导入" title="管理模板 / 导入">${icon('Settings', 14)}<span>管理模板 / 导入</span></button><div class="library-help">连接点可供多条线缆共用。<br>相同类型的连接点可以连接。</div>` : `<div class="nav-label">当前拓扑</div><div class="site-info"><span class="site-info-icon">${icon('Network', 28)}</span><strong>${esc(storage.activeDocument.name)}</strong><p>${esc(categoryLabel(storage.activeDocument.category))}</p><div><span>文件格式</span><b>Topology v3</b></div><div><span>节点模板</span><b>${storage.activeDocument.templates.length} 个</b></div><div><span>数据来源</span><b class="mock-source">${dataModeLabel()}</b></div></div><div class="sidebar-tip"><span>拓扑说明</span><p>${esc(storage.activeDocument.description || '制作、管理和复用你的拓扑。')}</p><button data-action="document-info">拓扑信息 ${icon('ArrowUpRight', 14)}</button></div>`;
}

export function setMode(next: Mode) {
  closeContextMenu();
  finishGroupDrag();
  const previous = selectedCells();
  editor.mode = next;
  editor.selected = null; view.graph.cleanSelection(); updateCanvasTool();
  if (editor.mode === 'edit') view.graph.resetSelection(previous);
  else editor.selected = previous.length === 1 ? previous[0] : null;
  document.body.dataset.mode = editor.mode;
  document.querySelectorAll<HTMLElement>('.mode-switch button').forEach((el) => el.classList.toggle('active', el.dataset.action === editor.mode));
  document.querySelectorAll<HTMLElement>('nav .nav-item').forEach((el) => el.classList.toggle('active', el.dataset.action === editor.mode));
  $('#crumb-mode').textContent = editor.mode === 'edit' ? '拓扑编辑' : '拓扑查看';
  $('#canvas-mode').innerHTML = `${icon(editor.mode === 'edit' ? 'PencilRuler' : 'LockKeyhole', 13)}${editor.mode === 'edit' ? '编辑模式 · 10 px 网格吸附' : '查看模式 · 布局已锁定'}`;
  $('#edit-tools').hidden = editor.mode !== 'edit';
  $('#footer-mode').textContent = editor.mode === 'edit' ? '编辑模式' : '查看模式';
  $('#footer-hint').textContent = editor.mode === 'edit' ? '拖动节点布局 · 从端口连线 · 选中连线调整拐点' : '点击节点查看参数 · 滚轮缩放 · 拖动画布平移';
  view.graph.getEdges().forEach((e) => e.removeTools());
  renderSidebar(); syncDataControls(); refreshSelection(); updateDocumentChrome(); view.graph.getEdges().forEach(renderCable);
}

export function updateCanvasTool() {
  $('#graph').dataset.tool = editor.mode === 'edit' ? editor.canvasTool : 'pan';
  view.graph.toggleSelection(editor.mode === 'edit'); view.graph.toggleRubberband(editor.mode === 'edit');
  view.graph.setRubberbandModifiers(editor.canvasTool === 'pan' ? 'shift' : null);
  view.graph.options.panning.eventTypes = editor.mode === 'edit' && editor.canvasTool === 'select' ? ['mouseWheelDown'] : ['leftMouseDown', 'mouseWheelDown'];
  view.graph.enablePanning();
  for (const tool of ['select', 'pan'] as const) {
    const button = $<HTMLButtonElement>(`[data-action="tool-${tool}"]`);
    button.classList.toggle('active', editor.canvasTool === tool);
    button.setAttribute('aria-pressed', String(editor.canvasTool === tool));
  }
}
