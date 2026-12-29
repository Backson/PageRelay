import type {
  CollectionFilter,
  CsvDelimiter,
  FieldAttribute,
  FieldScope,
  FilterWebhookConfig,
  OutputFormat,
  RulesExportBundle,
  ScrapeStrategy,
  UrlRule,
  WebhookAuthType,
  WebhookMethod,
  WebhookPayloadMode,
} from '../types';
import { createId } from '../types';
import { toCsv } from './scraperEngine';

const VALID_STRATEGIES: ScrapeStrategy[] = ['auto', 'network', 'dom', 'selector'];
const VALID_FORMATS: OutputFormat[] = ['csv', 'tsv', 'json', 'jsonl'];
const VALID_DELIMITERS: CsvDelimiter[] = [',', ';'];
const VALID_ATTRIBUTES: FieldAttribute[] = ['text', 'href', 'src', 'value', 'attr'];
const VALID_SCOPES: FieldScope[] = ['row', 'page'];
const VALID_WEBHOOK_METHODS: WebhookMethod[] = ['POST', 'PUT'];
const VALID_WEBHOOK_AUTH: WebhookAuthType[] = ['none', 'bearer', 'header'];
const VALID_WEBHOOK_MODES: WebhookPayloadMode[] = ['rows', 'grouped'];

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

