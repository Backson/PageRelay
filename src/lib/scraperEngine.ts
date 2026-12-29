import type {
  CsvDelimiter,
  ExtensionConfig,
  FieldMapping,
  ScrapeDiagnostic,
  ScrapeResult,
} from '../types';

export interface SamplePreset {
  id: 'ecommerce-cards' | 'analytics-table' | 'spa-json-api';
  label: string;
  kind: 'html' | 'json';
  sourceNote: string;
  payload: string;
  suggestedRowSelector?: string;
  suggestedFields?: FieldMapping[];
}

export const SAMPLE_PRESETS: SamplePreset[] = [
  {
    id: 'ecommerce-cards',
    label: 'Product Cards (JS DOM)',
    kind: 'html',
    sourceNote: 'Rendered dynamically inside a React/Vue catalog grid',
    suggestedRowSelector: '.product-card',
    suggestedFields: [
      { id: 's1', column: 'name', selector: 'h3', attribute: 'text' },
      { id: 's2', column: 'brand', selector: '.brand', attribute: 'text' },
      { id: 's3', column: 'price', selector: '.price', attribute: 'text' },
      { id: 's4', column: 'stock', selector: '.stock', attribute: 'text' },
      { id: 's5', column: 'link', selector: 'a', attribute: 'href' },
    ],
    payload: `<section class="catalog-grid">
  <article class="product-card">
    <span class="brand">Kestrel Audio</span>
    <h3>Reference Studio Monitor 5"</h3>
    <p class="price">$349.00</p>
    <p class="stock">In stock</p>
    <a href="https://store.example.com/p/kestrel-5">View item</a>
  </article>
  <article class="product-card">
    <span class="brand">Northfield</span>
    <h3>Balanced XLR Cable 3m</h3>
    <p class="price">$28.50</p>
    <p class="stock">In stock</p>
    <a href="https://store.example.com/p/northfield-xlr-3m">View item</a>
  </article>
  <article class="product-card">
    <span class="brand">Taktile</span>
    <h3>Compact MIDI Pad Controller</h3>
    <p class="price">$189.00</p>
    <p class="stock">Low stock (3 left)</p>
    <a href="https://store.example.com/p/taktile-pad">View item</a>
  </article>
  <article class="product-card">
    <span class="brand">Monolith Lab</span>
    <h3>Dual Channel Audio Interface</h3>
    <p class="price">$279.00</p>
    <p class="stock">In stock</p>
    <a href="https://store.example.com/p/monolith-2i2">View item</a>
  </article>
  <article class="product-card">
    <span class="brand">Kestrel Audio</span>
    <h3>Acoustic Isolation Pads (Pair)</h3>
    <p class="price">$44.00</p>
    <p class="stock">Pre-order</p>
    <a href="https://store.example.com/p/kestrel-iso">View item</a>
  </article>
</section>`,
  },
  {
    id: 'analytics-table',
    label: 'Data Table (HTML)',
    kind: 'html',
    sourceNote: 'Standard tabular view populated after client-side fetch',
    payload: `<div class="dashboard-panel">
  <h2>Regional Fulfillment Summary</h2>
  <table class="metrics-table">
    <thead>
      <tr>
        <th>Warehouse</th>
        <th>Region</th>
        <th>Orders Shipped</th>
        <th>On-Time Rate</th>
        <th>Avg Transit (Days)</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>Rotterdam Hub</td>
        <td>EU West</td>
        <td>14,280</td>
        <td>98.4%</td>
        <td>2.1</td>
      </tr>
      <tr>
        <td>Newark Depot</td>
        <td>US East</td>
        <td>19,540</td>
        <td>96.9%</td>
        <td>2.8</td>
      </tr>
      <tr>
        <td>Osaka Station</td>
        <td>APAC</td>
        <td>11,032</td>
        <td>99.1%</td>
        <td>1.9</td>
      </tr>
      <tr>
        <td>Dallas Central</td>
        <td>US South</td>
        <td>15,890</td>
        <td>97.5%</td>
        <td>2.4</td>
      </tr>
      <tr>
        <td>Warsaw East</td>
        <td>EU Central</td>
        <td>8,415</td>
        <td>95.8%</td>
        <td>3.2</td>
      </tr>
    </tbody>
  </table>
</div>`,
  },
  {
    id: 'spa-json-api',
    label: 'API Response (Fetch/XHR JSON)',
    kind: 'json',
    sourceNote: 'Captured directly from background fetch() JSON payload',
    payload: JSON.stringify(
      {
        status: 'ok',
        page: 1,
        total: 4,
        data: {
          items: [
            {
              id: 'inv-4011',
              customer: 'Harbor Logistics BV',
              amount: 4250.0,
              currency: 'EUR',
              status: 'paid',
              issued_at: '2026-12-04',
              contact: { name: 'Lotte Bakker', email: 'accounts@harbor.example' },
            },
            {
              id: 'inv-4012',
              customer: 'Alder & Pine Co.',
              amount: 1890.5,
              currency: 'USD',
              status: 'pending',
              issued_at: '2026-12-09',
              contact: { name: 'Devon Brooks', email: 'ap@alderpine.example' },
            },
            {
              id: 'inv-4013',
              customer: 'Nordic Timber Group',
              amount: 7600.0,
              currency: 'EUR',
              status: 'paid',
              issued_at: '2026-12-12',
              contact: { name: 'Soren Lind', email: 'finance@nordictimber.example' },
            },
            {
              id: 'inv-4014',
              customer: 'Cedarline Freight',
              amount: 3120.75,
              currency: 'GBP',
              status: 'overdue',
              issued_at: '2026-11-28',
              contact: { name: 'Hannah Price', email: 'billing@cedarline.example' },
            },
          ],
        },
      },
      null,
      2
    ),
  },
];

