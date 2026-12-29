import JSZip from 'jszip';
import type { ExtensionConfig, SessionEntry } from '../types';
import { generateExtensionFiles, getExtensionZipFilename } from './extensionGenerator';
import {
  formatRecordsForFilter,
  getFormatExtension,
  prepareRecordsForExport,
  slugifySegment,
} from './ruleUtils';

async function renderIconBlob(size: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas context for icon generation.');
  }

  const radius = Math.round(size * 0.22);
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.moveTo(radius, 0);
  ctx.lineTo(size - radius, 0);
  ctx.quadraticCurveTo(size, 0, size, radius);
  ctx.lineTo(size, size - radius);
  ctx.quadraticCurveTo(size, size, size - radius, size);
  ctx.lineTo(radius, size);
  ctx.quadraticCurveTo(0, size, 0, size - radius);
  ctx.lineTo(0, radius);
  ctx.quadraticCurveTo(0, 0, radius, 0);
  ctx.closePath();
  ctx.fill();

  const pad = size * 0.24;
  const inner = size - pad * 2;
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = Math.max(1.5, size * 0.08);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.strokeRect(pad, pad + inner * 0.08, inner, inner * 0.84);
  ctx.beginPath();
  ctx.moveTo(pad, pad + inner * 0.36);
  ctx.lineTo(pad + inner, pad + inner * 0.36);
  ctx.moveTo(pad + inner * 0.42, pad + inner * 0.36);
  ctx.lineTo(pad + inner * 0.42, pad + inner * 0.92);
  ctx.stroke();

  ctx.fillStyle = '#38BDF8';
  ctx.beginPath();
  ctx.arc(pad + inner * 0.72, pad + inner * 0.64, Math.max(1.5, size * 0.095), 0, Math.PI * 2);
  ctx.fill();

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode icon PNG'));
    }, 'image/png');
  });
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadExtensionZip(config: ExtensionConfig): Promise<{
  filename: string;
  fileCount: number;
  sizeKb: number;
}> {
  const zip = new JSZip();
  const files = generateExtensionFiles(config);

  for (const file of files) {
    zip.file(file.path, file.content);
  }

  const [icon16, icon48, icon128] = await Promise.all([
    renderIconBlob(16),
    renderIconBlob(48),
    renderIconBlob(128),
  ]);

  zip.file('icons/icon-16.png', icon16);
  zip.file('icons/icon-48.png', icon48);
  zip.file('icons/icon-128.png', icon128);

  const blob = await zip.generateAsync({ type: 'blob' });
  const filename = getExtensionZipFilename(config);
  triggerBlobDownload(blob, filename);

  return {
    filename,
    fileCount: files.length + 3,
    sizeKb: Math.max(1, Math.round(blob.size / 1024)),
  };
}

export function triggerTextDownload(text: string, filename: string, mimeType = 'text/plain;charset=utf-8;'): void {
  const blob = new Blob([text], { type: mimeType });
  triggerBlobDownload(blob, filename);
}

export function triggerJsonDownload(value: unknown, filename: string): void {
  const json = JSON.stringify(value, null, 2);
  triggerTextDownload(json, filename.endsWith('.json') ? filename : `${filename}.json`, 'application/json;charset=utf-8;');
}

function uniqueSlug(base: string, used: Set<string>): string {
  let candidate = base;
  let counter = 2;
  while (used.has(candidate)) {
    candidate = `${base}-${counter}`;
    counter += 1;
  }
  used.add(candidate);
  return candidate;
}

export async function downloadSampleSessionZip(
  entries: SessionEntry[],
  zipFilenameTemplate: string
): Promise<{ filename: string; fileCount: number; paths: string[] }> {
  const zip = new JSZip();
  const date = new Date().toISOString().slice(0, 10);

  // Group strictly by URL rule -> Filter
  const urlGroups = new Map<
    string,
    { urlRuleName: string; filters: Map<string, SessionEntry[]> }
  >();

  for (const entry of entries) {
    let urlGroup = urlGroups.get(entry.urlRuleId);
    if (!urlGroup) {
      urlGroup = { urlRuleName: entry.urlRuleName, filters: new Map() };
      urlGroups.set(entry.urlRuleId, urlGroup);
    }
    const list = urlGroup.filters.get(entry.filterId) ?? [];
    list.push(entry);
    urlGroup.filters.set(entry.filterId, list);
  }

  const usedUrlSlugs = new Set<string>();
  const summaryUrls: Record<string, unknown>[] = [];
  const writtenPaths: string[] = [];

  for (const [urlRuleId, urlGroup] of urlGroups.entries()) {
    const folder = uniqueSlug(slugifySegment(urlGroup.urlRuleName, 'url'), usedUrlSlugs);
    const usedFilterSlugs = new Set<string>();
    const summaryFilters: Record<string, unknown>[] = [];

    for (const [filterId, list] of urlGroup.filters.entries()) {
      const sample = list[0];
      const ext = getFormatExtension(sample.outputFormat);
      const baseName = uniqueSlug(slugifySegment(sample.filterName, 'filter'), usedFilterSlugs);
      const filePath = `${folder}/${baseName}.${ext}`;

      const records = list.map((item) => ({ ...item.row }));

      const content = formatRecordsForFilter(records, {
        outputFormat: sample.outputFormat,
        delimiter: sample.delimiter,
        includeBom: sample.includeBom,
        deduplicateRows: true,
      });

      const exportedCount = prepareRecordsForExport(records, { deduplicateRows: true }).length;

      zip.file(filePath, content);
      writtenPaths.push(filePath);
      summaryFilters.push({
        filterId,
        name: sample.filterName,
        format: sample.outputFormat,
        rows: exportedCount,
        file: filePath,
      });
    }

    summaryUrls.push({
      urlRuleId,
      name: urlGroup.urlRuleName,
      folder,
      filters: summaryFilters,
    });
  }

  const summary = {
    exportedAt: new Date().toISOString(),
    totalRows: entries.length,
    urls: summaryUrls,
  };
  zip.file('summary.json', JSON.stringify(summary, null, 2));
  writtenPaths.push('summary.json');

  const filenameRaw = (zipFilenameTemplate || 'pagerelay-{{date}}-{{rows}}-rows.zip')
    .replace(/\{\{date\}\}/g, date)
    .replace(/\{\{rows\}\}/g, String(entries.length));
  const filename = filenameRaw.toLowerCase().endsWith('.zip') ? filenameRaw : `${filenameRaw}.zip`;

  const blob = await zip.generateAsync({ type: 'blob' });
  triggerBlobDownload(blob, filename);
  return { filename, fileCount: writtenPaths.length, paths: writtenPaths };
}
