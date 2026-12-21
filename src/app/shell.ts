// 工作台外壳模板与侧栏/属性栏布局。
import { version } from '../../package.json';
import { icon } from '../icons';
import { alignmentLabels } from '../layout-commands';
import { hasServerStorage } from '../server-connection';
import { type LinkKind, linkTypes } from '../topology';
import { WorkbenchLayout } from '../workbench-layout';
import { $, button, toast } from './dom';
import { serverMode, view } from './state';

export function renderShell() {
  $('#app').innerHTML = `
    <aside class="sidebar" id="sidebar" aria-label="节点库与导航">
      <button class="icon-button drawer-close" data-action="close-sidebar" aria-label="关闭节点库">${icon('X')}</button>
      <a class="brand" href="/" aria-label="Topology 首页"><span class="brand-mark">${icon('Network', 25)}</span><span>topology<span class="brand-dot">.</span><small>拓扑制作工作台</small></span></a>
      <div class="workspace-label">WORKSPACE <span>01</span></div>
      <button class="station-picker" data-action="library" title="打开拓扑"><span class="station-avatar">${icon('Network', 17)}</span><span><strong>当前拓扑</strong><small>${serverMode ? '服务器' : '此浏览器'}</small></span>${icon('ChevronDown', 14)}</button>
      <div class="nav-label">工作空间</div><button class="nav-item" data-action="library" aria-label="打开拓扑" title="打开拓扑">${icon('Layers')}<span>打开拓扑</span><span class="nav-shortcut" id="library-count">1</span></button>
      <nav>
        <button class="nav-item active" data-action="monitor" aria-label="拓扑查看" title="拓扑查看">${icon('LayoutDashboard')}<span>拓扑查看</span><span class="nav-dot"></span></button>
        <button class="nav-item" data-action="edit" aria-label="拓扑编辑" title="拓扑编辑">${icon('Cable')}<span>拓扑编辑</span><span class="nav-shortcut">E</span></button>
      </nav>
      <div class="sidebar-divider"></div>
      <div id="sidebar-content"></div>
      <div class="sidebar-bottom"><button class="nav-item" data-action="help" title="使用指南">${icon('HelpCircle')}<span>使用指南</span>${icon('ArrowUpRight', 14)}</button><small class="workbench-version" title="工作台版本 v${version}">v${version}</small></div>
    </aside>
    <div id="sidebar-resizer" class="panel-resizer sidebar-resizer" role="separator" tabindex="0" aria-label="调整节点库宽度" aria-orientation="vertical" aria-controls="sidebar" aria-valuemin="180" aria-valuemax="320" aria-valuenow="208" title="拖动调宽；方向键微调；双击恢复默认"></div>
    <button id="sidebar-backdrop" class="sidebar-backdrop" aria-label="关闭节点库" hidden></button>
    <div class="workspace">
      <header class="topbar"><div class="topbar-navigation"><button class="icon-button" data-action="toggle-sidebar" aria-controls="sidebar" aria-expanded="true" title="收起节点库" aria-label="收起节点库">${icon('PanelLeft')}</button><span id="navigation-trail" class="navigation-trail" hidden><button class="button" data-action="navigation-back" title="\u8fd4\u56de\u4e0a\u7ea7\u62d3\u6251">‹ <span id="navigation-parent"></span></button></span><div class="breadcrumb"><span>${serverMode ? '服务器' : '此浏览器'}</span>${icon('ChevronRight', 14)}<h1 id="page-title"><span id="crumb-document">当前拓扑</span></h1>${icon('ChevronRight', 14)}<strong id="crumb-mode">拓扑查看</strong></div></div><div class="heading-actions"><button class="button" data-action="library">${icon('Layers', 15)}打开拓扑</button><div class="mode-switch" role="group" aria-label="界面模式"><button data-action="monitor" class="active">${icon('Activity', 16)}查看</button><button data-action="edit">${icon('PencilRuler', 16)}编辑</button></div><button class="button primary" data-action="save">${icon('Save', 16)}<span>${serverMode ? '保存到服务器' : '保存到本机文件'}</span></button></div><div class="topbar-right">${serverMode ? button('restore-server', '从服务器恢复当前拓扑', 'RotateCcw', '从服务器恢复') : ''}${button('help', '使用指南', 'HelpCircle')}</div></header>
      <main>

        <section class="topology-panel" aria-label="拓扑画布">
          <div class="canvas-command-bar">
            <div class="panel-heading"><div class="panel-title"><span class="panel-symbol">${icon('Network', 18)}</span><h2>拓扑画布</h2><span class="tag">通用拓扑</span></div><div class="workspace-summary" aria-label="拓扑计数"><span><strong id="stat-total">0</strong> 节点</span><span><strong id="stat-links">0</strong> 链路</span></div><div class="panel-heading-actions">
              <div class="canvas-action-group" role="group" aria-label="草稿"><span id="save-status" class="save-status">${icon('Check', 13)}示例布局</span>${button('draft-history', '草稿与历史', 'Clock3')}</div>
              <div class="canvas-action-group" role="group" aria-label="文件">${serverMode ? button('save-file', '保存到本机文件', 'Download', '保存到本机文件') : ''}${!serverMode && hasServerStorage() ? button('copy-to-server', '将当前拓扑另存到服务器', 'Upload', '另存到服务器') : ''}${button('export-options', '导出拓扑', 'Upload', '导出')}</div>
              <div class="canvas-action-group" role="group" aria-label="版本与展示">${button('publication', '发布与版本', 'Layers', '发布与版本')}<span id="publication-label" class="publication-label"></span>${button('viewer', '在独立展示页打开', 'ExternalLink')}</div>
            </div></div>
            <div class="canvas-toolbar"><div class="toolbar-right"><span class="live-label" id="live-label"><i></i>模拟实时</span><span class="toolbar-separator"></span><select id="data-mode" aria-label="数据模式"><option value="simulation">模拟数据</option><option value="external">宿主数据</option></select>${button('data-settings', '数据接入设置', 'Settings')}${button('pause', '暂停模拟数据', 'Pause')}${button('outage', '模拟节点离线', 'Unplug', '离线演示', 'subtle')}</div>${button('fullscreen', '全屏查看', 'Maximize')}</div>
          </div>
          <div id="draft-notice" class="draft-notice" hidden><span id="draft-message" role="status"></span><button class="button" data-action="retry-draft">重试保存草稿</button><button class="button" data-action="export-current-backup">导出当前图</button><button class="button" data-action="storage-reload">重新读取</button></div>
          <div id="server-pending-notice" class="server-pending-notice" hidden><span id="server-pending-message"></span><button class="button" data-action="server-storage">查看恢复副本</button></div>
          <div class="selection-toolbar" id="edit-tools" hidden><div class="canvas-tool-switch" role="group" aria-label="画布工具">${button('tool-select', '拖动空白处框选节点', 'MousePointer2', '框选')}${button('tool-pan', '拖动空白处平移画布，Shift 拖动可框选', 'Hand', '平移')}</div><span class="toolbar-separator"></span>${button('undo', '撤销 Ctrl / ⌘ Z', 'Undo2')}${button('redo', '重做 Ctrl / ⌘ Shift Z', 'Redo2')}<span class="toolbar-separator"></span>${button('select-all', '全选图形对象 Ctrl / ⌘ A', 'Scan')}${button('copy', '复制节点及内部连线 Ctrl / ⌘ C', 'Copy')}${button('paste', '粘贴 Ctrl / ⌘ V', 'ClipboardPaste')}${button('duplicate', '复制副本 Ctrl / ⌘ D', 'CopyPlus')}${button('delete', '删除选中对象 Delete', 'Trash2')}<span class="toolbar-separator"></span><select id="align-command" aria-label="节点对齐" title="以首个锁定节点为参照；无锁定节点时以选区边界为参照"><option value="">对齐</option>${Object.entries(alignmentLabels).map(([key, label]) => `<option value="${key}">${label}</option>`).join('')}</select><select id="distribute-command" aria-label="节点分布" title="分布只处理未锁定节点"><option value="">分布</option><option value="horizontal">水平等距</option><option value="vertical">垂直等距</option><option value="gap">指定间距…</option></select>${button('lock-selected', '锁定位置，移动和批量删除会跳过', 'LockKeyhole')}${button('unlock-selected', '解锁所选节点', 'LockKeyholeOpen')}<span class="toolbar-separator"></span>${button('add-group', '将所选节点组成区域；无选择时创建空区域', 'Layers', '分组')}${button('add-note', '添加文字注释', 'PencilRuler', '注释')}${button('add-legend', '添加链路和状态图例', 'Info', '图例')}<select id="layer-command" aria-label="图形层次"><option value="">层次</option><option value="front">置顶</option><option value="back">置底</option></select><span id="selection-count">未选择</span><span class="selection-hint">Ctrl / ⌘ / Shift 点选 · 方向键移动</span></div>
          <div class="canvas-layout"><div class="canvas-wrap" id="canvas-wrap"><div class="link-filters" role="group" aria-label="链路图例与筛选">${(Object.entries(linkTypes) as [LinkKind, typeof linkTypes[LinkKind]][]).map(([kind, def]) => `<button data-filter="${kind}" class="filter-chip active" aria-pressed="true"><span style="--link-color:${def.color}"></span>${def.label}</button>`).join('')}</div><div class="canvas-watermark">当前拓扑</div><div id="graph" tabindex="0" aria-label="拓扑画布"></div><div class="canvas-empty" id="canvas-empty" hidden>${icon('Network', 32)}<strong>添加第一个节点</strong><p>展开节点库，点击模板或将其拖入画布。</p></div><div class="canvas-mode" id="canvas-mode">${icon('LockKeyhole', 13)}查看模式 · 布局已锁定</div><div class="canvas-controls">${button('zoom-out', '缩小', 'Minus')}<span id="zoom-label">100%</span>${button('zoom-in', '放大', 'Plus')}<span class="toolbar-separator"></span>${button('fit', '适应画布', 'Scan')}</div></div><div id="inspector-resizer" class="panel-resizer inspector-resizer" role="separator" tabindex="0" aria-label="调整属性栏宽度" aria-orientation="vertical" aria-controls="inspector" aria-valuemin="240" aria-valuemax="420" aria-valuenow="280" title="拖动调宽；方向键微调；双击恢复默认"></div><aside id="inspector" class="inspector" aria-label="节点与链路属性"></aside><button class="inspector-toggle icon-button" data-action="toggle-inspector" aria-controls="inspector" aria-expanded="true" title="收起属性栏" aria-label="收起属性栏">${icon('PanelRight')}</button></div>
          <div class="panel-footer"><span><span class="tiny-dot" id="footer-dot"></span><span id="footer-mode">查看模式</span><span class="footer-divider">/</span><span id="footer-hint">点击节点查看参数 · 滚轮缩放 · 拖动画布平移</span></span><span id="update-time">数据更新 --:--:--</span></div>
        </section>
      </main>
    </div>
    <input type="file" id="import-file" accept=".json,application/json" hidden />
    <dialog id="modal" aria-labelledby="modal-title"><div class="modal-heading"><h2 id="modal-title"></h2></div><div id="modal-content"></div><div class="modal-footer"><button type="button" class="button" data-action="close-modal">关闭</button></div></dialog>
    <div class="toast" id="toast" role="status" hidden></div>
    <div id="canvas-context-menu" class="canvas-context-menu" role="menu" aria-label="画布菜单" hidden></div>
  `;
}

export function installWorkbench() {
  view.workbench = new WorkbenchLayout(() => toast('界面偏好无法保存，本次调整仍有效；拓扑存档不受影响', true));
  $('#inspector').addEventListener('toggle', event => {
    if (event.target instanceof HTMLDetailsElement && $('#inspector').contains(event.target)) view.workbench.rememberSection(event.target);
  }, true);
}