function cleanText(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim();
}

function escapeCsvCell(value: string, delimiter: string): string {
  const safe = value ?? '';
  if (
    safe.includes(delimiter) ||
    safe.includes('"') ||
    safe.includes('\n') ||
    safe.includes('\r')
  ) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function toCsv(
  rows: Record<string, string>[],
  columns: string[],
  delimiter: string = ',',
  includeBom = true
): string {
  if (columns.length === 0) return '';
  const header = columns.map((c) => escapeCsvCell(c, delimiter)).join(delimiter);
  const body = rows.map((row) =>
    columns.map((c) => escapeCsvCell(row[c] ?? '', delimiter)).join(delimiter)
  );
  const content = [header, ...body].join('\r\n');
  return includeBom ? `\uFEFF${content}` : content;
}

export function flattenObject(
  input: Record<string, unknown>,
  prefix = '',
  depth = 0
): Record<string, string> {
  const out: Record<string, string> = {};
  if (depth > 3) return out;
  for (const [key, value] of Object.entries(input)) {
    const col = prefix ? `${prefix}.${key}` : key;
    if (value === null || value === undefined) {
      out[col] = '';
    } else if (Array.isArray(value)) {
      if (value.every((item) => item === null || typeof item !== 'object')) {
        out[col] = value.map(String).join(' | ');
      } else {
        out[col] = JSON.stringify(value);
      }
    } else if (typeof value === 'object') {
      Object.assign(out, flattenObject(value as Record<string, unknown>, col, depth + 1));
    } else {
      out[col] = String(value);
    }
  }
  return out;
}

function findBestRecordArray(node: unknown, depth = 0): Record<string, unknown>[] {
  if (depth > 6 || node === null || typeof node !== 'object') return [];
  if (Array.isArray(node)) {
    const objectItems = node.filter(
      (item): item is Record<string, unknown> =>
        item !== null && typeof item === 'object' && !Array.isArray(item)
    );
    if (objectItems.length >= 2) {
      return objectItems;
    }
  }
  let best: Record<string, unknown>[] = [];
  for (const val of Object.values(node as Record<string, unknown>)) {
    const candidate = findBestRecordArray(val, depth + 1);
    if (candidate.length > best.length) best = candidate;
  }
  return best;
}

function extractFromJsonPayload(parsed: unknown): Record<string, string>[] {
  const records = findBestRecordArray(parsed);
  if (records.length === 0) {
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return [flattenObject(parsed as Record<string, unknown>)];
    }
    return [];
  }
  return records.map((rec) => flattenObject(rec));
}

