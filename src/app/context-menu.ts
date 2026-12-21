// 画布右键菜单。
import type { Cell } from '@antv/x6';
import { isDeviceNode } from '../diagram-rendering';
import { escapeHtml as esc } from '../icons';
import { type Alignment, type LayoutAxis, alignmentLabels } from '../layout-commands';
import { runAction } from './actions';
import { cellLocked, selectCell, selectedCells } from './canvas';
import { pasteNodes, runAlignment, runDistribution, showSpacingDialog } from './commands';
import { $ } from './dom';
import { finishGroupDrag } from './history';
import { editor, view } from './state';

export function closeContextMenu(focus = false) {
  const menu = $('#canvas-context-menu');
  if (menu.hidden) return;
  menu.hidden = true; editor.contextPoint = null;
  if (focus) $('#graph').focus({ preventScroll: true });
}

export function openContextMenu(x: number, y: number, cell: Cell | null) {
  finishGroupDrag(); closeContextMenu();
  if (!cell) selectCell(null);
  else if (editor.mode === 'edit' ? !view.graph.isSelected(cell) : editor.selected?.id !== cell.id) selectCell(cell);
  const nodes = selectedCells().filter((item) => item.isNode()), locked = nodes.filter(cellLocked).length;
  const movable = nodes.length - locked, deletable = selectedCells().some((item) => item.isEdge() || !cellLocked(item));
  const devicesOnly = nodes.filter(isDeviceNode), movableDevices = devicesOnly.filter((node) => !cellLocked(node)).length;
  const item = (command: string, label: string, shortcut = '', disabled = false) => `<button type="button" role="menuitem" data-context-command="${command}" ${disabled ? 'disabled' : ''}><span>${esc(label)}</span>${shortcut ? `<kbd>${esc(shortcut)}</kbd>` : ''}</button>`;
  const divider = '<div class="context-divider" role="separator"></div>';
  let content = '';
  if (editor.mode === 'edit') {
    content = item('copy', '复制节点及内部连线', 'Ctrl / ⌘ C', !nodes.length) + item('paste', '粘贴到此处', 'Ctrl / ⌘ V', !editor.clipboard) + item('duplicate', '创建副本', 'Ctrl / ⌘ D', !nodes.length) + item('delete', '删除所选对象', 'Delete', !deletable) + divider;
    content += item('lock-selected', '锁定节点位置', '', !movable) + item('unlock-selected', '解锁节点位置', '', !locked);
    content += `<div class="context-label">节点对齐${locked ? ' · 锁定节点作参照' : ''}</div><div class="context-align-grid">${Object.entries(alignmentLabels).map(([key, label]) => item(`align:${key}`, label, '', devicesOnly.length < 2 || !movableDevices)).join('')}</div>`;
    content += item('distribute:horizontal', '水平等距分布', '', movableDevices < 3) + item('distribute:vertical', '垂直等距分布', '', movableDevices < 3) + item('spacing', '指定节点间距…', '', movableDevices < 2) + divider;
    content += item('add-group', '创建区域分组') + item('add-note', '添加文字注释') + item('add-legend', '添加链路图例') + item('layer-front', '置顶', '', !nodes.length) + item('layer-back', '置底', '', !nodes.length) + divider + item('select-all', '全选图形对象', 'Ctrl / ⌘ A');
  }
  content += item('fit', '适应画布') + item('export-options', '导出拓扑…');
  const menu = $('#canvas-context-menu'); menu.innerHTML = content; menu.hidden = false;
  menu.style.left = '0px'; menu.style.top = '0px';
  const bounds = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(6, Math.min(x, window.innerWidth - bounds.width - 6))}px`;
  menu.style.top = `${Math.max(6, Math.min(y, window.innerHeight - bounds.height - 6))}px`;
  const local = view.graph.clientToLocal(x, y); editor.contextPoint = { x: local.x, y: local.y };
  menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
}

export function installContextMenu() {
  $('#canvas-context-menu').addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-context-command]');
    if (!button || button.disabled) return;
    const command = button.dataset.contextCommand!, point = editor.contextPoint; closeContextMenu();
    if (command.startsWith('align:')) runAlignment(command.slice(6) as Alignment);
    else if (command.startsWith('distribute:')) runDistribution(command.slice(11) as LayoutAxis);
    else if (command === 'spacing') showSpacingDialog();
    else if (command === 'paste') pasteNodes(false, point || undefined);
    else runAction(command);
  });
  $('#canvas-context-menu').addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeContextMenu(true); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    const buttons = [...$('#canvas-context-menu').querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (current + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  });
  document.addEventListener('mousedown', (event) => { if (!(event.target as Element).closest('#canvas-context-menu')) closeContextMenu(); });
  window.addEventListener('resize', () => closeContextMenu());
  window.addEventListener('scroll', (event) => { if (!$('#canvas-context-menu').contains(event.target as globalThis.Node)) closeContextMenu(); }, true);
}
