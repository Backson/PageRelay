import type {
  CollectionFilter,
  CsvDelimiter,
  FieldAttribute,
  FieldScope,
  OutputFormat,
  RulesExportBundle,
  ScrapeStrategy,
  UrlRule,
} from '../types';
import { createId } from '../types';
import { toCsv } from './scraperEngine';

const VALID_STRATEGIES: ScrapeStrategy[] = ['auto', 'network', 'dom', 'selector'];
const VALID_FORMATS: OutputFormat[] = ['csv', 'tsv', 'json', 'jsonl'];
const VALID_DELIMITERS: CsvDelimiter[] = [',', ';'];
const VALID_ATTRIBUTES: FieldAttribute[] = ['text', 'href', 'src', 'value', 'attr'];
const VALID_SCOPES: FieldScope[] = ['row', 'page'];

export function slugifySegment(raw: string, fallback = 'item'): string {
  return (
    String(raw || '')
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || fallback
  );
}

export function getFormatExtension(format: OutputFormat): string {
  switch (format) {
    case 'tsv':
      return 'tsv';
    case 'json':
      return 'json';
    case 'jsonl':
      return 'jsonl';
    case 'csv':
    default:
      return 'csv';
  }
}

export function stripNumberSeparators(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  const str = String(raw).trim();
  if (!str) return '';
  if (/^-?\d{1,3}(?:[.,]\d{3})+$/.test(str)) {
    return str.replace(/[.,]/g, '');
  }
  if (/^-?\d{1,3}(?:[\s\u00A0\u202F]\d{3})+$/.test(str)) {
    return str.replace(/[\s\u00A0\u202F]/g, '');
  }
  return str;
}

export function prepareRecordsForExport(
  records: Record<string, string>[],
  options: { deduplicateRows?: boolean; keyColumns?: string } = {}
): Record<string, string>[] {
  const normalizedRows = records.map((row) => {
    const out: Record<string, string> = {};
    for (const [key, val] of Object.entries(row || {})) {
      out[key] = stripNumberSeparators(val);
    }
    return out;
  });

  const colSet = new Set<string>();
  for (const row of normalizedRows) {
    for (const key of Object.keys(row)) colSet.add(key);
  }
  const cols = Array.from(colSet);

  const numericCols = new Set<string>();
  for (const col of cols) {
    let sawValue = false;
    let allNumeric = true;
    for (const row of normalizedRows) {
      const val = (row[col] ?? '').trim();
      if (!val) continue;
      sawValue = true;
      if (!/^-?\d+(?:\.\d+)?$/.test(val)) {
        allNumeric = false;
        break;
      }
    }
    if (sawValue && allNumeric) numericCols.add(col);
  }

  let output = normalizedRows;
  if (options.deduplicateRows !== false && normalizedRows.length > 1) {
    const requestedKeys = String(options.keyColumns || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    let keyCols: string[] = [];
    if (requestedKeys.length > 0) {
      keyCols = cols.filter((c) => requestedKeys.includes(c.trim().toLowerCase()));
    } else {
      const nonNumericCols = cols.filter((c) => !numericCols.has(c));
      keyCols =
        nonNumericCols.length > 0 && numericCols.size > 0 ? nonNumericCols : cols;
    }

    const byKey = new Map<string, Record<string, string>>();
    for (const row of normalizedRows) {
      const key = keyCols
        .map((c) => String(row[c] ?? '').trim().toLowerCase())
        .join('\u0000');
      byKey.set(key, row); // Latest row wins
    }
    output = Array.from(byKey.values());
  }

  if (numericCols.size > 0) {
    return output.map((row) => {
      const filled = { ...row };
      for (const col of numericCols) {
        if (!filled[col] || !String(filled[col]).trim()) {
          filled[col] = '0';
        }
      }
      return filled;
    });
  }

  return output;
}

export function formatRecordsForFilter(
  records: Record<string, string>[],
  filter: Pick<CollectionFilter, 'outputFormat' | 'delimiter' | 'includeBom' | 'deduplicateRows' | 'keyColumns'>
): string {
  const prepared = prepareRecordsForExport(records, {
    deduplicateRows: filter.deduplicateRows,
    keyColumns: filter.keyColumns,
  });

  if (filter.outputFormat === 'json') {
    return JSON.stringify(prepared, null, 2);
  }
  if (filter.outputFormat === 'jsonl') {
    return prepared.map((row) => JSON.stringify(row)).join('\n');
  }
  const colSet = new Set<string>();
  for (const row of prepared) {
    for (const key of Object.keys(row)) colSet.add(key);
  }
  const cols = Array.from(colSet);
  const delim = filter.outputFormat === 'tsv' ? '\t' : filter.delimiter || ',';
  const bom = filter.outputFormat === 'csv' ? Boolean(filter.includeBom) : false;
  return toCsv(prepared, cols, delim, bom);
}

export function buildAllRulesExport(urlRules: UrlRule[]): RulesExportBundle {
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    scope: 'all',
    urls: urlRules,
  };
}

export function buildSingleUrlExport(urlRule: UrlRule): RulesExportBundle {
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    scope: 'single-url',
    urls: [urlRule],
  };
}