function extractBestTable(doc: Document): Record<string, string>[] {
  const tables = Array.from(doc.querySelectorAll('table'));
  let bestRows: Record<string, string>[] = [];
  for (const table of tables) {
    const trs = Array.from(table.querySelectorAll('tr'));
    if (trs.length < 2) continue;
    const headerCells = Array.from(trs[0].querySelectorAll('th, td')).map(
      (el, idx) => cleanText(el.textContent) || `column_${idx + 1}`
    );
    const bodyTrs = trs.slice(1).filter((tr) => tr.querySelectorAll('td, th').length > 0);
    const mapped = bodyTrs.map((tr) => {
      const cells = Array.from(tr.querySelectorAll('td, th'));
      const row: Record<string, string> = {};
      headerCells.forEach((col, i) => {
        row[col] = cleanText(cells[i]?.textContent);
      });
      return row;
    });
    if (mapped.length > bestRows.length) {
      bestRows = mapped;
    }
  }
  return bestRows;
}

function extractRepeatingCards(doc: Document): Record<string, string>[] {
  const containers = Array.from(doc.querySelectorAll('body *')).filter(
    (el) => el.children.length >= 3 && el.children.length <= 250
  );

  let bestGroup: Element[] = [];
  let bestScore = 0;

  for (const parent of containers) {
    const groups = new Map<string, Element[]>();
    for (const child of Array.from(parent.children)) {
      const tag = child.tagName.toLowerCase();
      if (['script', 'style', 'br', 'hr', 'option', 'meta', 'link'].includes(tag)) continue;
      const cls = Array.from(child.classList).sort().slice(0, 2).join('.');
      const sig = `${tag}${cls ? '.' + cls : ''}`;
      const list = groups.get(sig) ?? [];
      list.push(child);
      groups.set(sig, list);
    }
    for (const group of groups.values()) {
      if (group.length < 3) continue;
      const avgTextLen =
        group.reduce((acc, el) => acc + cleanText(el.textContent).length, 0) / group.length;
      if (avgTextLen < 8) continue;
      const leafCount = group[0].querySelectorAll('h1,h2,h3,h4,p,span,a,time,strong').length;
      const score = group.length * Math.max(1, Math.min(leafCount, 8));
      if (score > bestScore) {
        bestScore = score;
        bestGroup = group;
      }
    }
  }

  if (bestGroup.length === 0) return [];

  return bestGroup.map((item) => {
    const row: Record<string, string> = {};
    const fields = Array.from(
      item.querySelectorAll('h1, h2, h3, h4, p, span, time, strong, li')
    ).filter((el) => el.children.length === 0 && cleanText(el.textContent).length > 0);

    const usedNames = new Map<string, number>();
    fields.slice(0, 12).forEach((el, idx) => {
      const rawKey =
        el.getAttribute('data-field') ||
        (el.className && typeof el.className === 'string'
          ? el.className.split(/\s+/)[0]
          : '') ||
        (idx === 0 && /^H[1-4]$/.test(el.tagName) ? 'title' : `field_${idx + 1}`);
      const safeKey = rawKey.replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase() || `field_${idx + 1}`;
      const count = (usedNames.get(safeKey) ?? 0) + 1;
      usedNames.set(safeKey, count);
      const col = count > 1 ? `${safeKey}_${count}` : safeKey;
      row[col] = cleanText(el.textContent);
    });

    const firstLink = item.querySelector('a[href]');
    if (firstLink) {
      row.link = firstLink.getAttribute('href') ?? '';
    }
    return row;
  });
}

function extractEmbeddedJson(doc: Document): Record<string, string>[] {
  const scripts = Array.from(
    doc.querySelectorAll('script[type="application/ld+json"], script#__NEXT_DATA__')
  );
  let best: Record<string, string>[] = [];
  for (const s of scripts) {
    try {
      const json = JSON.parse(s.textContent ?? '');
      const candidate = extractFromJsonPayload(json);
      if (candidate.length > best.length) best = candidate;
    } catch {
      // skip invalid JSON blocks
    }
  }
  return best;
}

function applyFieldRegex(rawValue: string, pattern?: string): string {
  const trimmed = pattern?.trim() ?? '';
  if (!trimmed || !rawValue) return rawValue;
  try {
    const match = rawValue.match(new RegExp(trimmed));
    if (!match) return '';
    const captured = match.slice(1).find((group) => group !== undefined);
    return (captured ?? match[0] ?? '').trim();
  } catch {
    return rawValue;
  }
}

