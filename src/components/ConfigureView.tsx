import { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Download,
  FolderOpen,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  BrowserTarget,
  CollectionFilter,
  CsvDelimiter,
  ExtensionConfig,
  FieldAttribute,
  FieldScope,
  FilterWebhookConfig,
  OutputFormat,
  ScrapeStrategy,
  ShortcutPreset,
  UrlRule,
  WebhookAuthType,
  WebhookMethod,
  WebhookPayloadMode,
} from '../types';
import {
  getEffectiveFirefoxAddonId,
  getEffectiveFirefoxDataCollection,
  isValidFirefoxAddonId,
  normalizeExtensionVersion,
} from '../lib/extensionGenerator';
import {
  createDefaultFilter,
  createDefaultUrlRule,
  createDefaultWebhookConfig,
  createId,
} from '../types';
import {
  buildAllRulesExport,
  buildSingleUrlExport,
  getFormatExtension,
  mergeImportedRules,
  parseImportedRules,
  slugifySegment,
} from '../lib/ruleUtils';
import { triggerJsonDownload } from '../lib/zipBuilder';

interface ConfigureViewProps {
  config: ExtensionConfig;
  fileCount: number;
  onChange: (next: ExtensionConfig) => void;
  onReset: () => void;
  onOpenTestBench: () => void;
  onOpenFiles: () => void;
  onOpenGuide: () => void;
}

const STRATEGIES: { value: ScrapeStrategy; label: string }[] = [
  { value: 'auto', label: 'Auto-detect' },
  { value: 'network', label: 'Network JSON' },
  { value: 'dom', label: 'DOM Observer' },
  { value: 'selector', label: 'CSS Selector' },
];

const FORMATS: { value: OutputFormat; label: string }[] = [
  { value: 'csv', label: 'CSV (.csv)' },
  { value: 'tsv', label: 'TSV (.tsv)' },
  { value: 'json', label: 'JSON (.json)' },
  { value: 'jsonl', label: 'JSONL (.jsonl)' },
];

const SHORTCUTS: ShortcutPreset[] = ['Ctrl+Shift+E', 'Alt+Shift+S', 'Ctrl+Shift+Y'];

