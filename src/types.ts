export type ScrapeStrategy = 'auto' | 'network' | 'dom' | 'selector';

export type BrowserTarget = 'chrome' | 'firefox';

export type FirefoxDataCollectionMode = 'auto' | 'none' | 'websiteContent';

export type OutputFormat = 'csv' | 'tsv' | 'json' | 'jsonl';

export type CsvDelimiter = ',' | ';';

export type ShortcutPreset = 'Ctrl+Shift+E' | 'Alt+Shift+S' | 'Ctrl+Shift+Y';

export type FieldAttribute = 'text' | 'href' | 'src' | 'value' | 'attr';

export type FieldScope = 'row' | 'page';

export type WebhookAuthType = 'none' | 'bearer' | 'header';

export type WebhookMethod = 'POST' | 'PUT';

export type WebhookPayloadMode = 'rows' | 'grouped';

export interface FilterWebhookConfig {
  enabled: boolean;
  url: string;
  method: WebhookMethod;
  authType: WebhookAuthType;
  authHeaderName?: string;
  authToken?: string;
  customHeaders?: string;
  payloadMode: WebhookPayloadMode;
  timestampKey?: string;
  groupsKey?: string;
  groupByColumn?: string;
  groupFieldMap?: string;
  itemsKey?: string;
  itemFieldMap?: string;
  coerceNumbers?: boolean;
  aggregateItems?: boolean;
  itemKeyFields?: string;
}

export interface FieldMapping {
  id: string;
  column: string;
  selector: string;
  attribute: FieldAttribute;
  attributeName?: string;
  regex?: string;
  scope?: FieldScope;
}

export interface CollectionFilter {
  id: string;
  name: string;
  enabled: boolean;
  strategy: ScrapeStrategy;
  networkUrlFilter: string;
  rowSelector: string;
  fields: FieldMapping[];
  outputFormat: OutputFormat;
  delimiter: CsvDelimiter;
  includeBom: boolean;
  deduplicateRows: boolean;
  keyColumns?: string;
  replaceMissingRows?: boolean;
  settleDelayMs: number;
  sheetName?: string;
  webhook?: FilterWebhookConfig;
}

export interface UrlRule {
  id: string;
  name: string;
  urlPattern: string;
  enabled: boolean;
  filters: CollectionFilter[];
}

export interface ExtensionConfig {
  extensionName: string;
  extensionDescription: string;
  extensionVersion: string;
  targetBrowser: BrowserTarget;
  firefoxAddonId: string;
  firefoxDataCollection: FirefoxDataCollectionMode;
  allowAllHostsPermission: boolean;
  shortcutKey: ShortcutPreset;
  minCaptureIntervalMs: number;
  maxSessionRows: number;
  clearOnBrowserRestart: boolean;
  zipFilenameTemplate: string;
  contextMenuEnabled: boolean;
  googleSheetsEnabled: boolean;
  googleSheetsWebhookUrl: string;
  urlRules: UrlRule[];
}

export interface GeneratedFile {
  path: string;
  label: string;
  language: 'json' | 'javascript' | 'html' | 'css' | 'markdown';
  description: string;
  content: string;
}

export interface ScrapeDiagnostic {
  layer: string;
  detected: boolean;
  detail: string;
}

export interface ScrapeResult {
  strategyUsed: string;
  columns: string[];
  rows: Record<string, string>[];
  csv: string;
  diagnostics: ScrapeDiagnostic[];
  warnings: string[];
}

export interface SessionEntry {
  id: string;
  urlRuleId: string;
  urlRuleName: string;
  filterId: string;
  filterName: string;
  outputFormat: OutputFormat;
  delimiter: CsvDelimiter;
  includeBom: boolean;
  strategyUsed: string;
  capturedAt: string;
  row: Record<string, string>;
}

export interface RulesExportBundle {
  schemaVersion: 1;
  exportedAt: string;
  scope: 'all' | 'single-url';
  urls: UrlRule[];
}

export type WorkspaceTab = 'configure' | 'test' | 'files' | 'guide';

export function createId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createDefaultWebhookConfig(
  overrides: Partial<FilterWebhookConfig> = {}
): FilterWebhookConfig {
  return {
    enabled: false,
    url: '',
    method: 'POST',
    authType: 'bearer',
    authHeaderName: 'X-API-Key',
    authToken: '',
    customHeaders: '',
    payloadMode: 'rows',
    timestampKey: 'captured_at',
    groupsKey: 'records',
    groupByColumn: '',
    groupFieldMap: '',
    itemsKey: 'items',
    itemFieldMap: '',
    coerceNumbers: true,
    aggregateItems: false,
    itemKeyFields: '',
    ...overrides,
  };
}