function sanitizeFilter(raw: unknown): CollectionFilter | null {
  if (!raw || typeof raw !== 'object') return null;
  const f = raw as Record<string, unknown>;
  const strategy = VALID_STRATEGIES.includes(f.strategy as ScrapeStrategy)
    ? (f.strategy as ScrapeStrategy)
    : 'auto';
  const outputFormat = VALID_FORMATS.includes(f.outputFormat as OutputFormat)
    ? (f.outputFormat as OutputFormat)
    : 'csv';
  const delimiter = VALID_DELIMITERS.includes(f.delimiter as CsvDelimiter)
    ? (f.delimiter as CsvDelimiter)
    : ',';

  const fields = Array.isArray(f.fields)
    ? f.fields
        .filter((fld): fld is Record<string, unknown> => Boolean(fld && typeof fld === 'object'))
        .map((fld) => ({
          id: typeof fld.id === 'string' && fld.id ? fld.id : createId('fld'),
          column: typeof fld.column === 'string' ? fld.column : 'field',
          selector: typeof fld.selector === 'string' ? fld.selector : '',
          attribute: VALID_ATTRIBUTES.includes(fld.attribute as FieldAttribute)
            ? (fld.attribute as FieldAttribute)
            : 'text',
          attributeName: typeof fld.attributeName === 'string' ? fld.attributeName : '',
          regex: typeof fld.regex === 'string' ? fld.regex : '',
          scope: VALID_SCOPES.includes(fld.scope as FieldScope)
            ? (fld.scope as FieldScope)
            : 'row',
        }))
    : [];

  return {
    id: typeof f.id === 'string' && f.id ? f.id : createId('flt'),
    name: typeof f.name === 'string' && f.name.trim() ? f.name.trim() : 'Imported Filter',
    enabled: f.enabled !== false,
    strategy,
    networkUrlFilter: typeof f.networkUrlFilter === 'string' ? f.networkUrlFilter : '',
    rowSelector: typeof f.rowSelector === 'string' ? f.rowSelector : '',
    fields,
    outputFormat,
    delimiter,
    includeBom: Boolean(f.includeBom),
    deduplicateRows: f.deduplicateRows !== false,
    keyColumns: typeof f.keyColumns === 'string' ? f.keyColumns : '',
    replaceMissingRows: f.replaceMissingRows !== false,
    settleDelayMs: Math.min(5000, Math.max(250, Number(f.settleDelayMs) || 700)),
    sheetName: typeof f.sheetName === 'string' ? f.sheetName : '',
  };
}

function sanitizeUrlRule(raw: unknown): UrlRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const u = raw as Record<string, unknown>;
  const pattern = typeof u.urlPattern === 'string' ? u.urlPattern.trim() : '';
  if (!pattern) return null;

  const filters = Array.isArray(u.filters)
    ? u.filters.map(sanitizeFilter).filter((f): f is CollectionFilter => f !== null)
    : [];

  return {
    id: typeof u.id === 'string' && u.id ? u.id : createId('url'),
    name: typeof u.name === 'string' && u.name.trim() ? u.name.trim() : pattern,
    urlPattern: pattern,
    enabled: u.enabled !== false,
    filters,
  };
}

export function parseImportedRules(jsonText: string): {
  ok: true;
  urls: UrlRule[];
  scope: 'all' | 'single-url';
} | {
  ok: false;
  error: string;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: 'File is not valid JSON.' };
  }

  let candidateUrls: unknown[] = [];
  let scope: 'all' | 'single-url' = 'all';

  if (Array.isArray(parsed)) {
    candidateUrls = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.urls)) {
      candidateUrls = obj.urls;
      scope = obj.scope === 'single-url' ? 'single-url' : 'all';
    } else if (typeof obj.urlPattern === 'string') {
      candidateUrls = [obj];
      scope = 'single-url';
    } else {
      return { ok: false, error: 'JSON must contain a "urls" array or a single URL rule object.' };
    }
  } else {
    return { ok: false, error: 'Unrecognized import format.' };
  }

  const sanitized = candidateUrls
    .map(sanitizeUrlRule)
    .filter((u): u is UrlRule => u !== null);

  if (sanitized.length === 0) {
    return { ok: false, error: 'No valid URL rules found in the imported file.' };
  }

  return { ok: true, urls: sanitized, scope };
}

export function mergeImportedRules(existing: UrlRule[], incoming: UrlRule[]): UrlRule[] {
  const existingIds = new Set(existing.map((u) => u.id));
  const usedFilterIds = new Set(existing.flatMap((u) => u.filters.map((f) => f.id)));

  const normalizedIncoming = incoming.map((rule) => {
    const urlId = existingIds.has(rule.id) ? createId('url') : rule.id;
    existingIds.add(urlId);
    const filters = rule.filters.map((flt) => {
      const fltId = usedFilterIds.has(flt.id) ? createId('flt') : flt.id;
      usedFilterIds.add(fltId);
      return { ...flt, id: fltId };
    });
    return { ...rule, id: urlId, filters };
  });

  return [...existing, ...normalizedIncoming];
}
