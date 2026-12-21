// 属性栏：节点、链路、图面元素的详情与编辑表单。
import type { Edge, Node } from '@antv/x6';
import { bindingForm } from '../binding-editor';
import { type CableAppearance, cableAppearance, cablePreview, cableStyles, parseCableAppearance } from '../cables';
import { metricDetails, metricOptions } from '../device-details';
import { type DiagramElement, elementLabels, groupOf } from '../diagram';
import { diagramOf, isDeviceNode } from '../diagram-rendering';
import { parseDocument } from '../document';
import { escapeHtml as esc, icon } from '../icons';
import { type LinkFlow, defaultLinkFlow, flowDirections, flowSpeeds, linkStatusLabels } from '../link-state';
import { updateStatusBadge } from '../node-status-ui';
import { type DeviceData, type LinkKind, devicePorts, devices, linkTypes, portSides, statusLabels } from '../topology';
import { clearFieldErrors, showFieldError } from '../ui-forms';
import { captureDocument, deviceNodes, selectedCells, snapshot } from './canvas';
import { executeEditorCommand } from './commands';
import { $, button, toast } from './dom';
import { dataModeLabel, metricValue, runtimeFreshness, runtimeLabel, runtimeLinkState, runtimePending, runtimeStatus, updateEditorReceivedState, updateLinkBadge, updateTrend } from './runtime';
import { editor, storage, telemetry, view } from './state';

export function readCableControls(): CableAppearance {
  return parseCableAppearance({
    style: $<HTMLSelectElement>('#edge-cable-style').value,
    width: Number($<HTMLInputElement>('#edge-cable-width').value),
    color: $<HTMLInputElement>('#edge-cable-color').value,
    arrows: $<HTMLInputElement>('#edge-cable-arrows').checked,
  });
}

