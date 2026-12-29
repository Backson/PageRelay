import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Check, Copy, Play, Plus, Search, Timer, Trash2 } from 'lucide-react';
import type { ExtensionConfig, ScrapeResult, SessionEntry } from '../types';
import { SAMPLE_PRESETS, runScraperOnInput } from '../lib/scraperEngine';
import {
  buildWebhookPayload,
  formatRecordsForFilter,
  getFormatExtension,
  prepareRecordsForExport,
} from '../lib/ruleUtils';
import { downloadSampleSessionZip } from '../lib/zipBuilder';

interface TestBenchViewProps {
  config: ExtensionConfig;
}

type OutputMode = 'table' | 'formatted' | 'webhook';

export function TestBenchView({ config }: TestBenchViewProps) {
  const flatFilters = useMemo(
    () =>
      config.urlRules.flatMap((url) =>
        url.filters.map((filter) => ({
          url,
          filter,
          key: `${url.id}::${filter.id}`,
          label: `${url.name} / ${filter.name} (${filter.outputFormat})`,
        }))
      ),
    [config.urlRules]
  );

  const [selectedFilterKey, setSelectedFilterKey] = useState<string>(flatFilters[0]?.key ?? '');
  const activeBinding = useMemo(
    () => flatFilters.find((item) => item.key === selectedFilterKey) ?? flatFilters[0],
    [flatFilters, selectedFilterKey]
  );

  const [selectedPresetId, setSelectedPresetId] = useState<string>('ecommerce-cards');
  const [rawInput, setRawInput] = useState<string>(SAMPLE_PRESETS[0].payload);
  const [result, setResult] = useState<ScrapeResult>(() =>
    runScraperOnInput(SAMPLE_PRESETS[0].payload, {
      strategy: activeBinding?.filter.strategy ?? 'auto',
      rowSelector: activeBinding?.filter.rowSelector ?? '',
      fields: activeBinding?.filter.fields ?? [],
      delimiter: activeBinding?.filter.delimiter ?? ',',
      includeBom: activeBinding?.filter.includeBom ?? true,
      deduplicateRows: activeBinding?.filter.deduplicateRows ?? true,
      maxRows: config.maxSessionRows,
    })
  );
  const [outputMode, setOutputMode] = useState<OutputMode>('table');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedOutput, setCopiedOutput] = useState(false);

  const [sessionEntries, setSessionEntries] = useState<SessionEntry[]>([]);
  const [sessionDupes, setSessionDupes] = useState(0);
  const [clearArmed, setClearArmed] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const sandboxRef = useRef<HTMLDivElement | null>(null);
  const [observerLog, setObserverLog] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);

  function runWithBinding(input: string) {
    return runScraperOnInput(input, {
      strategy: activeBinding?.filter.strategy ?? 'auto',
      rowSelector: activeBinding?.filter.rowSelector ?? '',
      fields: activeBinding?.filter.fields ?? [],
      delimiter: activeBinding?.filter.delimiter ?? ',',
      includeBom: activeBinding?.filter.includeBom ?? true,
      deduplicateRows: activeBinding?.filter.deduplicateRows ?? true,
      maxRows: config.maxSessionRows,
    });
  }

  useEffect(() => {
    setResult(runWithBinding(rawInput));
  }, [activeBinding, config.maxSessionRows]);

  const webhookEnabled = Boolean(activeBinding?.filter.webhook?.enabled);
  const activeOutputMode: OutputMode =
    outputMode === 'webhook' && !webhookEnabled ? 'table' : outputMode;

  const formattedOutput = useMemo(() => {
    if (!activeBinding) return result.csv.replace(/^\uFEFF/, '');
    if (activeOutputMode === 'webhook' && activeBinding.filter.webhook) {
      const prepared = prepareRecordsForExport(result.rows, {
        deduplicateRows: activeBinding.filter.deduplicateRows,
        keyColumns: activeBinding.filter.keyColumns,
      });
      return JSON.stringify(
        buildWebhookPayload(prepared, activeBinding.filter.webhook),
        null,
        2
      );
    }
    return formatRecordsForFilter(result.rows, activeBinding.filter).replace(/^\uFEFF/, '');
  }, [result.rows, result.csv, activeBinding, activeOutputMode]);

  const sessionTreeSummary = useMemo(() => {
    const urls = new Map<string, { name: string; filters: Map<string, { name: string; format: string; count: number }> }>();
    for (const entry of sessionEntries) {
      let ug = urls.get(entry.urlRuleId);
      if (!ug) {
        ug = { name: entry.urlRuleName, filters: new Map() };
        urls.set(entry.urlRuleId, ug);
      }
      const prev = ug.filters.get(entry.filterId);
      if (prev) prev.count += 1;
      else {
        ug.filters.set(entry.filterId, {
          name: entry.filterName,
          format: entry.outputFormat,
          count: 1,
        });
      }
    }
    return Array.from(urls.values()).map((u) => ({
      name: u.name,
      filters: Array.from(u.filters.values()),
    }));
  }, [sessionEntries]);

  function handleSelectPreset(presetId: string) {
    setSelectedPresetId(presetId);
    const preset = SAMPLE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setRawInput(preset.payload);
    setObserverLog(null);
    setResult(runWithBinding(preset.payload));
  }

  function handleRunManual() {
    setObserverLog(null);
    setResult(runWithBinding(rawInput));
  }

  function handleAddToSession() {
    if (!activeBinding || result.rows.length === 0) return;
    const { url, filter } = activeBinding;
    const seen = new Set(
      sessionEntries
        .filter((e) => e.urlRuleId === url.id && e.filterId === filter.id)
        .map((e) => JSON.stringify(e.row))
    );

    const added: SessionEntry[] = [];
    let skipped = 0;
    const now = new Date().toISOString();

    for (const row of result.rows) {
      const sig = JSON.stringify(row);
      if (filter.deduplicateRows && seen.has(sig)) {
        skipped += 1;
        continue;
      }
      seen.add(sig);
      added.push({
        id: `${Date.now()}_${added.length}`,
        urlRuleId: url.id,
        urlRuleName: url.name,
        filterId: filter.id,
        filterName: filter.name,
        outputFormat: filter.outputFormat,
        delimiter: filter.delimiter,
        includeBom: filter.includeBom,
        strategyUsed: result.strategyUsed,
        capturedAt: now,
        row,
      });
    }

    setSessionEntries((prev) => [...prev, ...added]);
    setSessionDupes((prev) => prev + skipped);
    setSessionNotice(
      `Added ${added.length} rows to ${url.name} / ${filter.name} (.${getFormatExtension(filter.outputFormat)})${
        skipped > 0 ? ` · ${skipped} duplicates skipped` : ''
      }.`
    );
    setTimeout(() => setSessionNotice(null), 3500);
  }

  async function handleDownloadSessionZip() {
    if (sessionEntries.length === 0) return;
    const res = await downloadSampleSessionZip(sessionEntries, config.zipFilenameTemplate);
    setSessionNotice(`Downloaded ${res.filename}: ${res.paths.join(', ')}`);
    setTimeout(() => setSessionNotice(null), 5000);
  }

  function handleClearSession() {
    if (!clearArmed) {
      setClearArmed(true);
      setTimeout(() => setClearArmed(false), 3000);
      return;
    }
    setClearArmed(false);
    setSessionEntries([]);
    setSessionDupes(0);
    setSessionNotice('Simulated session cleared.');
    setTimeout(() => setSessionNotice(null), 2500);
  }

  function handleSimulateDynamicLoad() {
    const container = sandboxRef.current;
    if (!container || simulating) return;

    setSimulating(true);
    setObserverLog('MutationObserver attached — waiting for dynamic JavaScript chunks…');
    container.innerHTML = '';

    const startedAt = Date.now();
    const doc = new DOMParser().parseFromString(rawInput, 'text/html');
    const sourceRoot = doc.querySelector('tbody, .catalog-grid') || doc.body;
    const chunks = Array.from(sourceRoot.children);

    if (rawInput.trim().startsWith('{') || rawInput.trim().startsWith('[') || chunks.length === 0) {
      setTimeout(() => {
        const res = runWithBinding(rawInput);
        setResult(res);
        setSimulating(false);
        setObserverLog(
          `Passively captured incoming JSON after ${Date.now() - startedAt}ms · ${res.rows.length} rows ready.`
        );
      }, 850);
      return;
    }

    const listWrapper = document.createElement(sourceRoot.tagName === 'TBODY' ? 'table' : 'div');
    if (sourceRoot.tagName === 'TBODY') {
      const thead = doc.querySelector('table')?.querySelector('thead');
      if (thead) listWrapper.appendChild(thead.cloneNode(true));
      listWrapper.appendChild(document.createElement('tbody'));
      container.appendChild(listWrapper);
    } else {
      container.appendChild(listWrapper);
    }

    const targetMount = listWrapper.querySelector('tbody') || listWrapper;
    let settleTimer: number | null = null;
    let mutations = 0;
    const settleMs = Math.min(900, Math.max(250, activeBinding?.filter.settleDelayMs ?? 700));

    const observer = new MutationObserver((records) => {
      mutations += records.length;
      if (settleTimer) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        observer.disconnect();
        const scraped = runWithBinding(container.innerHTML);
        setResult(scraped);
        setSimulating(false);
        setObserverLog(
          `MutationObserver settled after ${Date.now() - startedAt}ms (${mutations} mutations) · ${scraped.rows.length} rows extracted.`
        );
      }, settleMs);
    });

    observer.observe(container, { childList: true, subtree: true });
    chunks.forEach((node, idx) => {
      window.setTimeout(() => {
        targetMount.appendChild(node.cloneNode(true));
      }, 180 + idx * 240);
    });
  }

  async function handleCopyOutput() {
    if (!formattedOutput) return;
    await navigator.clipboard.writeText(formattedOutput);
    setCopiedOutput(true);
    setTimeout(() => setCopiedOutput(false), 1800);
  }

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return result.rows;
    return result.rows.filter((row) =>
      Object.values(row).some((val) => val.toLowerCase().includes(q))
    );
  }, [result.rows, searchQuery]);

  return (
    <div className="mx-auto max-w-[1320px] px-6 py-10 lg:px-8">
      <div className="mb-8 flex flex-col gap-4 border-b border-slate-200 pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Test filters &amp; grouped session ZIP
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-slate-600">
            Run any configured URL filter against sample or pasted markup/JSON, preview its exact
            output format, and download a real ZIP grouped by URL folder and filter file.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSimulateDynamicLoad}
            disabled={simulating}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 disabled:opacity-60"
          >
            <Timer className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
            {simulating ? 'Observing DOM…' : 'Simulate Dynamic JS'}
          </button>
          <button
            type="button"
            onClick={handleRunManual}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            Run Filter
          </button>
        </div>
      </div>

      {/* Simulated Grouped Session Bar */}
      <div className="mb-6 flex flex-col gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold text-slate-900">Simulated session</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-slate-800">
              {sessionEntries.length} rows
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-slate-800">
              {sessionTreeSummary.length} URLs
            </span>
            {sessionDupes > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-slate-500">
                  {sessionDupes} dupes skipped
                </span>
              </>
            )}
          </div>
          {sessionNotice && (
            <p className="text-xs font-medium text-emerald-700">{sessionNotice}</p>
          )}
          {!sessionNotice && sessionTreeSummary.length > 0 && (
            <p className="truncate font-mono text-[11px] text-slate-500">
              {sessionTreeSummary
                .map(
                  (u) =>
                    `${u.name} [${u.filters.map((f) => `${f.name}: ${f.count} ${f.format}`).join(', ')}]`
                )
                .join(' · ')}
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleAddToSession}
            disabled={!activeBinding || result.rows.length === 0}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-50 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add to session
          </button>

          <button
            type="button"
            onClick={handleDownloadSessionZip}
            disabled={sessionEntries.length === 0}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
          >
            <Archive className="h-3.5 w-3.5" aria-hidden="true" />
            Download session .zip
          </button>

          <button
            type="button"
            onClick={handleClearSession}
            disabled={sessionEntries.length === 0}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-40 ${
              clearArmed
                ? 'border-red-700 bg-red-700 text-white'
                : 'border-red-200 bg-white text-red-700 hover:bg-red-50'
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            {clearArmed ? 'Confirm discard?' : 'Clear'}
          </button>
        </div>
      </div>

      <div ref={sandboxRef} className="sr-only" aria-hidden="true" />

      {observerLog && (
        <div className="mb-6 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs font-medium text-blue-900">
          {observerLog}
        </div>
      )}

      {/* Filter Selector + Sample Preset Bar */}
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
          <span>Active filter</span>
          <select
            value={activeBinding?.key ?? ''}
            onChange={(e) => setSelectedFilterKey(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
          >
            {flatFilters.length === 0 ? (
              <option value="">No filters configured</option>
            ) : (
              flatFilters.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}
                </option>
              ))
            )}
          </select>
        </label>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">Sample input</span>
          {SAMPLE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleSelectPreset(preset.id)}
              className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                selectedPresetId === preset.id
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:border-slate-300'
              }`}
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setSelectedPresetId('custom');
              setRawInput('');
            }}
            className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              selectedPresetId === 'custom'
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:border-slate-300'
            }`}
          >
            Paste Custom
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="space-y-6">
          <div>
            <div className="mb-2 flex items-center justify-between text-xs text-slate-500">
              <span className="font-semibold text-slate-700">Page markup or JSON response</span>
              <span className="font-mono tabular-nums">{rawInput.length.toLocaleString()} chars</span>
            </div>
            <textarea
              value={rawInput}
              onChange={(e) => {
                setSelectedPresetId('custom');
                setRawInput(e.target.value);
              }}
              spellCheck={false}
              placeholder="Paste HTML outerHTML or a JSON API response body here…"
              className="h-[340px] w-full resize-none rounded-xl border border-slate-200 bg-white p-4 font-mono text-xs leading-relaxed text-slate-800 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
            />
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="text-xs font-semibold text-slate-900">Detection diagnostics</h2>
            <div className="mt-3 divide-y divide-slate-100">
              {result.diagnostics.length === 0 ? (
                <p className="py-2 text-xs text-slate-500">No input analyzed yet.</p>
              ) : (
                result.diagnostics.map((d) => (
                  <div
                    key={d.layer}
                    className="flex items-center justify-between gap-4 py-2 text-xs"
                  >
                    <span className="text-slate-700">{d.layer}</span>
                    <span
                      className={`shrink-0 text-right font-mono tabular-nums ${
                        d.detected ? 'font-semibold text-emerald-700' : 'text-slate-400'
                      }`}
                    >
                      {d.detail}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-col space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-semibold text-slate-900">{result.strategyUsed}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{result.rows.length} rows</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono uppercase text-slate-700">
                {activeBinding?.filter.outputFormat ?? 'csv'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                <button
                  type="button"
                  onClick={() => setOutputMode('table')}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                    activeOutputMode === 'table'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Table
                </button>
                <button
                  type="button"
                  onClick={() => setOutputMode('formatted')}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold uppercase transition-colors ${
                    activeOutputMode === 'formatted'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {activeBinding?.filter.outputFormat ?? 'csv'}
                </button>
                {webhookEnabled && (
                  <button
                    type="button"
                    onClick={() => setOutputMode('webhook')}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                      activeOutputMode === 'webhook'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Webhook JSON
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleCopyOutput}
                disabled={!formattedOutput}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                {copiedOutput ? (
                  <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copiedOutput ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          {result.warnings.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              {result.warnings[0]}
            </div>
          )}

          {activeOutputMode === 'table' ? (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
                <Search className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter extracted rows…"
                  className="w-full bg-transparent text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none"
                />
              </div>

              <div className="max-h-[430px] overflow-auto">
                {filteredRows.length === 0 ? (
                  <div className="px-6 py-16 text-center text-xs text-slate-500">
                    No matching rows extracted. Switch preset or adjust the active filter.
                  </div>
                ) : (
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-slate-600">
                      <tr>
                        {result.columns.map((col) => (
                          <th
                            key={col}
                            className="whitespace-nowrap border-b border-slate-200 px-3.5 py-2.5 font-mono text-[11px] font-semibold"
                          >
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredRows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/70">
                          {result.columns.map((col) => (
                            <td
                              key={col}
                              className="max-w-[240px] truncate px-3.5 py-2.5 tabular-nums text-slate-800"
                              title={row[col] ?? ''}
                            >
                              {row[col] ?? ''}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          ) : (
            <pre className="h-[468px] overflow-auto rounded-xl border border-slate-200 bg-white p-4 font-mono text-xs leading-relaxed text-slate-800">
              {formattedOutput || 'No output yet.'}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
