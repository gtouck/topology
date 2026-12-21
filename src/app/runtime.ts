// 运行数据：模拟与宿主数据、新鲜度、离线演示与参数刷新。
import type { Edge, Node } from '@antv/x6';
import { type ConnectionState, type FreshnessOptions, type FreshnessState, type RuntimeDataStatus, freshnessLabel, isExpired, isUnavailable, parseFreshness } from '../data-freshness';
import { metricValueHtml } from '../device-details';
import { isDeviceNode } from '../diagram-rendering';
import { type EditorDataMode, formatMetricValue } from '../editor-telemetry';
import type { ExportState } from '../export-svg';
import { icon } from '../icons';
import { type LinkTelemetryData, type ResolvedLinkState, linkStateLabel, resolveLinkState } from '../link-state';
import { updateNodeStatus, updateReceivedState, updateStatusBadge } from '../node-status-ui';
import { type DeviceData, type DeviceStatus, devices, statusLabels } from '../topology';
import { deviceNodes, renderCable, updateCounts } from './canvas';
import { $, time } from './dom';
import { renderInspector } from './inspector';
import { renderSidebar } from './mode';
import { editor, linkDemonstration, linkFreshness, runtime, storage, telemetry, view } from './state';

export const values = telemetry.values;

export const runtimeStatuses = telemetry.statuses;

export const historyValues = telemetry.history;

export function runtimeFreshness(node: Node): FreshnessState { return telemetry.mode === 'external' ? telemetry.freshness.state(node.id) : { phase: 'snapshot', receivedAt: runtime.lastUpdate.getTime() }; }

export function updateEditorReceivedState(element: HTMLElement | SVGElement, state: FreshnessState) {
  updateReceivedState(element, state);
  if (telemetry.mode === 'simulation') {
    const label = `模拟采样 · ${time(runtime.lastUpdate)}`;
    element.setAttribute('title', label);
    if (element instanceof HTMLElement && element.matches('[data-received-label]')) element.textContent = label;
  }
}

export function runtimePending(node: Node) { return telemetry.mode === 'external' && runtimeFreshness(node).phase === 'waiting'; }

export function runtimeStatus(node: Node): DeviceStatus {
  if (runtimePending(node)) return 'offline';
  return runtime.outage && node.id === runtime.outageNodeId ? 'offline' : (runtimeStatuses.get(node.id) || node.getData<DeviceData>().status || 'normal');
}

export function runtimeLabel(node: Node) {
  if (telemetry.mode === 'external' && isUnavailable(runtimeFreshness(node))) return freshnessLabel(runtimeFreshness(node));
  const status = runtimeStatus(node);
  return telemetry.mode === 'simulation' && status === 'warning' && node.getData<DeviceData>().kind === 'amplifier' ? '温度偏高 · 请关注' : statusLabels[status];
}

export function dataModeLabel() { return telemetry.mode === 'external' ? '宿主数据' : '模拟数据'; }

export function metricValue(node: Node, key: string) {
  const def = devices[node.getData<DeviceData>().kind].metrics.find((m) => m.key === key)!;
  if (!def || (telemetry.mode === 'external' && isUnavailable(runtimeFreshness(node)))) return '—';
  const value = values.get(node.id)?.[key] ?? (telemetry.mode === 'simulation' ? def.base : undefined);
  return formatMetricValue(value, def);
}

export function runtimeLinkState(edge: Edge) {
  const endpoints = [edge.getSourceCell(), edge.getTargetCell()].filter(isDeviceNode).map(node => ({ status: runtimeStatus(node), pending: runtimePending(node), stale: isExpired(runtimeFreshness(node)) }));
  const live = telemetry.mode === 'external' ? Object.hasOwn(runtime.linkData, edge.id) ? runtime.linkData[edge.id] : undefined : linkDemonstration.get(edge.id);
  const freshness = telemetry.mode === 'external' ? linkFreshness.state(edge.id) : undefined;
  return resolveLinkState(edge.getData() || {}, endpoints, freshness?.phase === 'waiting' ? undefined : live, telemetry.mode === 'external', freshness?.phase);
}