export function ConfigureView({
  config,
  fileCount,
  onChange,
  onReset,
  onOpenTestBench,
  onOpenFiles,
  onOpenGuide,
}: ConfigureViewProps) {
  const [expandedIds, setExpandedIds] = useState<string[]>(() =>
    config.urlRules[0] ? [config.urlRules[0].id] : []
  );
  const [notice, setNotice] = useState<{ text: string; isError?: boolean } | null>(null);
  const mergeInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  function showNotice(text: string, isError = false) {
    setNotice({ text, isError });
    setTimeout(() => setNotice(null), 4000);
  }

  function update<K extends keyof ExtensionConfig>(key: K, value: ExtensionConfig[K]) {
    onChange({ ...config, [key]: value });
  }

  function toggleExpanded(id: string) {
    setExpandedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function handleAddUrlRule() {
    const newRule = createDefaultUrlRule();
    update('urlRules', [...config.urlRules, newRule]);
    setExpandedIds((prev) => [...prev, newRule.id]);
  }

  function updateUrlRule(ruleId: string, patch: Partial<UrlRule>) {
    update(
      'urlRules',
      config.urlRules.map((r) => (r.id === ruleId ? { ...r, ...patch } : r))
    );
  }

  function deleteUrlRule(ruleId: string) {
    update(
      'urlRules',
      config.urlRules.filter((r) => r.id !== ruleId)
    );
  }

  function addFilter(ruleId: string) {
    const newFilter = createDefaultFilter({
      name: 'New Filter',
      outputFormat: 'csv',
    });
    update(
      'urlRules',
      config.urlRules.map((r) =>
        r.id === ruleId ? { ...r, filters: [...r.filters, newFilter] } : r
      )
    );
    if (!expandedIds.includes(ruleId)) {
      setExpandedIds((prev) => [...prev, ruleId]);
    }
  }

  function updateFilter(
    ruleId: string,
    filterId: string,
    patch: Partial<CollectionFilter>
  ) {
    update(
      'urlRules',
      config.urlRules.map((r) =>
        r.id === ruleId
          ? {
              ...r,
              filters: r.filters.map((f) => (f.id === filterId ? { ...f, ...patch } : f)),
            }
          : r
      )
    );
  }

  function deleteFilter(ruleId: string, filterId: string) {
    update(
      'urlRules',
      config.urlRules.map((r) =>
        r.id === ruleId
          ? { ...r, filters: r.filters.filter((f) => f.id !== filterId) }
          : r
      )
    );
  }

  function addField(ruleId: string, filter: CollectionFilter) {
    updateFilter(ruleId, filter.id, {
      fields: [
        ...filter.fields,
        { id: createId('fld'), column: `field_${filter.fields.length + 1}`, selector: '', attribute: 'text' },
      ],
    });
  }

  function updateField(
    ruleId: string,
    filter: CollectionFilter,
    fieldId: string,
    patch: Partial<CollectionFilter['fields'][number]>
  ) {
    updateFilter(ruleId, filter.id, {
      fields: filter.fields.map((fld) => (fld.id === fieldId ? { ...fld, ...patch } : fld)),
    });
  }

  function deleteField(ruleId: string, filter: CollectionFilter, fieldId: string) {
    updateFilter(ruleId, filter.id, {
      fields: filter.fields.filter((fld) => fld.id !== fieldId),
    });
  }

  function handleExportAll() {
    triggerJsonDownload(buildAllRulesExport(config.urlRules), 'pagerelay-rules-all.json');
    showNotice(`Exported ${config.urlRules.length} URL rule(s) to pagerelay-rules-all.json.`);
  }

  function handleExportSingle(rule: UrlRule) {
    const filename = `pagerelay-url-${slugifySegment(rule.name, 'rule')}.json`;
    triggerJsonDownload(buildSingleUrlExport(rule), filename);
    showNotice(`Exported "${rule.name}" (${rule.filters.length} filters) to ${filename}.`);
  }

  async function handleImportFile(file: File | undefined, mode: 'merge' | 'replace') {
    if (!file) return;
    const text = await file.text();
    const parsed = parseImportedRules(text);
    if (!parsed.ok) {
      showNotice(parsed.error, true);
      return;
    }

    const nextRules =
      mode === 'replace'
        ? mergeImportedRules([], parsed.urls)
        : mergeImportedRules(config.urlRules, parsed.urls);

    update('urlRules', nextRules);
    const totalFilters = parsed.urls.reduce((sum, u) => sum + u.filters.length, 0);
    setExpandedIds((prev) => Array.from(new Set([...prev, ...nextRules.slice(-parsed.urls.length).map((u) => u.id)])));
    showNotice(
      `${mode === 'replace' ? 'Replaced rules with' : 'Imported'} ${parsed.urls.length} URL rule(s) (${totalFilters} filters).`
    );
  }

  const totalFilters = useMemo(
    () => config.urlRules.reduce((sum, u) => sum + u.filters.length, 0),
    [config.urlRules]
  );

  // Live preview of grouped ZIP structure
  const zipTreePreview = useMemo(() => {
    const usedFolders = new Set<string>();
    return config.urlRules
      .filter((u) => u.enabled)
      .map((u) => {
        let folder = slugifySegment(u.name || u.urlPattern, 'url');
        let n = 2;
        while (usedFolders.has(folder)) {
          folder = `${slugifySegment(u.name || u.urlPattern, 'url')}-${n}`;
          n += 1;
        }
        usedFolders.add(folder);

        const usedFiles = new Set<string>();
        const files = u.filters
          .filter((f) => f.enabled)
          .map((f) => {
            const base = slugifySegment(f.name, 'filter');
            let candidate = base;
            let k = 2;
            while (usedFiles.has(candidate)) {
              candidate = `${base}-${k}`;
              k += 1;
            }
            usedFiles.add(candidate);
            return {
              name: `${candidate}.${getFormatExtension(f.outputFormat)}`,
              format: f.outputFormat,
              strategy: f.strategy,
            };
          });

        return { id: u.id, folder, files };
      });
  }, [config.urlRules]);

  return (
    <div className="mx-auto max-w-[1320px] px-6 py-10 lg:px-8">
      <div className="mb-10 flex flex-col gap-4 border-b border-slate-200 pb-8 md:flex-row md:items-end md:justify-between">
        <div className="max-w-2xl">
          <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] font-bold tracking-tight text-slate-900 [text-wrap:balance]">
            Manage collection filters by URL
          </h1>
          <p className="mt-2.5 text-[15px] leading-relaxed text-slate-600">
            Group multiple passive filters under each URL, choose each filter&apos;s output format
            (<span className="font-mono text-[13px] text-slate-800">CSV, TSV, JSON, JSONL</span>),
            export or import rules anytime, and download everything grouped inside one ZIP archive.
          </p>
        </div>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex shrink-0 items-center gap-1.5 self-start whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 md:self-auto"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Reset defaults
        </button>
      </div>

      <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-10">
          {/* Section 1: Global Extension & Archive Settings */}
          <section className="space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  01. Extension &amp; archive settings
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Strictly passive and local: zero outbound requests, scrolling, or button clicks on
                  target websites.
                </p>
              </div>

              <div
                className="inline-flex shrink-0 items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5"
                role="group"
                aria-label="Target browser"
              >
                {(['chrome', 'firefox'] as BrowserTarget[]).map((target) => {
                  const active = config.targetBrowser === target;
                  return (
                    <button
                      key={target}
                      type="button"
                      onClick={() => update('targetBrowser', target)}
                      className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold capitalize transition-colors ${
                        active
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {target}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <label className="block text-xs font-semibold text-slate-700">
                Extension name
                <input
                  type="text"
                  value={config.extensionName}
                  onChange={(e) => update('extensionName', e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                ZIP download shortcut
                <select
                  value={config.shortcutKey}
                  onChange={(e) => update('shortcutKey', e.target.value as ShortcutPreset)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  {SHORTCUTS.map((sc) => (
                    <option key={sc} value={sc}>
                      {sc} (Cmd on macOS)
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                ZIP filename template
                <input
                  type="text"
                  value={config.zipFilenameTemplate}
                  onChange={(e) => update('zipFilenameTemplate', e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs font-normal text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-700">
                Capture throttle (ms)
                <input
                  type="number"
                  min={300}
                  max={15000}
                  step={200}
                  value={config.minCaptureIntervalMs}
                  onChange={(e) => update('minCaptureIntervalMs', Number(e.target.value) || 1500)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs font-normal tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                Max session rows (across all URLs)
                <input
                  type="number"
                  min={100}
                  max={100000}
                  step={500}
                  value={config.maxSessionRows}
                  onChange={(e) => update('maxSessionRows', Number(e.target.value) || 25000)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs font-normal tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-6">
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={config.allowAllHostsPermission}
                  onChange={(e) => update('allowAllHostsPermission', e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                Allow importing new URLs later without rebuilding
              </label>

              <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={config.contextMenuEnabled}
                  onChange={(e) => update('contextMenuEnabled', e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                Right-click Download &amp; Clear menu
              </label>

              <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={config.clearOnBrowserRestart}
                  onChange={(e) => update('clearOnBrowserRestart', e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                Auto-clear on browser restart
              </label>
            </div>

            {config.targetBrowser === 'firefox' && (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Firefox signing &amp; Mozilla Add-on metadata
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Required for permanent self-distributed signing on{' '}
                    <span className="font-mono text-slate-700">addons.mozilla.org</span> (unlisted
                    channel, Firefox 140+).
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-[120px_minmax(0,1fr)_220px]">
                  <label className="block text-xs font-semibold text-slate-700">
                    Version (SemVer)
                    <input
                      type="text"
                      value={config.extensionVersion}
                      onChange={(e) => update('extensionVersion', e.target.value)}
                      placeholder="0.1.0"
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs font-normal tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </label>

                  <label className="block text-xs font-semibold text-slate-700">
                    Add-on ID (<span className="font-mono font-normal">gecko.id</span>)
                    <div className="mt-1.5 flex gap-2">
                      <input
                        type="text"
                        value={config.firefoxAddonId}
                        onChange={(e) => update('firefoxAddonId', e.target.value)}
                        placeholder={getEffectiveFirefoxAddonId({ ...config, firefoxAddonId: '' })}
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs font-normal text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const id =
                            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                              ? `{${crypto.randomUUID()}}`
                              : `{${Date.now().toString(16).padStart(8, '0')}-0000-4000-8000-${Math.random().toString(16).slice(2, 14).padEnd(12, '0')}}`;
                          update('firefoxAddonId', id);
                        }}
                        className="shrink-0 whitespace-nowrap rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        Generate UUID
                      </button>
                    </div>
                  </label>

                  <div className="block text-xs font-semibold text-slate-700">
                    Data collection
                    <div className="mt-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs font-normal text-slate-800">
                      websiteContent
                    </div>
                  </div>
                </div>

                {(() => {
                  const versionTrimmed = config.extensionVersion.trim();
                  const versionValid = /^\d+(\.\d+){0,3}$/.test(versionTrimmed);
                  const rawId = config.firefoxAddonId.trim();
                  const idValid = !rawId || isValidFirefoxAddonId(rawId);
                  const effectiveId = getEffectiveFirefoxAddonId(config);
                  return (
                    <div className="space-y-1 text-[11px] leading-relaxed text-slate-500">
                      {!versionValid && (
                        <p className="font-medium text-amber-700">
                          Version must be 1–4 dot-separated numbers (e.g. 0.1.0). Falling back to{' '}
                          <span className="font-mono">{normalizeExtensionVersion(versionTrimmed)}</span>.
                        </p>
                      )}
                      {!idValid && (
                        <p className="font-medium text-amber-700">
                          Invalid ID format — falling back to{' '}
                          <span className="font-mono">{effectiveId}</span>.
                        </p>
                      )}
                      <p>
                        Manifest always declares{' '}
                        <span className="font-mono text-slate-700">
                          data_collection_permissions.required: [&quot;websiteContent&quot;]
                        </span>
                        . Keep the Add-on ID identical across updates and increment{' '}
                        <strong>Version</strong> before each new signing upload.
                      </p>
                    </div>
                  );
                })()}
              </div>
            )}

            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-900">
                <input
                  type="checkbox"
                  checked={config.googleSheetsEnabled}
                  onChange={(e) => update('googleSheetsEnabled', e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                Enable posting collected data to Google Sheets
              </label>

              {config.googleSheetsEnabled && (
                <div className="space-y-2 pl-6">
                  <label className="block text-xs font-semibold text-slate-700">
                    Google Sheets Web App URL
                    <input
                      type="url"
                      value={config.googleSheetsWebhookUrl}
                      onChange={(e) => update('googleSheetsWebhookUrl', e.target.value)}
                      placeholder="https://script.google.com/macros/s/.../exec"
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs font-normal text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                    />
                  </label>
                  {(() => {
                    const url = config.googleSheetsWebhookUrl.trim();
                    if (!url) {
                      return (
                        <p className="text-xs font-medium text-amber-700">
                          Paste your deployed Apps Script <span className="font-mono">/exec</span>{' '}
                          URL to enable posting.
                        </p>
                      );
                    }
                    if (!/^https:\/\//i.test(url)) {
                      return (
                        <p className="text-xs font-medium text-red-700">
                          URL must start with <span className="font-mono">https://</span>.
                        </p>
                      );
                    }
                    if (/docs\.google\.com\/spreadsheets/i.test(url)) {
                      return (
                        <p className="text-xs font-medium text-red-700">
                          That is the spreadsheet link, not the Apps Script Web App URL. Deploy{' '}
                          <span className="font-mono">apps-script/Code.gs</span> and copy the{' '}
                          <span className="font-mono">/exec</span> URL.
                        </p>
                      );
                    }
                    if (/\/dev(\?|$)/i.test(url)) {
                      return (
                        <p className="text-xs font-medium text-amber-700">
                          Use the deployed <span className="font-mono">/exec</span> URL instead of{' '}
                          <span className="font-mono">/dev</span>.
                        </p>
                      );
                    }
                    return null;
                  })()}
                  <p className="text-xs leading-relaxed text-slate-500">
                    Only sent when you click <strong>Post to Sheet</strong> in the extension popup or
                    right-click menu. Each filter overwrites its own tab using{' '}
                    <span className="font-mono text-slate-700">apps-script/Code.gs</span> so
                    formulas referencing that sheet stay linked and recalculate automatically.
                  </p>
                </div>
              )}
            </div>
          </section>

          <hr className="border-slate-200" />

          {/* Section 2: URLs & Multiple Filters per URL */}
          <section className="space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  02. URLs &amp; collection filters
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  <span className="font-mono tabular-nums">{config.urlRules.length}</span> URLs ·{' '}
                  <span className="font-mono tabular-nums">{totalFilters}</span> filters configured
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddUrlRule}
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add URL
                </button>

                <button
                  type="button"
                  onClick={handleExportAll}
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Export all
                </button>

                <button
                  type="button"
                  onClick={() => mergeInputRef.current?.click()}
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Import merge
                </button>

                <button
                  type="button"
                  onClick={() => replaceInputRef.current?.click()}
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Import replace
                </button>

                <input
                  ref={mergeInputRef}
                  type="file"
                  accept=".json"
                  className="hidden"
                  onChange={(e) => {
                    handleImportFile(e.target.files?.[0], 'merge');
                    e.target.value = '';
                  }}
                />
                <input
                  ref={replaceInputRef}
                  type="file"
                  accept=".json"
                  className="hidden"
                  onChange={(e) => {
                    handleImportFile(e.target.files?.[0], 'replace');
                    e.target.value = '';
                  }}
                />
              </div>
            </div>

            {notice && (
              <div
                className={`rounded-xl border px-4 py-2.5 text-xs font-medium ${
                  notice.isError
                    ? 'border-red-200 bg-red-50 text-red-800'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                }`}
              >
                {notice.text}
              </div>
            )}

            {config.urlRules.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
                <p className="text-sm font-medium text-slate-700">No URL rules configured yet.</p>
                <p className="mt-1 text-xs text-slate-500">
                  Add a website URL or import a previously exported rules JSON file.
                </p>
                <button
                  type="button"
                  onClick={handleAddUrlRule}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add first URL
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {config.urlRules.map((rule) => {
                  const isOpen = expandedIds.includes(rule.id);
                  return (
                    <div
                      key={rule.id}
                      className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                    >
                      {/* URL Header */}
                      <div className="flex flex-wrap items-center gap-3 bg-slate-50/70 px-4 py-3">
                        <button
                          type="button"
                          onClick={() => toggleExpanded(rule.id)}
                          aria-label={isOpen ? 'Collapse URL rule' : 'Expand URL rule'}
                          className="text-slate-500 hover:text-slate-900"
                        >
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>

                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={(e) => updateUrlRule(rule.id, { enabled: e.target.checked })}
                          aria-label={`Enable ${rule.name}`}
                          className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                        />

                        <input
                          type="text"
                          value={rule.name}
                          onChange={(e) => updateUrlRule(rule.id, { name: e.target.value })}
                          placeholder="URL label"
                          aria-label="URL rule name"
                          className="min-w-[140px] flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-sm font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
                        />

                        <input
                          type="text"
                          value={rule.urlPattern}
                          onChange={(e) => updateUrlRule(rule.id, { urlPattern: e.target.value })}
                          placeholder="https://example.com/*"
                          aria-label="URL match pattern"
                          className="min-w-[200px] flex-[1.4] rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
                        />

                        <span className="text-xs tabular-nums text-slate-500 whitespace-nowrap">
                          {rule.filters.length} {rule.filters.length === 1 ? 'filter' : 'filters'}
                        </span>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => addFilter(rule.id)}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Plus className="h-3 w-3" aria-hidden="true" />
                            Filter
                          </button>

                          <button
                            type="button"
                            onClick={() => handleExportSingle(rule)}
                            title="Export this URL and its filters as JSON"
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Download className="h-3 w-3" aria-hidden="true" />
                            Export
                          </button>

                          <button
                            type="button"
                            onClick={() => deleteUrlRule(rule.id)}
                            aria-label={`Remove ${rule.name}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {/* Expanded Filters List */}
                      {isOpen && (
                        <div className="divide-y divide-slate-100 px-5 py-2">
                          {rule.filters.length === 0 ? (
                            <p className="py-4 text-xs text-slate-500">
                              No filters on this URL yet. Click <strong>+ Filter</strong> to add one.
                            </p>
                          ) : (
                            rule.filters.map((filter) => (
                              <div key={filter.id} className="space-y-3 py-4">
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[20px_1.2fr_140px_130px_32px] sm:items-end">
                                  <input
                                    type="checkbox"
                                    checked={filter.enabled}
                                    onChange={(e) =>
                                      updateFilter(rule.id, filter.id, { enabled: e.target.checked })
                                    }
                                    aria-label={`Enable filter ${filter.name}`}
                                    className="mb-2 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                                  />

                                  <label className="block text-[11px] font-semibold text-slate-600">
                                    Filter name
                                    <input
                                      type="text"
                                      value={filter.name}
                                      onChange={(e) =>
                                        updateFilter(rule.id, filter.id, { name: e.target.value })
                                      }
                                      className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                                    />
                                  </label>

                                  <label className="block text-[11px] font-semibold text-slate-600">
                                    Strategy
                                    <select
                                      value={filter.strategy}
                                      onChange={(e) =>
                                        updateFilter(rule.id, filter.id, {
                                          strategy: e.target.value as ScrapeStrategy,
                                        })
                                      }
                                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-normal text-slate-900 focus:border-blue-600 focus:outline-none"
                                    >
                                      {STRATEGIES.map((s) => (
                                        <option key={s.value} value={s.value}>
                                          {s.label}
                                        </option>
                                      ))}
                                    </select>
                                  </label>

                                  <label className="block text-[11px] font-semibold text-slate-600">
                                    Output format
                                    <select
                                      value={filter.outputFormat}
                                      onChange={(e) =>
                                        updateFilter(rule.id, filter.id, {
                                          outputFormat: e.target.value as OutputFormat,
                                        })
                                      }
                                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                                    >
                                      {FORMATS.map((fmt) => (
                                        <option key={fmt.value} value={fmt.value}>
                                          {fmt.label}
                                        </option>
                                      ))}
                                    </select>
                                  </label>

                                  <button
                                    type="button"
                                    onClick={() => deleteFilter(rule.id, filter.id)}
                                    aria-label={`Remove filter ${filter.name}`}
                                    className="mb-0.5 inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-700"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </div>

                                {/* Strategy-specific fields */}
                                {(filter.strategy === 'auto' || filter.strategy === 'network') && (
                                  <label className="block pl-7 text-[11px] font-semibold text-slate-600">
                                    Network URL filter (optional substring)
                                    <input
                                      type="text"
                                      value={filter.networkUrlFilter}
                                      onChange={(e) =>
                                        updateFilter(rule.id, filter.id, {
                                          networkUrlFilter: e.target.value,
                                        })
                                      }
                                      placeholder="e.g. /api/catalog or graphql"
                                      className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs font-normal text-slate-900 focus:border-blue-600 focus:outline-none"
                                    />
                                  </label>
                                )}

                                {filter.strategy === 'selector' && (
                                  <div className="space-y-3 pl-7">
                                    <label className="block text-[11px] font-semibold text-slate-600">
                                      Repeating row CSS selector
                                      <input
                                        type="text"
                                        value={filter.rowSelector}
                                        onChange={(e) =>
                                          updateFilter(rule.id, filter.id, {
                                            rowSelector: e.target.value,
                                          })
                                        }
                                        placeholder=".product-card or table tbody tr"
                                        className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs font-normal text-slate-900 focus:border-blue-600 focus:outline-none"
                                      />
                                    </label>

                                    <div className="space-y-2">
                                      <div className="flex items-center justify-between text-[11px]">
                                        <span className="font-semibold text-slate-600">
                                          Column mappings
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => addField(rule.id, filter)}
                                          className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:text-blue-800"
                                        >
                                          <Plus className="h-3 w-3" aria-hidden="true" />
                                          Add column
                                        </button>
                                      </div>

                                      {filter.fields.map((fld) => (
                                        <div key={fld.id} className="space-y-1.5">
                                          <div className="grid grid-cols-[1fr_1.3fr_74px_92px_28px] items-center gap-2">
                                            <input
                                              type="text"
                                              value={fld.column}
                                              onChange={(e) =>
                                                updateField(rule.id, filter, fld.id, {
                                                  column: e.target.value,
                                                })
                                              }
                                              placeholder="column"
                                              className="rounded-md border border-slate-300 px-2 py-1 font-mono text-[11px] focus:border-blue-600 focus:outline-none"
                                            />
                                            <input
                                              type="text"
                                              value={fld.selector}
                                              onChange={(e) =>
                                                updateField(rule.id, filter, fld.id, {
                                                  selector: e.target.value,
                                                })
                                              }
                                              placeholder={
                                                fld.scope === 'page'
                                                  ? 'Page selector (e.g. h2)'
                                                  : 'CSS selector (blank = row)'
                                              }
                                              className="rounded-md border border-slate-300 px-2 py-1 font-mono text-[11px] focus:border-blue-600 focus:outline-none"
                                            />
                                            <select
                                              value={fld.scope ?? 'row'}
                                              onChange={(e) =>
                                                updateField(rule.id, filter, fld.id, {
                                                  scope: e.target.value as FieldScope,
                                                })
                                              }
                                              title="Search inside each row or once on the whole page"
                                              className="rounded-md border border-slate-300 bg-white px-1.5 py-1 text-[11px] focus:border-blue-600 focus:outline-none"
                                            >
                                              <option value="row">Row</option>
                                              <option value="page">Page</option>
                                            </select>
                                            <select
                                              value={fld.attribute}
                                              onChange={(e) =>
                                                updateField(rule.id, filter, fld.id, {
                                                  attribute: e.target.value as FieldAttribute,
                                                })
                                              }
                                              className="rounded-md border border-slate-300 bg-white px-1.5 py-1 text-[11px] focus:border-blue-600 focus:outline-none"
                                            >
                                              <option value="text">Text</option>
                                              <option value="href">href</option>
                                              <option value="src">src</option>
                                              <option value="value">value</option>
                                              <option value="attr">attr...</option>
                                            </select>
                                            <button
                                              type="button"
                                              onClick={() => deleteField(rule.id, filter, fld.id)}
                                              aria-label="Remove column"
                                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                            >
                                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                                            </button>
                                          </div>
                                          <div
                                            className={`grid gap-2 pr-9 ${
                                              fld.attribute === 'attr'
                                                ? 'grid-cols-[160px_1fr]'
                                                : 'grid-cols-1'
                                            }`}
                                          >
                                            {fld.attribute === 'attr' && (
                                              <input
                                                type="text"
                                                value={fld.attributeName ?? ''}
                                                onChange={(e) =>
                                                  updateField(rule.id, filter, fld.id, {
                                                    attributeName: e.target.value,
                                                  })
                                                }
                                                placeholder="attr name (aria-valuenow)"
                                                className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-700 focus:border-blue-600 focus:bg-white focus:outline-none"
                                              />
                                            )}
                                            <input
                                              type="text"
                                              value={fld.regex ?? ''}
                                              onChange={(e) =>
                                                updateField(rule.id, filter, fld.id, {
                                                  regex: e.target.value,
                                                })
                                              }
                                              placeholder="Optional regex (extracts group 1, e.g. ^(\S+) )"
                                              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-700 focus:border-blue-600 focus:bg-white focus:outline-none"
                                            />
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                {/* Per-filter format & observer options */}
                                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pl-7 text-xs text-slate-600">
                                  <label className="inline-flex items-center gap-1.5">
                                    <span>Settle</span>
                                    <input
                                      type="number"
                                      min={250}
                                      max={5000}
                                      step={100}
                                      value={filter.settleDelayMs}
                                      onChange={(e) =>
                                        updateFilter(rule.id, filter.id, {
                                          settleDelayMs: Number(e.target.value) || 700,
                                        })
                                      }
                                      className="w-20 rounded border border-slate-300 px-2 py-1 font-mono text-[11px] tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                                    />
                                    <span>ms</span>
                                  </label>

                                  {filter.outputFormat === 'csv' && (
                                    <>
                                      <label className="inline-flex items-center gap-1.5">
                                        <span>Delimiter</span>
                                        <select
                                          value={filter.delimiter}
                                          onChange={(e) =>
                                            updateFilter(rule.id, filter.id, {
                                              delimiter: e.target.value as CsvDelimiter,
                                            })
                                          }
                                          className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none"
                                        >
                                          <option value=",">Comma (,)</option>
                                          <option value=";">Semicolon (;)</option>
                                        </select>
                                      </label>

                                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                                        <input
                                          type="checkbox"
                                          checked={filter.includeBom}
                                          onChange={(e) =>
                                            updateFilter(rule.id, filter.id, {
                                              includeBom: e.target.checked,
                                            })
                                          }
                                          className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                                        />
                                        Excel BOM
                                      </label>
                                    </>
                                  )}

                                  {config.googleSheetsEnabled && (
                                    <label className="inline-flex items-center gap-1.5">
                                      <span>Sheet tab</span>
                                      <input
                                        type="text"
                                        value={filter.sheetName ?? ''}
                                        onChange={(e) =>
                                          updateFilter(rule.id, filter.id, {
                                            sheetName: e.target.value,
                                          })
                                        }
                                        placeholder={filter.name || 'Filter name'}
                                        className="w-40 rounded border border-slate-300 px-2 py-1 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none"
                                      />
                                    </label>
                                  )}

                                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                                    <input
                                      type="checkbox"
                                      checked={filter.deduplicateRows}
                                      onChange={(e) =>
                                        updateFilter(rule.id, filter.id, {
                                          deduplicateRows: e.target.checked,
                                        })
                                      }
                                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                                    />
                                    Dedupe (keep latest)
                                  </label>

                                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                                    <input
                                      type="checkbox"
                                      checked={filter.replaceMissingRows !== false}
                                      onChange={(e) =>
                                        updateFilter(rule.id, filter.id, {
                                          replaceMissingRows: e.target.checked,
                                        })
                                      }
                                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                                    />
                                    Delete missing on re-scan
                                  </label>

                                  <label className="inline-flex items-center gap-1.5">
                                    <span>Key cols</span>
                                    <input
                                      type="text"
                                      value={filter.keyColumns ?? ''}
                                      onChange={(e) =>
                                        updateFilter(rule.id, filter.id, {
                                          keyColumns: e.target.value,
                                        })
                                      }
                                      placeholder="auto (non-numeric)"
                                      className="w-36 rounded border border-slate-300 px-2 py-1 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none"
                                    />
                                  </label>
                                </div>

                                {/* Per-filter JSON API / Webhook POST */}
                                <div className="ml-7 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
                                      <input
                                        type="checkbox"
                                        checked={Boolean(filter.webhook?.enabled)}
                                        onChange={(e) => {
                                          const current =
                                            filter.webhook ?? createDefaultWebhookConfig();
                                          updateFilter(rule.id, filter.id, {
                                            webhook: {
                                              ...current,
                                              enabled: e.target.checked,
                                            },
                                          });
                                        }}
                                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                                      />
                                      POST JSON snapshot to Webhook API
                                    </label>
                                    {filter.webhook?.enabled && (
                                      <span className="font-mono text-[10px] text-slate-500">
                                        {filter.webhook.method} ·{' '}
                                        {filter.webhook.payloadMode === 'grouped'
                                          ? 'grouped'
                                          : 'rows'}
                                      </span>
                                    )}
                                  </div>

                                  {filter.webhook?.enabled && (() => {
                                    const wh: FilterWebhookConfig = {
                                      ...createDefaultWebhookConfig(),
                                      ...filter.webhook,
                                    };
                                    const patchWebhook = (patch: Partial<FilterWebhookConfig>) =>
                                      updateFilter(rule.id, filter.id, {
                                        webhook: { ...wh, ...patch },
                                      });
                                    const trimmedUrl = wh.url.trim();
                                    let urlWarning = '';
                                    if (trimmedUrl) {
                                      try {
                                        const parsed = new URL(trimmedUrl);
                                        if (parsed.protocol !== 'https:') {
                                          urlWarning = 'Endpoint URL must start with https://.';
                                        }
                                      } catch {
                                        urlWarning = 'Enter a valid https:// endpoint URL.';
                                      }
                                    }
                                    const headerNameWarning =
                                      wh.authType === 'header' &&
                                      wh.authHeaderName &&
                                      !/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(
                                        wh.authHeaderName.trim()
                                      )
                                        ? 'Auth header name contains invalid characters.'
                                        : '';
                                    const bearerPrefixNotice =
                                      wh.authType === 'bearer' &&
                                      /^Bearer\s+/i.test((wh.authToken ?? '').trim())
                                        ? 'Leading "Bearer " prefix is stripped automatically.'
                                        : '';
                                    const badHeaderLine = (wh.customHeaders ?? '')
                                      .split(/\r?\n/)
                                      .find((line) => {
                                        const t = line.trim();
                                        if (!t) return false;
                                        const idx = t.indexOf(':');
                                        return (
                                          idx <= 0 ||
                                          !t.slice(idx + 1).trim() ||
                                          !/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(
                                            t.slice(0, idx).trim()
                                          )
                                        );
                                      });
                                    const customHeaderWarning = badHeaderLine
                                      ? `Invalid header line "${badHeaderLine.trim().slice(0, 40)}" — use "Header-Name: value".`
                                      : '';

                                    return (
                                      <div className="mt-3 space-y-2.5 text-xs">
                                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[100px_minmax(0,1fr)]">
                                          <label className="block">
                                            <span className="mb-1 block text-[11px] font-medium text-slate-600">
                                              Method
                                            </span>
                                            <select
                                              value={wh.method}
                                              onChange={(e) =>
                                                patchWebhook({
                                                  method: e.target.value as WebhookMethod,
                                                })
                                              }
                                              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                                            >
                                              <option value="POST">POST</option>
                                              <option value="PUT">PUT</option>
                                            </select>
                                          </label>
                                          <label className="block">
                                            <span className="mb-1 block text-[11px] font-medium text-slate-600">
                                              Endpoint URL
                                            </span>
                                            <input
                                              type="url"
                                              value={wh.url}
                                              onChange={(e) =>
                                                patchWebhook({ url: e.target.value })
                                              }
                                              placeholder="https://api.example.com/v1/snapshot"
                                              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none"
                                            />
                                          </label>
                                        </div>
                                        {urlWarning && (
                                          <p className="text-[11px] font-medium text-amber-800">
                                            {urlWarning}
                                          </p>
                                        )}

                                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                                          <label className="block">
                                            <span className="mb-1 block text-[11px] font-medium text-slate-600">
                                              Auth
                                            </span>
                                            <select
                                              value={wh.authType}
                                              onChange={(e) =>
                                                patchWebhook({
                                                  authType: e.target.value as WebhookAuthType,
                                                })
                                              }
                                              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                                            >
                                              <option value="bearer">Bearer token</option>
                                              <option value="header">Custom header</option>
                                              <option value="none">None</option>
                                            </select>
                                          </label>
                                          {wh.authType === 'header' && (
                                            <label className="block">
                                              <span className="mb-1 block text-[11px] font-medium text-slate-600">
                                                Header name
                                              </span>
                                              <input
                                                type="text"
                                                value={wh.authHeaderName ?? 'X-API-Key'}
                                                onChange={(e) =>
                                                  patchWebhook({ authHeaderName: e.target.value })
                                                }
                                                placeholder="X-API-Key"
                                                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none"
                                              />
                                            </label>
                                          )}
                                          {wh.authType !== 'none' && (
                                            <label
                                              className={
                                                wh.authType === 'bearer'
                                                  ? 'block sm:col-span-2'
                                                  : 'block'
                                              }
                                            >
                                              <span className="mb-1 block text-[11px] font-medium text-slate-600">
                                                Token / API key
                                              </span>
                                              <input
                                                type="password"
                                                autoComplete="off"
                                                value={wh.authToken ?? ''}
                                                onChange={(e) =>
                                                  patchWebhook({ authToken: e.target.value })
                                                }
                                                placeholder="Optional here — can be set inside extension Options"
                                                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none"
                                              />
                                            </label>
                                          )}
                                        </div>
                                        {headerNameWarning && (
                                          <p className="text-[11px] font-medium text-amber-800">
                                            {headerNameWarning}
                                          </p>
                                        )}
                                        {bearerPrefixNotice && (
                                          <p className="text-[11px] text-slate-600">
                                            {bearerPrefixNotice}
                                          </p>
                                        )}
                                        {wh.authType !== 'none' && (
                                          <p className="text-[11px] text-slate-500">
                                            Tokens are omitted when exporting JSON rules and kept
                                            only inside your extension&apos;s local storage.
                                          </p>
                                        )}

                                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                                          <label className="block">
                                            <span className="mb-1 block text-[11px] font-medium text-slate-600">
                                              Payload shape
                                            </span>
                                            <select
                                              value={wh.payloadMode}
                                              onChange={(e) => {
                                                const nextMode = e.target
                                                  .value as WebhookPayloadMode;
                                                patchWebhook({
                                                  payloadMode: nextMode,
                                                  groupsKey:
                                                    nextMode === 'grouped' &&
                                                    (!wh.groupsKey || wh.groupsKey === 'records')
                                                      ? 'groups'
                                                      : nextMode === 'rows' &&
                                                          wh.groupsKey === 'groups'
                                                        ? 'records'
                                                        : wh.groupsKey,
                                                });
                                              }}
                                              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                                            >
                                              <option value="rows">Flat rows array</option>
                                              <option value="grouped">
                                                Grouped snapshot (parent → items)
                                              </option>
                                            </select>
                                          </label>
                                          <label className="block">
                                            <span className="mb-1 block text-[11px] font-medium text-slate-600">
                                              Timestamp key
                                            </span>
                                            <input
                                              type="text"
                                              value={wh.timestampKey ?? ''}
                                              onChange={(e) =>
                                                patchWebhook({ timestampKey: e.target.value })
                                              }
                                              placeholder="captured_at (optional)"
                                              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none"
                                            />
                                          </label>
                                          <label className="block">
                                            <span className="mb-1 block text-[11px] font-medium text-slate-600">
                                              {wh.payloadMode === 'grouped'
                                                ? 'Groups array key'
                                                : 'Rows array key'}
                                            </span>
                                            <input
                                              type="text"
                                              value={wh.groupsKey ?? ''}
                                              onChange={(e) =>
                                                patchWebhook({ groupsKey: e.target.value })
                                              }
                                              placeholder={
                                                wh.payloadMode === 'grouped' ? 'groups' : 'records'
                                              }
                                              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none"
                                            />
                                          </label>
                                        </div>

                                        {wh.payloadMode === 'grouped' && (
                                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                            <label className="block">
                                              <span className="mb-1 block text-[11px] font-medium text-slate-600">
                                                Group-by column
                                              </span>
                                              <input
                                                type="text"
                                                value={wh.groupByColumn ?? ''}
                                                onChange={(e) =>
                                                  patchWebhook({ groupByColumn: e.target.value })
                                                }
                                                placeholder="e.g. location"
                                                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none"
                                              />
                                            </label>
                                            <label className="block">
                                              <span className="mb-1 block text-[11px] font-medium text-slate-600">
                                                Items array key
                                              </span>
                                              <input
                                                type="text"
                                                value={wh.itemsKey ?? 'items'}
                                                onChange={(e) =>
                                                  patchWebhook({ itemsKey: e.target.value })
                                                }
                                                placeholder="items"
                                                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none"
                                              />
                                            </label>
                                            <label className="block">
                                              <span className="mb-1 block text-[11px] font-medium text-slate-600">
                                                Group fields (json_key=column)
                                              </span>
                                              <textarea
                                                rows={2}
                                                value={wh.groupFieldMap ?? ''}
                                                onChange={(e) =>
                                                  patchWebhook({ groupFieldMap: e.target.value })
                                                }
                                                placeholder="name=location, capacity=capacity"
                                                className="w-full resize-y rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none"
                                              />
                                            </label>
                                            <label className="block">
                                              <span className="mb-1 block text-[11px] font-medium text-slate-600">
                                                Item fields (json_key=column)
                                              </span>
                                              <textarea
                                                rows={2}
                                                value={wh.itemFieldMap ?? ''}
                                                onChange={(e) =>
                                                  patchWebhook({ itemFieldMap: e.target.value })
                                                }
                                                placeholder="name=title, quantity=amount"
                                                className="w-full resize-y rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none"
                                              />
                                            </label>
                                          </div>
                                        )}

                                        {wh.payloadMode === 'rows' && (
                                          <label className="block">
                                            <span className="mb-1 block text-[11px] font-medium text-slate-600">
                                              Optional row field map (json_key=column)
                                            </span>
                                            <input
                                              type="text"
                                              value={wh.itemFieldMap ?? ''}
                                              onChange={(e) =>
                                                patchWebhook({ itemFieldMap: e.target.value })
                                              }
                                              placeholder="Leave blank to send all extracted columns"
                                              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none"
                                            />
                                          </label>
                                        )}

                                        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                                          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-700">
                                            <input
                                              type="checkbox"
                                              checked={wh.coerceNumbers !== false}
                                              onChange={(e) =>
                                                patchWebhook({ coerceNumbers: e.target.checked })
                                              }
                                              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                                            />
                                            Convert numeric strings to JSON numbers
                                          </label>
                                          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-700">
                                            <input
                                              type="checkbox"
                                              checked={Boolean(wh.aggregateItems)}
                                              onChange={(e) =>
                                                patchWebhook({ aggregateItems: e.target.checked })
                                              }
                                              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                                            />
                                            Sum duplicate items (merge numeric fields)
                                          </label>
                                          {wh.aggregateItems && (
                                            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700">
                                              <span>Item key fields</span>
                                              <input
                                                type="text"
                                                value={wh.itemKeyFields ?? ''}
                                                onChange={(e) =>
                                                  patchWebhook({ itemKeyFields: e.target.value })
                                                }
                                                placeholder="auto (non-numeric, e.g. name)"
                                                className="w-44 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none"
                                              />
                                            </label>
                                          )}
                                        </div>

                                        <label className="block">
                                          <span className="mb-1 block text-[11px] font-medium text-slate-600">
                                            Extra headers (optional, one per line: Header: value)
                                          </span>
                                          <textarea
                                            rows={2}
                                            value={wh.customHeaders ?? ''}
                                            onChange={(e) =>
                                              patchWebhook({ customHeaders: e.target.value })
                                            }
                                            placeholder="X-Environment: staging"
                                            className="w-full resize-y rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none"
                                          />
                                        </label>
                                        {customHeaderWarning && (
                                          <p className="text-[11px] font-medium text-amber-800">
                                            {customHeaderWarning}
                                          </p>
                                        )}
                                      </div>
                                    );
                                  })()}
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right sticky column: Live Exported ZIP Structure Preview */}
        <aside className="space-y-6 lg:sticky lg:top-24">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900">ZIP archive structure preview</h3>
              <span className="font-mono text-[11px] tabular-nums text-slate-500">
                {zipTreePreview.reduce((sum, u) => sum + u.files.length, 0) + 1} files
              </span>
            </div>

            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 font-mono text-xs">
              {zipTreePreview.length === 0 ? (
                <p className="font-sans text-xs text-slate-500">
                  Enable at least one URL rule and filter to preview the exported ZIP layout.
                </p>
              ) : (
                zipTreePreview.map((group) => (
                  <div key={group.id} className="space-y-1">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                      <FolderOpen className="h-3.5 w-3.5 shrink-0 text-blue-700" aria-hidden="true" />
                      <span className="truncate">{group.folder}/</span>
                    </div>
                    {group.files.length === 0 ? (
                      <div className="pl-5 font-sans text-[11px] text-slate-400">
                        No enabled filters
                      </div>
                    ) : (
                      group.files.map((file) => (
                        <div
                          key={file.name}
                          className="flex items-center justify-between gap-2 pl-5 text-[11px] text-slate-700"
                        >
                          <span className="truncate">{file.name}</span>
                          <span className="shrink-0 text-slate-400">{file.strategy}</span>
                        </div>
                      ))
                    )}
                  </div>
                ))
              )}

              <div className="border-t border-slate-200 pt-2 text-[11px] text-slate-600">
                summary.json
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onOpenTestBench}
                className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Test Filters
              </button>
              <button
                type="button"
                onClick={onOpenFiles}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50"
              >
                Inspect Code
              </button>
            </div>
          </div>

          <div className="space-y-2.5 border-t border-slate-200 pt-5 text-xs text-slate-500">
            <div className="flex items-center justify-between">
              <span>Target runtime</span>
              <span className="font-mono text-slate-800">
                {config.targetBrowser === 'firefox'
                  ? 'Firefox 140+ MV3'
                  : 'Chrome MV3'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Extension package</span>
              <span className="font-mono tabular-nums text-slate-800">
                {fileCount + 3} files (incl. PNG icons)
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Outbound network calls</span>
              {(() => {
                const hasWebhook = config.urlRules.some((r) =>
                  r.filters.some((f) => f.webhook?.enabled)
                );
                const enabledLabels: string[] = [];
                if (config.googleSheetsEnabled) enabledLabels.push('Sheets');
                if (hasWebhook) enabledLabels.push('Webhook');
                return (
                  <span
                    className={`font-semibold ${
                      enabledLabels.length > 0 ? 'text-blue-700' : 'text-emerald-700'
                    }`}
                  >
                    {enabledLabels.length > 0
                      ? `${enabledLabels.join(' + ')} on demand`
                      : 'None (100% local)'}
                  </span>
                );
              })()}
            </div>
            <div className="flex items-center justify-between">
              <span>ZIP engine</span>
              <span className="text-slate-800">Pure-JS built in</span>
            </div>
            <button
              type="button"
              onClick={onOpenGuide}
              className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-800"
            >
              Read the {config.targetBrowser === 'firefox' ? 'Firefox' : 'Chrome'} install &amp; rules guide
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
