// JSON/PNG/SVG/HTML 导出。
import { downloadBlob, exportFilename, graphSvg, standaloneHtml, svgToPng } from '../exports';
import { captureDocument } from './canvas';
import { toast } from './dom';
import { captureExportState, captureLinkState, getDataStatus } from './runtime';
import { ui, view } from './state';

export async function exportTopology(format: 'json' | 'svg' | 'png' | 'html') {
  if (ui.exporting) return;
  ui.exporting = true;
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('.export-format')];
  const status = document.querySelector<HTMLElement>('#export-status');
  buttons.forEach((button) => { button.disabled = true; });
  if (status) status.textContent = '正在生成文件…';
  try {
    const definition = captureDocument(), state = captureExportState(), links = captureLinkState();
    let blob: Blob;
    if (format === 'json') blob = new Blob([JSON.stringify(definition, null, 2)], { type: 'application/json' });
    else if (format === 'html') blob = new Blob([await standaloneHtml(definition, state, links, getDataStatus())], { type: 'text/html;charset=utf-8' });
    else {
      const image = graphSvg(view.graph, definition, state, links);
      blob = format === 'svg' ? new Blob([image.svg], { type: 'image/svg+xml;charset=utf-8' }) : await svgToPng(image);
    }
    downloadBlob(blob, exportFilename(definition.name, format === 'json' ? 'topology.json' : format));
    if (status?.isConnected) { status.textContent = '文件已生成，已开始下载。'; status.classList.remove('error'); }
    toast(format === 'html' ? 'HTML 已导出，可离线打开或嵌入其他软件' : `${format.toUpperCase()} 已导出`);
  } catch (error) {
    const message = error instanceof Error ? error.message : '导出失败，请重试';
    if (status?.isConnected) { status.textContent = message; status.classList.add('error'); }
    toast(message, true);
  } finally {
    buttons.forEach((button) => { button.disabled = button.dataset.requiresNodes === 'true' && !view.graph.getNodes().length; });
    ui.exporting = false;
  }
}
