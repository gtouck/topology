// DOM 查询、按钮片段、提示与通用弹窗。
import { escapeHtml as esc, icon } from '../icons';
import { ui } from './state';

export const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

export const time = (date: Date) => date.toLocaleTimeString('zh-CN', { hour12: false });

export const button = (action: string, title: string, glyph: Parameters<typeof icon>[0], text = '', cls = '') =>
  `<button type="button" data-action="${action}" title="${title}" aria-label="${title}" class="${text ? 'button' : 'icon-button'} ${cls}">${icon(glyph)}${text ? `<span>${text}</span>` : ''}</button>`;

export function toast(message: string, error = false) {
  clearTimeout(ui.toastTimer); const el = $('#toast');
  el.innerHTML = `${icon(error ? 'CircleAlert' : 'CircleCheck', 18)}<span>${esc(message)}</span>`;
  el.classList.toggle('error', error); el.hidden = false;
  ui.toastTimer = setTimeout(() => { el.hidden = true; }, 3500);
}

export type ModalConfirmation = { action: string; danger?: boolean; documentId?: string };

export function showModal(title: string, content: string, confirmation?: ModalConfirmation) {
  ui.portEditor = null; ui.portEditorNode = null; ui.templateEditor = null;
  const root = $('#modal-content'); root.onclick = null; root.oninput = null; root.onchange = null;
  $('#modal').classList.remove('port-config-modal', 'library-modal', 'template-modal', 'publication-modal', 'help-modal');
  $('.modal-footer').innerHTML = confirmation
    ? `<button type="button" class="button" data-action="close-modal">取消</button><button type="button" class="button ${confirmation.danger ? 'danger' : 'primary'}" ${confirmation.documentId !== undefined ? `data-document-action="${esc(confirmation.action)}" data-document-id="${esc(confirmation.documentId)}"` : `data-action="${esc(confirmation.action)}"`}>确定</button>`
    : '<button type="button" class="button" data-action="close-modal">关闭</button>';
  $('#modal-title').textContent = title; $('#modal-content').innerHTML = content;
  const dialog = $<HTMLDialogElement>('#modal'); if (!dialog.open) dialog.showModal();
}

export function installModal() {
  $<HTMLDialogElement>('#modal').addEventListener('close', () => {
    ui.portEditor = null; ui.portEditorNode = null; ui.templateEditor = null;
    const root = $('#modal-content'); root.onclick = null; root.oninput = null; root.onchange = null;
  });
}