export function renderCableSettings(edge: Edge, kind: LinkKind) {
  const appearance = cableAppearance(kind, edge.getData()?.appearance);
  const flow: LinkFlow = edge.getData()?.flow ?? defaultLinkFlow;
  return `<div class="cable-preview" id="edge-cable-preview">${cablePreview(appearance)}</div>${editor.mode === 'edit' ? `
    <label class="field">线缆样式<select id="edge-cable-style">${Object.entries(cableStyles).map(([key, def]) => `<option value="${key}" ${key === appearance.style ? 'selected' : ''}>${def.label}</option>`).join('')}</select></label>
    <label class="field cable-width-label">线缆粗细 <output id="edge-cable-width-value">${appearance.width} px</output><input type="range" id="edge-cable-width" min="1" max="14" step="1" value="${appearance.width}" /></label>
    <div class="cable-color-row"><label for="edge-cable-color">线缆颜色</label><input type="color" id="edge-cable-color" value="${appearance.color}" /><span id="edge-cable-color-value">${appearance.color}</span></div>
    <label class="cable-arrows"><input type="checkbox" id="edge-cable-arrows" ${appearance.arrows ? 'checked' : ''} />显示方向箭头</label>
    <p class="cable-style-description" id="edge-cable-description">${cableStyles[appearance.style].description}</p>
    <div class="link-state-controls"><h4>状态与流转</h4>
      <label class="field">初始链路状态<select id="edge-status">${Object.entries(linkStatusLabels).map(([key, label]) => `<option value="${key}" ${(edge.getData()?.status ?? 'up') === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      <label class="cable-arrows"><input id="edge-flow-enabled" type="checkbox" ${flow.enabled ? 'checked' : ''}/>连通时显示流转动效</label>
      <label class="field">流转方向<select id="edge-flow-direction">${Object.entries(flowDirections).map(([key, label]) => `<option value="${key}" ${flow.direction === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      <label class="field">流转速度<select id="edge-flow-speed">${Object.entries(flowSpeeds).map(([key, label]) => `<option value="${key}" ${flow.speed === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      <p class="field-hint">正向为上方端点 → 下方端点，流转方向独立于方向箭头。编辑画布静态，切换查看模式播放；宿主状态优先于初始状态。</p>
    </div>` : `<div class="cable-summary"><span>${cableStyles[appearance.style].label}</span><span>${appearance.width} px${appearance.arrows ? ' · 有向' : ''}</span></div><p class="field-hint">${flow.enabled ? `${flowDirections[flow.direction]}流转 · ${flowSpeeds[flow.speed]}速` : '动效已关闭'}</p>`}`;
}

export function updateCablePreview(event: Event) {
  const target = event.target as HTMLElement;
  if (!['edge-cable-style', 'edge-cable-width', 'edge-cable-color', 'edge-cable-arrows'].includes(target.id)) return;
  const appearance = readCableControls();
  $('#edge-cable-preview').innerHTML = cablePreview(appearance);
  $('#edge-cable-width-value').textContent = `${appearance.width} px`;
  $('#edge-cable-color-value').textContent = appearance.color;
  $('#edge-cable-description').textContent = cableStyles[appearance.style].description;
}

export function connectedPortIds(node: Node) {
  return new Set((view.graph.getConnectedEdges(node) || []).map((edge) => edge.getSourceCellId() === node.id ? edge.getSourcePortId() : edge.getTargetPortId()));
}

export function renderDevicePorts(node: Node) {
  const data = node.getData<DeviceData>();
  const ports = devicePorts(data);
  const used = connectedPortIds(node);
  const row = (port: typeof ports[number]) => `<div><i style="background:${linkTypes[port.kind].color}"></i><strong title="${esc(port.id)}">${esc(port.label)}</strong><span>${portSides[port.side]} · ${used.has(port.id) ? '已连接' : '空闲'}</span></div>`;
  const content = `${editor.mode === 'edit' ? `<button class="button full-width port-config-button" data-action="configure-ports">${icon('Settings', 14)}配置端口 / 批量新增</button>` : ''}<div class="port-side-summary">${Object.entries(portSides).map(([key, label]) => `${label} ${ports.filter((p) => p.side === key).length}`).join(' · ')}</div><div class="port-list">${ports.slice(0, 6).map(row).join('') || '<p class="muted">暂无端口</p>'}</div>${ports.length > 6 ? `<details class="port-more"><summary>展开其余 ${ports.length - 6} 个端口</summary><div class="port-list">${ports.slice(6).map(row).join('')}</div></details>` : ''}`;
  const title = `连接端口 <span>${ports.length} 个 / 已连接 ${used.size}</span>`;
  return editor.mode === 'edit' ? propertySection('ports', title, content) : `<div class="detail-section"><h4>${title}</h4>${content}</div>`;
}

export function propertySection(key: string, title: string, content: string, open = true, className = '') {
  return `<details class="property-section ${className}" data-property-section="${key}" ${view.workbench.sectionOpen(key, open) ? 'open' : ''}><summary>${title}</summary><div class="property-content">${content}</div></details>`;
}

export function renderNodeEditor(node: Node, data: DeviceData) {
  return propertySection('basic', '基本信息', `<label class="field">节点名称<input id="device-title" maxlength="60" value="${esc(data.title)}" /></label><label class="field">业务对象 ID<input id="device-id" maxlength="80" value="${esc(data.deviceId)}" /></label><label class="field">管理地址<input id="device-address" maxlength="100" value="${esc(data.address)}" /></label>${renderGroupMembership(node)}<label class="field">初始状态<select id="device-status">${Object.entries(statusLabels).map(([key, label]) => `<option value="${key}" ${key === data.status ? 'selected' : ''}>${label}</option>`).join('')}</select></label>`)
    + propertySection('metrics', '卡片展示参数 <span>最多 2 项</span>', `<div class="metric-options" id="visible-metrics" tabindex="-1">${metricOptions(data, devices[data.kind])}</div><p class="field-hint">可不选参数，卡片会自动收紧高度。</p>`)
    + renderChildControls(data) + renderDevicePorts(node) + renderBindingControls(data)
    + `<div class="inspector-apply"><button class="button primary full-width" data-action="apply-device">${icon('Check', 15)}应用修改</button></div>`;
}

export function renderChildControls(data: DeviceData) {
  const options = storage.library.documents.filter(document => document.id !== storage.activeDocument.id);
  const missing = data.childTopologyId && !options.some(document => document.id === data.childTopologyId);
  return propertySection('child-topology', '子拓扑', `<label class="field">关联的拓扑<select id="child-topology-id"><option value="">不关联子拓扑</option>${missing ? `<option value="${esc(data.childTopologyId!)}" selected>未找到 · ${esc(data.childTopologyId!)}</option>` : ''}${options.map(document => `<option value="${esc(document.id)}" ${document.id === data.childTopologyId ? 'selected' : ''}>${esc(document.name)}${storage.workspace?.published(document.id) ? ' · 已发布' : ' · 未发布'}</option>`).join('')}</select></label><p class="field-hint">查看节点时可进入子图。发布展示只进入已发布的子图；跨软件由宿主解析关联 ID。</p>`);
}

export function renderGroupMembership(node: Node) {
  const current = groupOf(snapshot(), node.id);
  return `<label class="field">所属区域<select id="node-group" ${current?.locked ? 'disabled' : ''}><option value="">不属于分组</option>${(snapshot().elements || []).filter((e) => e.kind === 'group').map((e) => `<option value="${esc(e.id)}" ${e.id === current?.id ? 'selected' : ''} ${e.locked && e.id !== current?.id ? 'disabled' : ''}>${esc(e.title)}${e.locked ? ' · 已锁定' : ''}</option>`).join('')}</select></label>`;
}

export function renderDiagramInspector(element: DiagramElement) {
  const editable = editor.mode === 'edit';
  const members = element.kind === 'group' ? `<div class="group-members">${deviceNodes().map((node) => { const owner = groupOf(snapshot(), node.id); return `<label><input type="checkbox" name="group-member" value="${esc(node.id)}" ${element.members.includes(node.id) ? 'checked' : ''} ${element.locked || (owner && owner.id !== element.id) ? 'disabled' : ''}/> <span>${esc(node.getData<DeviceData>().title)}${owner && owner.id !== element.id ? ` · ${esc(owner.title)}` : ''}</span></label>`; }).join('') || '<p class="muted">当前没有节点</p>'}</div>` : '';
  $('#inspector').innerHTML = `<div class="inspector-header"><span>${elementLabels[element.kind]}</span>${button('deselect', '取消选择', 'X')}</div><div class="detail-section"><h3>${esc(element.title)}</h3><p class="field-hint">${element.kind === 'group' ? '拖动标题移动整个区域；调边框保留节点位置，解散保留成员与连接。' : element.kind === 'note' ? '纯文本说明，随拓扑保存及导出。' : '按链路类型显示示意，使用该类型首条链路的外观。'}</p></div>${editable ? `<div class="detail-section"><label class="field">标题<input id="diagram-title" maxlength="100" value="${esc(element.title)}"/></label><label class="field">颜色<input id="diagram-color" type="color" value="${element.color}"/></label><div class="diagram-size-fields"><label class="field">宽度（px）<input id="diagram-width" type="number" min="160" max="10000" value="${element.width}" ${element.locked ? 'disabled' : ''}/></label><label class="field">高度（px）<input id="diagram-height" type="number" min="80" max="10000" value="${element.height}" ${element.locked ? 'disabled' : ''}/></label></div>${element.kind === 'note' ? `<label class="field">说明文字<textarea id="diagram-text" rows="6" maxlength="2000">${esc(element.text)}</textarea></label><label class="field">字号（px）<input id="diagram-font-size" type="number" min="12" max="28" value="${element.fontSize}"/></label>` : element.kind === 'legend' ? `<label class="field"><input type="checkbox" id="diagram-show-status" ${element.showStatus ? 'checked' : ''}/> 显示状态图例</label>` : `<h4>分组成员</h4>${members}<button class="button full-width" data-action="fit-group" ${element.locked ? 'disabled' : ''}>按成员适应边界</button>`}</div><div class="inspector-apply"><button class="button primary full-width" data-action="apply-diagram">应用图面修改</button></div><div class="diagram-actions"><button class="button" data-action="toggle-diagram-lock">${element.locked ? '解锁' : '锁定'}位置</button><button class="button danger" data-action="delete">${element.kind === 'group' ? '解散分组' : '删除'}</button></div>` : `<div class="detail-section"><p class="diagram-readonly-text">${element.kind === 'note' ? esc(element.text) : element.kind === 'group' ? `${element.members.length} 个节点 · 仅供查看` : '图例不代表实时采样值'}</p></div>`}`;
}

export function applyDiagram() {
  if (editor.mode !== 'edit' || !editor.selected || !diagramOf(editor.selected)) return;
  clearFieldErrors($('#inspector'));
  const document = captureDocument(), element = document.topology.elements!.find((e) => e.id === editor.selected!.id)!;
  const title = $<HTMLInputElement>('#diagram-title').value.trim();
  if (!title) { showFieldError('diagram-title', '请填写标题'); return; }
  element.title = title; element.color = $<HTMLInputElement>('#diagram-color').value;
  if (!element.locked) {
    for (const field of ['width', 'height'] as const) {
      const value = Number($<HTMLInputElement>(`#diagram-${field}`).value), min = field === 'width' ? 160 : 80;
      if (!Number.isFinite(value) || value < min || value > 10000) { showFieldError(`diagram-${field}`, `请输入 ${min}–10000 px`); return; }
      element[field] = value;
    }
  }
  if (element.kind === 'note') { element.text = $<HTMLTextAreaElement>('#diagram-text').value; element.fontSize = Number($<HTMLInputElement>('#diagram-font-size').value); if (!Number.isInteger(element.fontSize) || element.fontSize < 12 || element.fontSize > 28) { showFieldError('diagram-font-size', '字号需为 12–28 px 的整数'); return; } }
  if (element.kind === 'legend') element.showStatus = $<HTMLInputElement>('#diagram-show-status').checked;
  if (element.kind === 'group' && !element.locked) element.members = [...$('#inspector').querySelectorAll<HTMLInputElement>('input[name="group-member"]:checked')].map((input) => input.value);
  try { executeEditorCommand(parseDocument(document), [element.id]); toast('图面修改已应用，可一步撤销'); }
  catch (error) { showFieldError('diagram-title', error instanceof Error ? error.message : '配置不合法'); }
}

export function renderInspector() {
  const panel = $('#inspector');
  const cells = selectedCells();
  if (editor.mode === 'edit' && cells.length > 1) {
    const nodes = cells.filter(isDeviceNode), objects = cells.filter((cell) => cell.isNode());
    const ids = new Set(nodes.map((node) => node.id));
    const internal = view.graph.getEdges().filter((edge) => ids.has(edge.getSourceCellId()) && ids.has(edge.getTargetCellId())).length;
    panel.innerHTML = `<div class="inspector-header"><span>批量选择</span>${button('deselect', '取消选择', 'X')}</div><div class="multi-selection"><span class="multi-symbol">${icon('Layers', 28)}</span><h3>${nodes.length} 个节点${objects.length > nodes.length ? ` / ${objects.length - nodes.length} 个图面` : ''}</h3><p>${internal} 条内部连线会随节点一起复制。</p><p>拖动未锁定对象移动所选内容，分组包含其成员。方向键微移，Shift 加速；对外拐点保留原位。</p><div class="multi-node-list">${objects.slice(0, 12).map((node) => `<button data-select-cell="${esc(node.id)}">${icon(diagramOf(node) ? 'Layers' : devices[node.getData<DeviceData>().kind].icon, 15)}${esc(diagramOf(node)?.title || node.getData<DeviceData>().title)}</button>`).join('')}</div><p>使用工具栏复制、粘贴或批量删除。每次操作都可撤销。</p></div>`;
    return;
  }
  if (!editor.selected) {
    panel.innerHTML = `<div class="inspector-header"><span>属性</span><span class="small-kicker">未选择</span></div><div class="inspector-empty">${icon('MousePointer2', 22)}<strong>选择节点或连线</strong><p>${editor.mode === 'edit' ? '查看并编辑属性。按住 Ctrl、⌘ 或 Shift 点选多个节点，也可以使用框选工具。' : '查看节点参数、状态和连接关系。切换到编辑模式可以修改拓扑。'}</p><div class="empty-shortcuts"><span>Ctrl / ⌘ S <b>手动保存</b></span><span>Ctrl / ⌘ Z <b>撤销</b></span>${editor.mode === 'edit' ? '<span>Ctrl / ⌘ C / V <b>复制 / 粘贴</b></span><span>Delete <b>删除选中</b></span>' : ''}</div></div>`;
    return;
  }
  if (diagramOf(editor.selected)) { renderDiagramInspector(snapshot().elements!.find((e) => e.id === editor.selected!.id)!); return; }
  if (editor.selected.isEdge()) {
    const edge = editor.selected;
    const kind = (edge.getData()?.kind || 'ethernet') as LinkKind;
    const source = view.graph.getCellById(edge.getSourceCellId()) as Node;
    const target = view.graph.getCellById(edge.getTargetCellId()) as Node;
    panel.innerHTML = `
      <div class="inspector-header"><span>链路详情</span>${button('deselect', '关闭详情', 'X')}</div>
      <div class="detail-identity"><span class="detail-device-icon" style="color:${linkTypes[kind].color}">${icon('Cable', 27)}</span><h3>${esc(edge.getData()?.label || linkTypes[kind].label)}</h3><span class="type-caption">${linkTypes[kind].label} / ${linkTypes[kind].short}</span><span class="link-status-badge" id="edge-runtime-status"></span><p class="link-id">链路 ID：${esc(edge.id)}</p><p class="runtime-received" id="link-received" data-received-label></p></div>
      <div class="detail-section"><h4>连接端点</h4>
        <div class="endpoint"><span class="tiny-dot green"></span><div><strong>${esc(source.getData<DeviceData>().title)}</strong><small>${esc(edge.getSourcePortId().toUpperCase())}</small></div></div><div class="endpoint-line"></div>
        <div class="endpoint"><span class="tiny-dot green"></span><div><strong>${esc(target.getData<DeviceData>().title)}</strong><small>${esc(edge.getTargetPortId().toUpperCase())}</small></div></div>
      </div>
      <div class="detail-section"><h4>${editor.mode === 'edit' ? '链路与线缆设置' : '线缆外观'}</h4>
        ${editor.mode === 'edit' ? `<label class="field">链路名称<input id="edge-label-input" maxlength="80" value="${esc(edge.getData()?.label || '')}" /></label>` : ''}
        ${renderCableSettings(edge, kind)}
        ${editor.mode === 'edit' ? `<button class="button full-width" data-action="apply-edge">${icon('Check', 15)}应用修改</button>` : ''}
      </div>
      ${editor.mode === 'edit' ? `<div class="inspector-callout">${icon('Move', 17)}<p>拖动绿色圆点调整拐点，拖动线段中间的手柄改变走线。点击线条添加拐点，双击拐点删除。查看模式会隐藏端口与编辑手柄。</p></div><button class="button danger inspector-bottom-button" data-action="delete">${icon('Trash2', 15)}删除这条连线</button>` : `<div class="detail-section"><button class="button full-width" data-action="toggle-link-demo" ${telemetry.mode === 'external' ? 'disabled' : ''}>${runtimeLinkState(edge).status === 'down' ? '模拟链路连通' : '模拟链路断开'}</button><p class="field-hint">宿主模式按链路 ID 接收真实状态。端点设备离线时链路断开；等待链路数据时保持静止。</p></div>`}
    `;
    updateLinkBadge(runtimeLinkState(edge));
    return;
  }
  const node = editor.selected as Node;
  const data = node.getData<DeviceData>();
  const def = devices[data.kind];
  const status = runtimeStatus(node);
  const connected = view.graph.getConnectedEdges(node) || [];
  panel.innerHTML = `<div class="inspector-header"><span>${editor.mode === 'edit' ? '节点属性' : '节点详情'}</span>${button('deselect', '关闭详情', 'X')}</div><div class="detail-identity"><span class="detail-device-icon kind-${data.kind}">${icon(def.icon, 28)}</span><h3>${esc(data.title)}</h3><span class="type-caption">${esc(def.model)}</span><span class="status-pill ${status}" id="detail-status"><i></i>${esc(runtimeLabel(node))}</span><p class="runtime-received" id="detail-received" data-received-label></p></div>${editor.mode === 'edit' ? `<div class="node-lock-status">${icon(data.locked ? 'LockKeyhole' : 'Move', 14)}<span>${data.locked ? '位置已锁定' : groupOf(snapshot(), node.id)?.locked ? '所属区域已锁定' : '位置可编辑'}</span><button data-action="toggle-node-lock">${data.locked ? '解锁' : '锁定'}</button></div>` : ''}${editor.mode === 'edit' ? `${renderNodeEditor(node, data)}<button class="button danger inspector-bottom-button" data-action="delete">${icon('Trash2', 15)}删除节点及连线</button>` : `${data.childTopologyId ? `<div class="detail-section"><button class="button full-width" data-action="open-child-topology">${icon('ExternalLink', 14)}打开子拓扑</button></div>` : ''}${metricDetails(def, (key) => status === 'offline' ? '—' : metricValue(node, key), dataModeLabel())}${renderDevicePorts(node)}<div class="detail-section"><h4>节点信息</h4><div class="detail-info"><div><span>业务对象 ID</span><strong>${esc(data.deviceId)}</strong></div><div><span>管理地址</span><strong>${esc(data.address || '未配置')}</strong></div><div><span>关联链路</span><strong>${connected.length} 条</strong></div></div></div><div class="detail-section"><h4>连接关系</h4><div class="connection-list">${connected.map((edge) => { const other = view.graph.getCellById(edge.getSourceCellId() === node.id ? edge.getTargetCellId() : edge.getSourceCellId()); return `<button data-select-cell="${esc(edge.id)}"><span style="background:${linkTypes[(edge.getData()?.kind || 'ethernet') as LinkKind].color}"></span>${esc(other?.getData<DeviceData>()?.title || '未连接')}${icon('ChevronRight', 13)}</button>`; }).join('') || '<p class="muted">暂无连接</p>'}</div></div>`}`;
  const badge = document.querySelector<HTMLElement>('#detail-status');
  if (badge) updateStatusBadge(badge, status, runtimePending(node), runtimeLabel(node), runtimeFreshness(node).phase);
  const received = document.querySelector<HTMLElement>('#detail-received'); if (received) updateEditorReceivedState(received, runtimeFreshness(node));
  updateTrend();
}

export function renderBindingControls(data: DeviceData) {
  return propertySection('binding', '数据绑定 <span>用于独立展示</span>', bindingForm(data, devices[data.kind]), false, 'binding-fields');
}

export function preserveInspectorDraft() {
  const cells = selectedCells(), id = cells.length === 1 ? cells[0].id : null;
  // Lock and layer commands are independent of applying properties. Keep live sections so
  // pending text, checkboxes and newly added binding rows survive the redraw.
  const sections = cells.length === 1 && isDeviceNode(cells[0])
    ? [...$('#inspector').querySelectorAll<HTMLElement>('[data-property-section]')] : [];
  const diagramFields = cells.length === 1 && diagramOf(cells[0])
    ? [...$('#inspector').querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input,textarea')].map(field => ({ id: field.id, name: field.name, value: field.value, checked: field instanceof HTMLInputElement && field.checked })) : [];
  return () => {
    if (!id || editor.selected?.id !== id) return;
    for (const section of sections) {
      const replacement = $('#inspector').querySelector(`[data-property-section="${section.dataset.propertySection}"]`);
      replacement?.replaceWith(section);
    }
    for (const draft of diagramFields) {
      const field = [...$('#inspector').querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input,textarea')]
        .find(input => draft.id ? input.id === draft.id : input.name === draft.name && input.value === draft.value);
      if (field) { field.value = draft.value; if (field instanceof HTMLInputElement) field.checked = draft.checked; }
    }
  };
}

export function installInspector() {
  document.addEventListener('input', updateCablePreview);
  document.addEventListener('change', updateCablePreview);
}