function readFieldFromElement(target: Element | null, f: FieldMapping): string {
  if (!target) return '';
  let rawVal = '';
  if (f.attribute === 'href') {
    rawVal = target.getAttribute('href') ?? '';
  } else if (f.attribute === 'src') {
    rawVal = target.getAttribute('src') ?? '';
  } else if (f.attribute === 'value') {
    rawVal = (target as HTMLInputElement).value ?? target.getAttribute('value') ?? '';
  } else if (f.attribute === 'attr') {
    const attrName = f.attributeName?.trim() ?? '';
    rawVal = attrName ? (target.getAttribute(attrName) ?? '') : '';
  } else {
    rawVal = cleanText(target.textContent);
  }
  return applyFieldRegex(rawVal, f.regex);
}

function extractWithSelectors(
  doc: Document,
  rowSelector: string,
  fields: FieldMapping[]
): Record<string, string>[] {
  if (!rowSelector.trim()) return [];
  const items = Array.from(doc.querySelectorAll(rowSelector.trim()));
  const pageValues = new Map<string, string>();
  fields.forEach((f) => {
    if (f.scope === 'page') {
      const sel = f.selector.trim();
      const target = sel ? doc.querySelector(sel) : doc.documentElement;
      pageValues.set(f.id, readFieldFromElement(target, f));
    }
  });
  return items.map((item) => {
    const row: Record<string, string> = {};
    fields.forEach((f) => {
      const col = f.column.trim() || 'field';
      if (f.scope === 'page') {
        row[col] = pageValues.get(f.id) ?? '';
        return;
      }
      const target = f.selector.trim() ? item.querySelector(f.selector.trim()) : item;
      row[col] = readFieldFromElement(target, f);
    });
    return row;
  });
}

function finalizeRows(
  rows: Record<string, string>[],
  config: { deduplicateRows: boolean; maxRows: number }
): { columns: string[]; rows: Record<string, string>[] } {
  const colSet = new Set<string>();
  const seen = new Set<string>();
  const unique: Record<string, string>[] = [];

  for (const row of rows) {
    const keys = Object.keys(row);
    if (keys.length === 0) continue;
    keys.forEach((k) => colSet.add(k));
    const sig = JSON.stringify(row);
    if (config.deduplicateRows && seen.has(sig)) continue;
    seen.add(sig);
    unique.push(row);
    if (unique.length >= config.maxRows) break;
  }

  return { columns: Array.from(colSet), rows: unique };
}