export function parseFieldMap(raw?: string): Array<{ targetKey: string; sourceColumn: string }> {
  const entries = String(raw || '')
    .split(/[\n,]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const result: Array<{ targetKey: string; sourceColumn: string }> = [];
  for (const entry of entries) {
    const sepIdx = entry.indexOf('=') >= 0 ? entry.indexOf('=') : entry.indexOf(':');
    if (sepIdx >= 0) {
      const targetKey = entry.slice(0, sepIdx).trim();
      const sourceColumn = entry.slice(sepIdx + 1).trim();
      if (targetKey && sourceColumn) result.push({ targetKey, sourceColumn });
    } else {
      result.push({ targetKey: entry, sourceColumn: entry });
    }
  }
  return result;
}

export function coerceWebhookValue(raw: unknown, coerceNumbers = true): string | number {
  const cleaned = stripNumberSeparators(raw);
  if (!coerceNumbers || cleaned === '') return cleaned;
  if (/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
    const num = Number(cleaned);
    if (Number.isFinite(num) && (cleaned.includes('.') || Number.isSafeInteger(num))) {
      return num;
    }
  }
  return cleaned;
}

function aggregateWebhookItems(
  items: Array<Record<string, string | number>>,
  itemKeyFields?: string
): Array<Record<string, string | number>> {
  if (items.length <= 1) return items;

  const keySet = new Set<string>();
  for (const item of items) {
    for (const k of Object.keys(item)) keySet.add(k);
  }
  const allKeys = Array.from(keySet);

  const numericKeys = new Set<string>();
  for (const key of allKeys) {
    let sawValue = false;
    let allNumeric = true;
    for (const item of items) {
      const val = item[key];
      if (val === '' || val === undefined || val === null) continue;
      sawValue = true;
      if (typeof val === 'number' && Number.isFinite(val)) continue;
      if (typeof val === 'string' && /^-?\d+(?:\.\d+)?$/.test(val.trim())) continue;
      allNumeric = false;
      break;
    }
    if (sawValue && allNumeric) numericKeys.add(key);
  }

  const requestedKeys = String(itemKeyFields || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const keyFields =
    requestedKeys.length > 0
      ? allKeys.filter((k) => requestedKeys.includes(k.trim().toLowerCase()))
      : allKeys.filter((k) => !numericKeys.has(k));

  if (keyFields.length === 0) return items;

  const sumKeys = allKeys.filter(
    (k) => numericKeys.has(k) && !keyFields.includes(k)
  );
  if (sumKeys.length === 0) {
    const deduped = new Map<string, Record<string, string | number>>();
    for (const item of items) {
      const sig = keyFields
        .map((k) => String(item[k] ?? '').trim().toLowerCase())
        .join('\u0000');
      deduped.set(sig, { ...item });
    }
    return Array.from(deduped.values());
  }

  const toNum = (v: unknown): number => {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    const n = Number(String(v ?? '').trim());
    return Number.isFinite(n) ? n : 0;
  };

  const merged = new Map<string, Record<string, string | number>>();
  for (const item of items) {
    const sig = keyFields
      .map((k) => String(item[k] ?? '').trim().toLowerCase())
      .join('\u0000');
    const existing = merged.get(sig);
    if (!existing) {
      const copy: Record<string, string | number> = { ...item };
      for (const sk of sumKeys) {
        copy[sk] = toNum(item[sk]);
      }
      merged.set(sig, copy);
      continue;
    }
    for (const sk of sumKeys) {
      const a = toNum(existing[sk]);
      const b = toNum(item[sk]);
      existing[sk] = Number.isInteger(a) && Number.isInteger(b)
        ? a + b
        : Number((a + b).toFixed(10));
    }
    for (const k of allKeys) {
      if (sumKeys.includes(k)) continue;
      if ((existing[k] === '' || existing[k] === undefined) && item[k] !== '' && item[k] !== undefined) {
        existing[k] = item[k];
      }
    }
  }

  return Array.from(merged.values());
}

export function buildWebhookPayload(
  records: Record<string, string>[],
  webhook: Partial<FilterWebhookConfig>,
  options: { capturedAt?: string } = {}
): Record<string, unknown> | Array<Record<string, unknown>> {
  const coerce = webhook.coerceNumbers !== false;
  const shouldAggregate = Boolean(webhook.aggregateItems);
  const timestampKey = String(webhook.timestampKey || '').trim();
  const capturedAt = options.capturedAt || new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const mode: WebhookPayloadMode = webhook.payloadMode === 'grouped' ? 'grouped' : 'rows';

  const colSet = new Set<string>();
  for (const row of records) {
    for (const key of Object.keys(row || {})) colSet.add(key);
  }
  const allCols = Array.from(colSet);

  if (mode === 'rows') {
    const itemMap = parseFieldMap(webhook.itemFieldMap);
    const rawMapped = records.map((row) => {
      const out: Record<string, string | number> = {};
      if (itemMap.length > 0) {
        for (const { targetKey, sourceColumn } of itemMap) {
          out[targetKey] = coerceWebhookValue(row[sourceColumn], coerce);
        }
      } else {
        for (const col of allCols) {
          out[col] = coerceWebhookValue(row[col], coerce);
        }
      }
      return out;
    });
    const mapped = shouldAggregate
      ? aggregateWebhookItems(rawMapped, webhook.itemKeyFields)
      : rawMapped;
    const arrayKey = String(webhook.groupsKey || '').trim();
    if (arrayKey || timestampKey) {
      const wrapper: Record<string, unknown> = {};
      if (timestampKey) wrapper[timestampKey] = capturedAt;
      wrapper[arrayKey || 'rows'] = mapped;
      return wrapper;
    }
    return mapped;
  }

  const groupMap = parseFieldMap(webhook.groupFieldMap);
  const groupColsUsed = new Set(groupMap.map((m) => m.sourceColumn.trim().toLowerCase()));
  const rawGroupBy = String(webhook.groupByColumn || '').trim();
  const groupByCol =
    rawGroupBy ||
    groupMap[0]?.sourceColumn ||
    '';

  const explicitItemMap = parseFieldMap(webhook.itemFieldMap);
  const itemMap =
    explicitItemMap.length > 0
      ? explicitItemMap
      : allCols
          .filter((col) => {
            const lower = col.trim().toLowerCase();
            return lower !== groupByCol.trim().toLowerCase() && !groupColsUsed.has(lower);
          })
          .map((col) => ({ targetKey: col, sourceColumn: col }));

  const itemsKey = String(webhook.itemsKey || 'items').trim() || 'items';
  const groupsKey = String(webhook.groupsKey || 'groups').trim() || 'groups';

  const groups = new Map<
    string,
    {
      fields: Record<string, string | number>;
      items: Array<Record<string, string | number>>;
    }
  >();

  for (const row of records) {
    const rawKey = groupByCol ? String(row[groupByCol] ?? '').trim() : '__default__';
    const mapKey = rawKey.toLowerCase();
    let group = groups.get(mapKey);
    if (!group) {
      group = { fields: {}, items: [] };
      groups.set(mapKey, group);
    }
    for (const { targetKey, sourceColumn } of groupMap) {
      const val = coerceWebhookValue(row[sourceColumn], coerce);
      if (val !== '' || !(targetKey in group.fields)) {
        group.fields[targetKey] = val;
      }
    }
    if (groupMap.length === 0 && groupByCol) {
      const val = coerceWebhookValue(row[groupByCol], coerce);
      if (val !== '' || !('name' in group.fields)) {
        group.fields.name = val;
      }
    }
    if (itemMap.length > 0) {
      const itemObj: Record<string, string | number> = {};
      let hasAnyValue = false;
      for (const { targetKey, sourceColumn } of itemMap) {
        const val = coerceWebhookValue(row[sourceColumn], coerce);
        if (val !== '') hasAnyValue = true;
        itemObj[targetKey] = val;
      }
      if (hasAnyValue) {
        group.items.push(itemObj);
      }
    }
  }

  const groupList = Array.from(groups.values()).map((g) => ({
    ...g.fields,
    [itemsKey]: shouldAggregate
      ? aggregateWebhookItems(g.items, webhook.itemKeyFields)
      : g.items,
  }));

  const payload: Record<string, unknown> = {};
  if (timestampKey) payload[timestampKey] = capturedAt;
  payload[groupsKey] = groupList;
  return payload;
}

function stripSecretsFromUrlRule(rule: UrlRule): UrlRule {
  return {
    ...rule,
    filters: rule.filters.map((flt) =>
      flt.webhook
        ? {
            ...flt,
            webhook: {
              ...flt.webhook,
              authToken: '',
            },
          }
        : flt
    ),
  };
}

export function buildAllRulesExport(urlRules: UrlRule[]): RulesExportBundle {
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    scope: 'all',
    urls: urlRules.map(stripSecretsFromUrlRule),
  };
}

export function buildSingleUrlExport(urlRule: UrlRule): RulesExportBundle {
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    scope: 'single-url',
    urls: [stripSecretsFromUrlRule(urlRule)],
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
    webhook: sanitizeWebhook(f.webhook),
  };
}

