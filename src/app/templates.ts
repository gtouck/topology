// 节点模板编辑与管理。
import { type NodeTemplate, newId } from '../document';
import { downloadBlob } from '../exports';
import { escapeHtml as esc } from '../icons';
import { duplicateTemplate, importTemplate, templateFile } from '../template-commands';
import { TemplateEditor } from '../template-editor';
import { portSides } from '../topology';
import { captureDocument, snapshot } from './canvas';
import { $, showModal } from './dom';
import { editor, ui } from './state';

export function showTemplateEditor(template?: NodeTemplate) {
  if (editor.mode !== 'edit') return;
  const initial: NodeTemplate = template || { id: newId('custom'), version: 1, label: '', en: 'CUSTOM', model: '', icon: 'Cpu', metrics: [], ports: Object.entries(portSides).map(([side, label]) => ({ id: side, label, side: side as keyof typeof portSides, kind: 'logical' })) };
  const nodes = snapshot().nodes.filter(n => n.data.kind === initial.id);
  const inherited = new Set(nodes.filter(n => n.data.ports === undefined).map(n => n.id));
  const connected = new Set(snapshot().edges.flatMap(e => [e.source, e.target]).filter(e => inherited.has(e.cell)).map(e => e.port));
  showModal(template ? '编辑节点模板' : '新建节点模板', '', { action: 'create-template' });
  $('#modal').classList.add('template-modal');
  ui.templateEditor = new TemplateEditor($('#modal-content'), initial, nodes.length, connected);
}

export function showTemplateManager() {
  if (editor.mode !== 'edit') return;
  const document = captureDocument();
  showModal('管理节点模板', `<div class="template-manager-actions"><button class="button primary" data-action="new-template">新建模板</button><button class="button" data-action="import-template">导入模板文件</button><input hidden type="file" accept=".json,application/json" id="template-import-file"/></div><p class="modal-description">修改会同步当前图的引用节点；复制或导入生成独立模板，不替换原模板。导出文件可在其他拓扑中导入。</p><p id="template-import-error" class="template-import-error" role="alert"></p>${document.templates.map(t => `<div class="template-manager-row"><span><strong>${esc(t.label)}</strong><small>${esc(t.id)} · ${document.topology.nodes.filter(n => n.data.kind === t.id).length} 个节点 · ${t.metrics.length} 个参数</small></span><button class="button" data-template-command="edit" data-template-id="${esc(t.id)}">编辑</button><button class="button" data-template-command="copy" data-template-id="${esc(t.id)}">复制</button><button class="button" data-template-command="export" data-template-id="${esc(t.id)}">导出</button></div>`).join('')}`);
  $('#modal').classList.add('template-modal');
  $<HTMLInputElement>('#template-import-file').onchange = async event => {
    const input = event.target as HTMLInputElement, file = input.files?.[0]; if (!file) return;
    try {
      if (file.size > 512 * 1024) throw new Error('模板文件不能超过 512 KB');
      const template = importTemplate(JSON.parse(await file.text()), captureDocument().templates);
      showTemplateEditor(template);
    } catch (error) { $('#template-import-error').textContent = error instanceof Error ? error.message : '模板文件不合法'; }
    finally { input.value = ''; }
  };
}

export function handleTemplateCommand(target: HTMLElement) {
  const button = target.closest<HTMLElement>('[data-template-command]'); if (!button || editor.mode !== 'edit') return false;
  const template = captureDocument().templates.find(t => t.id === button.dataset.templateId); if (!template) return true;
  if (button.dataset.templateCommand === 'edit') showTemplateEditor(template);
  if (button.dataset.templateCommand === 'copy') showTemplateEditor(duplicateTemplate(template));
  if (button.dataset.templateCommand === 'export') downloadBlob(new Blob([JSON.stringify(templateFile(template), null, 2)], { type: 'application/json' }), `${template.id}.template.json`);
  return true;
}