export function updateLinkBadge(state: ResolvedLinkState) {
  const badge = document.querySelector<HTMLElement>('#edge-runtime-status');
  if (badge) { badge.dataset.linkStatus = state.status; badge.textContent = linkStateLabel(state); }
  const received = document.querySelector<HTMLElement>('#link-received');
  if (received && editor.selected?.isEdge()) updateEditorReceivedState(received, telemetry.mode === 'external' ? linkFreshness.state(editor.selected.id) : { phase: 'snapshot', receivedAt: runtime.lastUpdate.getTime() });
  const demo = document.querySelector<HTMLButtonElement>('[data-action="toggle-link-demo"]');
  if (demo) { demo.disabled = telemetry.mode === 'external' || state.reason === 'endpoint'; demo.textContent = state.status === 'down' ? '模拟链路连通' : '模拟链路断开'; }
}

export function syncDataControls() {
  const external = telemetry.mode === 'external';
  $<HTMLSelectElement>('#data-mode').value = telemetry.mode;
  const pause = $<HTMLButtonElement>('[data-action="pause"]');
  pause.disabled = external;
  pause.innerHTML = icon(runtime.paused ? 'Play' : 'Pause');
  pause.title = runtime.paused ? '继续模拟数据' : '暂停模拟数据';
  pause.setAttribute('aria-label', pause.title);
  $<HTMLButtonElement>('[data-action="outage"]').disabled = external;
  const expired = deviceNodes().filter(node => isExpired(runtimeFreshness(node))).length;
  $('#live-label').innerHTML = `<i></i>${external ? telemetry.freshness.connection === 'disconnected' ? '数据连接中断' : expired ? `数据过期 ${expired}` : values.size ? '宿主数据' : '等待宿主数据' : runtime.paused ? '模拟已暂停' : '模拟实时'}`;
  $('#live-label').classList.toggle('paused', !external && runtime.paused);
}

export function setDataMode(next: EditorDataMode) {
  if (!telemetry.setMode(next)) return;
  runtime.paused = false; runtime.tick = 0; runtime.lastUpdate = new Date(); runtime.linkData = {}; linkFreshness.clear(); resetOutage();
  syncDataControls(); renderSidebar(); updateRuntime(); if (editor.mode === 'monitor') renderInspector();
}

export function configureFreshness(options: FreshnessOptions) {
  const checked = { staleAfterMs: parseFreshness(options) };
  telemetry.freshness.configure(checked); linkFreshness.configure(checked); updateRuntime();
}

export function setConnectionState(state: ConnectionState) {
  if (state !== 'connected' && state !== 'disconnected') throw new Error('数据连接状态不合法');
  setDataMode('external'); telemetry.freshness.setConnection(state); linkFreshness.setConnection(state); updateRuntime();
}

export function getDataStatus(): RuntimeDataStatus {
  return { nodes: Object.fromEntries(deviceNodes().map(node => [node.id, runtimeFreshness(node)])), links: telemetry.mode === 'external' ? linkFreshness.snapshot(view.graph.getEdges().map(edge => edge.id)) : Object.fromEntries(view.graph.getEdges().map(edge => [edge.id, { phase: 'snapshot', receivedAt: runtime.lastUpdate.getTime() }])), connection: telemetry.freshness.connection, staleAfterMs: telemetry.freshness.staleAfterMs, mode: telemetry.mode === 'simulation' ? 'simulation' : 'live' };
}

export function scheduleFreshness() {
  clearTimeout(runtime.freshnessTimer); if (telemetry.mode !== 'external') return;
  const delays = [telemetry.freshness.nextDelay(), linkFreshness.nextDelay()].filter((value): value is number => value !== null);
  if (delays.length) runtime.freshnessTimer = setTimeout(updateRuntime, Math.min(...delays));
}

export function resetOutage() {
  linkDemonstration.clear();
  runtime.outage = false;
  runtime.outageNodeId = null;
  const el = document.querySelector<HTMLElement>('[data-action="outage"]')!;
  el.classList.remove('outage-active');
  el.innerHTML = `${icon('Unplug', 16)}<span>离线演示</span>`;
}