function sanitizeWebhook(raw: unknown): FilterWebhookConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const w = raw as Record<string, unknown>;
  const method = VALID_WEBHOOK_METHODS.includes(w.method as WebhookMethod)
    ? (w.method as WebhookMethod)
    : 'POST';
  const authType = VALID_WEBHOOK_AUTH.includes(w.authType as WebhookAuthType)
    ? (w.authType as WebhookAuthType)
    : 'bearer';
  const payloadMode = VALID_WEBHOOK_MODES.includes(w.payloadMode as WebhookPayloadMode)
    ? (w.payloadMode as WebhookPayloadMode)
    : 'rows';
  return {
    enabled: Boolean(w.enabled),
    url: typeof w.url === 'string' ? w.url.trim() : '',
    method,
    authType,
    authHeaderName: typeof w.authHeaderName === 'string' ? w.authHeaderName.trim() : 'X-API-Key',
    authToken: typeof w.authToken === 'string' ? w.authToken : '',
    customHeaders: typeof w.customHeaders === 'string' ? w.customHeaders : '',
    payloadMode,
    timestampKey: typeof w.timestampKey === 'string' ? w.timestampKey : 'captured_at',
    groupsKey: typeof w.groupsKey === 'string' ? w.groupsKey : payloadMode === 'grouped' ? 'groups' : 'records',
    groupByColumn: typeof w.groupByColumn === 'string' ? w.groupByColumn : '',
    groupFieldMap: typeof w.groupFieldMap === 'string' ? w.groupFieldMap : '',
    itemsKey: typeof w.itemsKey === 'string' ? w.itemsKey : 'items',
    itemFieldMap: typeof w.itemFieldMap === 'string' ? w.itemFieldMap : '',
    coerceNumbers: w.coerceNumbers !== false,
    aggregateItems: Boolean(w.aggregateItems),
    itemKeyFields: typeof w.itemKeyFields === 'string' ? w.itemKeyFields : '',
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
