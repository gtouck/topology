// 供宿主集成和浏览器验证使用的稳定接口 window.stationPrototype。
import type { Graph } from '@antv/x6';
import type { EditorDataMode } from '../editor-telemetry';
import { type LinkStatus, parseLinkData } from '../link-state';
import { type DeviceData, type DeviceStatus, devices } from '../topology';
import { searchTopology } from '../topology-navigation';
import { captureDocument, deviceNodes, snapshot } from './canvas';
import { renderInspector } from './inspector';
import { renderSidebar } from './mode';
import { configureFreshness, getDataStatus, resetOutage, runtimeStatus, setConnectionState, setDataMode, syncDataControls, updateRuntime } from './runtime';
import { editor, linkFreshness, runtime, telemetry, view } from './state';

// A stable interface for integration and browser verification; telemetry never changes layout.
declare global { interface Window { stationPrototype: { graph: Graph; snapshot: typeof snapshot; setDataMode: typeof setDataMode; getDataMode: () => EditorDataMode; search: (query: string) => ReturnType<typeof searchTopology>; focus: (id: string, related?: boolean) => boolean; configureFreshness: typeof configureFreshness; setConnectionState: typeof setConnectionState; getDataStatus: typeof getDataStatus; updateTelemetry: (deviceId: string, metrics: Record<string, number>, status?: DeviceStatus) => number; updateLinkTelemetry: (linkId: string, status: LinkStatus, active?: boolean) => number } } }

export function installTestHook() {
  window.stationPrototype = {
    graph: view.graph, snapshot, search: query => searchTopology(captureDocument(), query), focus: (id, related = false) => view.navigation?.focus(id, related) ?? false, setDataMode, configureFreshness, setConnectionState, getDataStatus, getDataMode: () => telemetry.mode,
    updateLinkTelemetry(linkId, status, active) {
      const checked = parseLinkData({ [linkId]: { status, ...(active === undefined ? {} : { active }) } });
      const edge = view.graph.getCellById(linkId);
      if (!edge?.isEdge()) return 0;
      const changed = telemetry.setMode('external');
      if (changed) { runtime.paused = false; runtime.linkData = {}; linkFreshness.clear(); resetOutage(); }
      runtime.linkData = { ...runtime.linkData, ...checked }; linkFreshness.receive([linkId]);
      runtime.lastUpdate = new Date(); updateRuntime(); syncDataControls();
      if (changed) { renderSidebar(); if (editor.mode === 'monitor') renderInspector(); }
      return 1;
    },
    updateTelemetry(deviceId, metrics, status) {
      const nodes = deviceNodes().filter((n) => n.getData<DeviceData>().deviceId === deviceId);
      const previousMode = telemetry.mode;
      const count = telemetry.update(nodes.map((node) => node.id), metrics, status);
      if (!count) return 0;
      if (previousMode !== telemetry.mode) { runtime.paused = false; runtime.linkData = {}; linkFreshness.clear(); resetOutage(); }
      nodes.forEach((node) => telemetry.recordHistory(node.id, devices[node.getData<DeviceData>().kind].metrics[0]?.key, runtimeStatus(node)));
      runtime.lastUpdate = new Date(); updateRuntime(); syncDataControls();
      if (previousMode !== telemetry.mode) { renderSidebar(); if (editor.mode === 'monitor') renderInspector(); }
      return count;
    },
  };
}