export function createDefaultFilter(overrides: Partial<CollectionFilter> = {}): CollectionFilter {
  return {
    id: createId('flt'),
    name: 'New Filter',
    enabled: true,
    strategy: 'auto',
    networkUrlFilter: '',
    rowSelector: '.item, .product-card',
    fields: [
      { id: createId('fld'), column: 'title', selector: 'h3, .title', attribute: 'text' },
      { id: createId('fld'), column: 'value', selector: '.price, .value', attribute: 'text' },
      { id: createId('fld'), column: 'link', selector: 'a', attribute: 'href' },
    ],
    outputFormat: 'csv',
    delimiter: ',',
    includeBom: true,
    deduplicateRows: true,
    keyColumns: '',
    replaceMissingRows: true,
    settleDelayMs: 700,
    sheetName: '',
    ...overrides,
  };
}

export function createDefaultUrlRule(overrides: Partial<UrlRule> = {}): UrlRule {
  return {
    id: createId('url'),
    name: 'New Website',
    urlPattern: 'https://example.com/*',
    enabled: true,
    filters: [createDefaultFilter({ name: 'Main Data' })],
    ...overrides,
  };
}

export const DEFAULT_CONFIG: ExtensionConfig = {
  extensionName: 'PageRelay Collector',
  extensionDescription:
    'Collects website content using configurable rules, exporting data as a ZIP archive or sending it to a remote server on request.',
  extensionVersion: '0.1.0',
  targetBrowser: 'chrome',
  firefoxAddonId: '{8f4aa1fc-c71a-43ef-a9be-029bd2880683}',
  firefoxDataCollection: 'websiteContent',
  allowAllHostsPermission: true,
  shortcutKey: 'Ctrl+Shift+E',
  minCaptureIntervalMs: 1500,
  maxSessionRows: 25000,
  clearOnBrowserRestart: false,
  zipFilenameTemplate: 'pagerelay-{{date}}-{{rows}}-rows.zip',
  contextMenuEnabled: true,
  googleSheetsEnabled: false,
  googleSheetsWebhookUrl: '',
  urlRules: [
    {
      id: 'url_store_demo',
      name: 'Store Catalog',
      urlPattern: 'https://store.example.com/*',
      enabled: true,
      filters: [
        {
          id: 'flt_store_cards',
          name: 'Product Cards',
          enabled: true,
          strategy: 'selector',
          networkUrlFilter: '',
          rowSelector: '.product-card',
          fields: [
            { id: 'fld_1', column: 'name', selector: 'h3', attribute: 'text' },
            { id: 'fld_2', column: 'brand', selector: '.brand', attribute: 'text' },
            { id: 'fld_3', column: 'price', selector: '.price', attribute: 'text' },
            { id: 'fld_4', column: 'stock', selector: '.stock', attribute: 'text' },
            { id: 'fld_5', column: 'link', selector: 'a', attribute: 'href' },
          ],
          outputFormat: 'csv',
          delimiter: ',',
          includeBom: true,
          deduplicateRows: true,
          keyColumns: '',
          replaceMissingRows: true,
          settleDelayMs: 700,
          sheetName: 'Product Cards',
        },
        {
          id: 'flt_store_api',
          name: 'Catalog API',
          enabled: true,
          strategy: 'network',
          networkUrlFilter: '/api/',
          rowSelector: '',
          fields: [],
          outputFormat: 'json',
          delimiter: ',',
          includeBom: false,
          deduplicateRows: true,
          keyColumns: '',
          replaceMissingRows: true,
          settleDelayMs: 500,
          sheetName: 'Catalog API',
        },
      ],
    },
    {
      id: 'url_metrics_demo',
      name: 'Analytics Dashboard',
      urlPattern: 'https://metrics.example.org/*',
      enabled: true,
      filters: [
        {
          id: 'flt_metrics_table',
          name: 'Fulfillment Table',
          enabled: true,
          strategy: 'dom',
          networkUrlFilter: '',
          rowSelector: '',
          fields: [],
          outputFormat: 'tsv',
          delimiter: ',',
          includeBom: false,
          deduplicateRows: true,
          keyColumns: '',
          replaceMissingRows: true,
          settleDelayMs: 700,
          sheetName: 'Fulfillment Table',
        },
      ],
    },
  ],
};