export function updateRuntime() {
  const cards = new Map([...$('#graph').querySelectorAll<HTMLElement>('[data-device-node]')].map(card => [card.dataset.deviceNode, card]));
  deviceNodes().forEach((node, index) => {
    const data = node.getData<DeviceData>();
    const def = devices[data.kind];
    const status = runtimeStatus(node);
    telemetry.sample(node.id, def, status, runtime.tick, index, runtime.paused);
    const card = cards.get(node.id);
    if (card) {
      updateNodeStatus(card, status, runtimePending(node), runtimeLabel(node), runtimeFreshness(node).phase);
      updateEditorReceivedState(card, runtimeFreshness(node));
      card.querySelectorAll<HTMLElement>('[data-metric]').forEach((el) => {
        const m = def.metrics.find((entry) => entry.key === el.dataset.metric)!;
        el.innerHTML = metricValueHtml(status === 'offline' ? '—' : metricValue(node, m.key), m.unit);
      });
    }
    if (editor.selected?.id === node.id) {
      document.querySelectorAll<HTMLElement>('[data-detail-metric]').forEach((el) => { const m = def.metrics.find((entry) => entry.key === el.dataset.detailMetric)!; el.innerHTML = metricValueHtml(status === 'offline' ? '—' : metricValue(node, m.key), m.unit); });
      const badge = document.querySelector<HTMLElement>('#detail-status');
      if (badge) updateStatusBadge(badge, status, runtimePending(node), runtimeLabel(node), runtimeFreshness(node).phase);
      const received = document.querySelector<HTMLElement>('#detail-received'); if (received) updateEditorReceivedState(received, runtimeFreshness(node));
    }
  });
  view.graph.getEdges().forEach((edge) => {
    // Update the full cable material only when appearance or endpoint status changes.
    renderCable(edge);
  });
  updateTrend(); updateCounts();
  scheduleFreshness(); syncDataControls();
  $('#update-time').textContent = telemetry.mode === 'external' && !values.size ? '等待宿主数据' : `${telemetry.mode === 'external' ? '宿主数据更新' : runtime.paused ? '已暂停 · 最后采样' : '数据更新'} ${time(runtime.lastUpdate)}`;
}

export function updateTrend() {
  if (!editor.selected?.isNode() || editor.mode !== 'monitor' || !document.querySelector('#trend-line')) return;
  const node = editor.selected;
  const metric = devices[node.getData<DeviceData>().kind].metrics[0];
  if (!metric) return;
  const history = historyValues.get(node.id) || [];
  if (history.length < 2 || runtimeStatus(node) === 'offline' || (telemetry.mode === 'external' && isUnavailable(runtimeFreshness(node)))) { $('#trend-line').setAttribute('d', ''); $('#trend-area').setAttribute('d', ''); return; }
  const padding = Math.max((Math.max(...history) - Math.min(...history)) * .1, .1);
  const low = Math.min(...history) - padding, high = Math.max(...history) + padding;
  const points = history.map((v, i) => `${i / (history.length - 1) * 210},${44 - (v - low) / (high - low) * 36}`);
  const path = `M${points.join(' L')}`;
  $('#trend-line').setAttribute('d', path);
  $('#trend-area').setAttribute('d', `${path} L210,52 L0,52 Z`);
}

export function captureExportState(): ExportState {
  return Object.fromEntries(deviceNodes().map((node) => {
    const data = node.getData<DeviceData>();
    const status = runtimeStatus(node);
    return [node.id, { status, pending: runtimePending(node), freshness: runtimeFreshness(node).phase, receivedAt: runtimeFreshness(node).receivedAt, values: Object.fromEntries(devices[data.kind].metrics.flatMap((m) => {
      const value = values.get(node.id)?.[m.key] ?? (telemetry.mode === 'simulation' ? m.base : undefined);
      return value === undefined ? [] : [[m.key, value]];
    })), label: runtimeLabel(node) }];
  }));
}

export function captureLinkState(): LinkTelemetryData {
  return Object.fromEntries(view.graph.getEdges().map(edge => { const state = runtimeLinkState(edge); return [edge.id, { status: state.status, ...(state.status === 'up' ? { active: state.active } : {}) }]; }));
}

export function installRuntimeControls() {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && telemetry.mode === 'external') updateRuntime(); });
  $('#data-mode').addEventListener('change', (event) => setDataMode((event.target as HTMLSelectElement).value as EditorDataMode));
}

export function startSimulation() {
  setInterval(() => { if (!storage.activeDocument || runtime.paused || telemetry.mode !== 'simulation') return; runtime.tick++; runtime.lastUpdate = new Date(); updateRuntime(); }, 2000);
}