export function runScraperOnInput(
  rawInput: string,
  config: {
    strategy: ExtensionConfig['urlRules'][number]['filters'][number]['strategy'];
    rowSelector: string;
    fields: ExtensionConfig['urlRules'][number]['filters'][number]['fields'];
    delimiter: CsvDelimiter;
    includeBom: boolean;
    deduplicateRows: boolean;
    maxRows: number;
  }
): ScrapeResult {
  const trimmed = rawInput.trim();
  const diagnostics: ScrapeDiagnostic[] = [];
  const warnings: string[] = [];

  if (!trimmed) {
    return {
      strategyUsed: 'None',
      columns: [],
      rows: [],
      csv: '',
      diagnostics: [],
      warnings: ['Paste an HTML snippet or JSON API response to run the scraper.'],
    };
  }

  // Try JSON first when input looks like a JSON payload
  let jsonRows: Record<string, string>[] = [];
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      jsonRows = extractFromJsonPayload(parsed);
      diagnostics.push({
        layer: 'Fetch/XHR JSON payload',
        detected: jsonRows.length > 0,
        detail:
          jsonRows.length > 0
            ? `${jsonRows.length} records flattened`
            : 'Valid JSON, no repeating record array found',
      });
    } catch {
      diagnostics.push({
        layer: 'Fetch/XHR JSON payload',
        detected: false,
        detail: 'Input is not valid JSON; falling back to HTML parsing',
      });
    }
  } else {
    diagnostics.push({
      layer: 'Fetch/XHR JSON payload',
      detected: false,
      detail: 'Input appears to be HTML markup',
    });
  }

  let tableRows: Record<string, string>[] = [];
  let cardRows: Record<string, string>[] = [];
  let embeddedRows: Record<string, string>[] = [];
  let selectorRows: Record<string, string>[] = [];

  if (jsonRows.length === 0 || config.strategy === 'dom' || config.strategy === 'selector') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(trimmed, 'text/html');

    embeddedRows = extractEmbeddedJson(doc);
    diagnostics.push({
      layer: 'Embedded JSON (__NEXT_DATA__ / JSON-LD)',
      detected: embeddedRows.length > 0,
      detail:
        embeddedRows.length > 0 ? `${embeddedRows.length} records found` : 'None found in snippet',
    });

    tableRows = extractBestTable(doc);
    diagnostics.push({
      layer: 'DOM <table> extractor',
      detected: tableRows.length > 0,
      detail: tableRows.length > 0 ? `${tableRows.length} table rows found` : 'No HTML tables found',
    });

    cardRows = extractRepeatingCards(doc);
    diagnostics.push({
      layer: 'Repeating card heuristic',
      detected: cardRows.length > 0,
      detail:
        cardRows.length > 0 ? `${cardRows.length} repeating items detected` : 'No repeating card groups',
    });

    if (config.strategy === 'selector' || config.rowSelector.trim()) {
      try {
        selectorRows = extractWithSelectors(doc, config.rowSelector, config.fields);
        diagnostics.push({
          layer: `CSS Selector (${config.rowSelector || 'empty'})`,
          detected: selectorRows.length > 0,
          detail:
            selectorRows.length > 0
              ? `${selectorRows.length} matched rows`
              : '0 elements matched row selector',
        });
      } catch (err) {
        diagnostics.push({
          layer: 'CSS Selector',
          detected: false,
          detail: `Invalid selector: ${err instanceof Error ? err.message : 'syntax error'}`,
        });
      }
    }
  }

  let chosenRows: Record<string, string>[] = [];
  let strategyUsed = 'No data detected';

  if (config.strategy === 'selector') {
    if (selectorRows.length > 0) {
      chosenRows = selectorRows;
      strategyUsed = `CSS Selector (${config.rowSelector})`;
    } else {
      warnings.push(
        `No elements matched "${config.rowSelector}". Switch to Auto-detect or adjust the row selector.`
      );
    }
  } else if (config.strategy === 'network') {
    if (jsonRows.length > 0) {
      chosenRows = jsonRows;
      strategyUsed = 'Network JSON Capture';
    } else if (embeddedRows.length > 0) {
      chosenRows = embeddedRows;
      strategyUsed = 'Embedded JSON (__NEXT_DATA__ / JSON-LD)';
    } else {
      warnings.push(
        'No JSON payload detected. Paste a Fetch/XHR response body or switch to Auto-detect.'
      );
    }
  } else if (config.strategy === 'dom') {
    if (tableRows.length >= cardRows.length && tableRows.length > 0) {
      chosenRows = tableRows;
      strategyUsed = 'DOM Table';
    } else if (cardRows.length > 0) {
      chosenRows = cardRows;
      strategyUsed = 'Repeating DOM Cards';
    } else {
      warnings.push('No HTML tables or repeating card groups found in this snippet.');
    }
  } else {
    // Auto-detect priority: JSON API -> Table -> Embedded JSON -> Repeating Cards -> Selector
    if (jsonRows.length > 0) {
      chosenRows = jsonRows;
      strategyUsed = 'Network JSON Capture';
    } else if (tableRows.length > 0) {
      chosenRows = tableRows;
      strategyUsed = 'DOM Table';
    } else if (embeddedRows.length > 0) {
      chosenRows = embeddedRows;
      strategyUsed = 'Embedded JSON (__NEXT_DATA__ / JSON-LD)';
    } else if (cardRows.length > 0) {
      chosenRows = cardRows;
      strategyUsed = 'Repeating DOM Cards';
    } else if (selectorRows.length > 0) {
      chosenRows = selectorRows;
      strategyUsed = `CSS Selector (${config.rowSelector})`;
    } else {
      warnings.push('Could not auto-detect structured rows. Try pasting a larger container or JSON response.');
    }
  }

  const finalized = finalizeRows(chosenRows, config);
  const csv = toCsv(finalized.rows, finalized.columns, config.delimiter, config.includeBom);

  return {
    strategyUsed,
    columns: finalized.columns,
    rows: finalized.rows,
    csv,
    diagnostics,
    warnings,
  };
}
