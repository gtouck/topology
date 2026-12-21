// 制作工作台的可变状态。按职责分组，其他模块只通过这些对象读写，不再新增模块级可变变量。
import type { Cell, Graph, Node, Transform } from '@antv/x6';
import type { GraphNavigation } from '../graph-navigation';
import type { WorkbenchLayout } from '../workbench-layout';
import type { TopologyDocument } from '../document';
import type { TopologyLibrary } from '../library';
import type { WorkspaceAccess } from '../workspace-client';
import type { ServerRecovery } from '../server-recovery';
import type { TopologyClipboard } from '../editor-commands';
import type { LinkStatus, LinkTelemetryData } from '../link-state';
import type { PortEditor } from '../port-editor';
import type { TemplateEditor } from '../template-editor';
import type { LibrarySort } from '../library-presentation';
import type { LinkKind, Snapshot } from '../topology';
import { EditorHistory } from '../editor-history';
import { EditorTelemetry } from '../editor-telemetry';
import { FreshnessTracker } from '../data-freshness';
import { isServerMode } from '../server-connection';

/** 由入口依次安装，导入模块时不创建 DOM 或 X6 实例。 */
const instances: { graph?: Graph; transform?: Transform; workbench?: WorkbenchLayout } = {};
export const view = {
  get graph() {
    if (!instances.graph) throw new Error('画布尚未初始化');
    return instances.graph;
  },
  set graph(graph: Graph) { instances.graph = graph; },
  get transform() {
    if (!instances.transform) throw new Error('变换插件尚未初始化');
    return instances.transform;
  },
  set transform(transform: Transform) { instances.transform = transform; },
  get workbench() {
    if (!instances.workbench) throw new Error('工作台布局尚未初始化');
    return instances.workbench;
  },
  set workbench(workbench: WorkbenchLayout) { instances.workbench = workbench; },
  navigation: undefined as GraphNavigation | undefined,
};

export type Mode = 'monitor' | 'edit';
export type DragSession = { nodeId: string; ids: Set<string>; before: Snapshot; x: number; y: number; skipped: number };
export type NavigationEntry = { id: string; zoom: number; translation: { tx: number; ty: number }; selected: string | null };

/** 编辑会话：模式、选择、画布工具、拖动与走线合并、剪贴板。 */
export const editor = {
  mode: 'monitor' as Mode,
  selected: null as Cell | null,
  canvasTool: 'pan' as 'select' | 'pan',
  clipboard: null as TopologyClipboard | null,
  pasteCount: 0,
  /** 正在把文档载入画布，期间不记录撤销。 */
  loading: false,
  dragSession: null as DragSession | null,
  applyingDrag: false,
  edgeEditing: false,
  resizeBefore: null as TopologyDocument | null,
  recordTimer: undefined as ReturnType<typeof setTimeout> | undefined,
  layerOrder: undefined as string[] | undefined,
  elementsPresent: false,
  focusedIds: null as Set<string> | null,
  contextPoint: null as { x: number; y: number } | null,
  legendEdgesKey: '',
  fitFrame: 0,
};
/** 走线工具嵌套批次计数，同一次拖动合并为一步撤销。 */
export const edgeEditBatches = new Map<string, number>();
export const editorHistory = new EditorHistory();
/** 当前显示的链路类型。 */
export const filters = new Set<LinkKind>(['rf', 'if', 'ethernet', 'logical']);
/** 子拓扑进入路径，用于返回上级。 */
export const navigationTrail: NavigationEntry[] = [];

/** 存储同步：拓扑库、当前文档、保存计时与错误。 */
export const storage = {
  library: undefined as unknown as TopologyLibrary,
  activeDocument: undefined as unknown as TopologyDocument,
  workspace: undefined as WorkspaceAccess | undefined,
  recoveryCopies: undefined as ServerRecovery | undefined,
  pendingSaves: 0,
  restoring: false,
  pendingServerCopy: undefined as { sourceId: string; targetId: string } | undefined,
  /** 存储操作进行中，暂停其他操作和快捷键。 */
  busy: false,
  draftSaveTimer: undefined as ReturnType<typeof setTimeout> | undefined,
  draftSignature: '',
  savedSignature: '',
  error: '',
  conflict: false,
  reloadRequested: false,
};
export const serverMode = isServerMode();

/** 运行数据与演示：与文档、撤销历史分离。 */
export const runtime = {
  paused: false,
  outage: false,
  outageNodeId: null as string | null,
  linkData: {} as LinkTelemetryData,
  tick: 0,
  lastUpdate: new Date(),
  freshnessTimer: undefined as ReturnType<typeof setTimeout> | undefined,
};
export const linkDemonstration = new Map<string, { status: LinkStatus }>();
export const telemetry = new EditorTelemetry();
export const linkFreshness = new FreshnessTracker();

/** 弹窗与面板的临时状态。 */
export const ui = {
  toastTimer: undefined as ReturnType<typeof setTimeout> | undefined,
  portEditor: null as PortEditor | null,
  portEditorNode: null as Node | null,
  templateEditor: null as TemplateEditor | null,
  libraryQuery: '',
  libraryCategory: '',
  librarySort: 'modified' as LibrarySort,
  exporting: false,
};
