import {
  createElement, Activity, SatelliteDish, Cpu, Server, Router, Network, Zap, RadioTower, BatteryCharging, BrickWall,
  LayoutDashboard, Cable, ChevronDown, ArrowUpRight, Search, Bell, Settings,
  HelpCircle, Plus, Minus, Maximize, Scan, MousePointer2, Hand, Undo2, Redo2,
  Save, Download, Upload, Trash2, X, Check, RefreshCw, Pause, Play, LockKeyhole,
  PencilRuler, CircleAlert, ChevronRight, CircleCheck, Clock3, Unplug, Info,
  Layers, SlidersHorizontal, RotateCcw, Radio, Move, ExternalLink, Copy, ClipboardPaste, CopyPlus, LockKeyholeOpen, PanelLeft, PanelRight,
} from 'lucide';

// 自绘设备沿用内置图标的画框和描边，供画布和矢量导出共用。
function deviceGlyph(path: string): typeof Server {
  return ['svg', Server[1], [['path', { d: path }]]];
}
const RfModule = deviceGlyph('M4 5h16v14H4z M1 10h3m-3 4h3m16-4h3m-3 4h3 M7 12q2.5-8 5 0t5 0');
const PowerStrip = deviceGlyph('M4 3h16v18H4z M8 7v3m3-3v3m4-3h1 M8 14v3m3-3v3m4-3h1');
const NetworkSwitch = deviceGlyph('M2 8h20v10H2z M5 12v2h2v-2m3 0v2h2v-2m3 0v2h2v-2 M19 10h.1');

const icons = {
  RadioTower, RfModule, PowerStrip, BatteryCharging, NetworkSwitch, BrickWall,
  Activity, SatelliteDish, Cpu, Server, Router, Network, Zap, LayoutDashboard,
  Cable, ChevronDown, ArrowUpRight, Search, Bell, Settings, HelpCircle, Plus,
  Minus, Maximize, Scan, MousePointer2, Hand, Undo2, Redo2, Save, Download,
  Upload, Trash2, X, Check, RefreshCw, Pause, Play, LockKeyhole, PencilRuler,
  CircleAlert, ChevronRight, CircleCheck, Clock3, Unplug, Info, Layers,
  SlidersHorizontal, RotateCcw, Radio, Move, ExternalLink, Copy, ClipboardPaste, CopyPlus, LockKeyholeOpen, PanelLeft, PanelRight,
};
export const iconNames = [
  'Activity', 'SatelliteDish', 'Cpu', 'Server', 'Router', 'Network', 'Zap', 'LayoutDashboard',
  'Cable', 'ChevronDown', 'ArrowUpRight', 'Search', 'Bell', 'Settings', 'HelpCircle', 'Plus',
  'Minus', 'Maximize', 'Scan', 'MousePointer2', 'Hand', 'Undo2', 'Redo2', 'Save', 'Download',
  'Upload', 'Trash2', 'X', 'Check', 'RefreshCw', 'Pause', 'Play', 'LockKeyhole', 'PencilRuler',
  'CircleAlert', 'ChevronRight', 'CircleCheck', 'Clock3', 'Unplug', 'Info', 'Layers',
  'SlidersHorizontal', 'RotateCcw', 'Radio', 'Move', 'ExternalLink',
  'RadioTower', 'RfModule', 'PowerStrip', 'BatteryCharging', 'NetworkSwitch', 'BrickWall',
] as const;
export type IconName = typeof iconNames[number];
type UiIconName = IconName | 'Copy' | 'ClipboardPaste' | 'CopyPlus' | 'LockKeyholeOpen' | 'PanelLeft' | 'PanelRight';
export function icon(name: UiIconName, size = 18) {
  const svg = createElement(icons[name]);
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('aria-hidden', 'true');
  return svg.outerHTML;
}

/** SVG export must also work without a browser DOM. Only serializes built-in icons. */
export function vectorIcon(name: IconName, size = 19) {
  const [, attributes, children] = icons[name];
  const attrs = (value: Record<string, unknown>) => Object.entries(value).map(([key, val]) => ` ${key}="${escapeHtml(val)}"`).join('');
  return `<svg${attrs({ ...attributes, width: size, height: size, 'stroke-width': 1.7 })}>${(children || []).map(([tag, value]) => `<${tag}${attrs(value)}/>`).join('')}</svg>`;
}

export function escapeHtml(value: unknown) {
  return String(value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]!);
}
