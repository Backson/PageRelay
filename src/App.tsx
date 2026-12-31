import { useEffect, useMemo, useState } from 'react';
import { Check, Download } from 'lucide-react';
import { DEFAULT_CONFIG, type ExtensionConfig, type WorkspaceTab } from './types';
import { generateExtensionFiles, getExtensionZipFilename } from './lib/extensionGenerator';
import { downloadExtensionZip } from './lib/zipBuilder';
import { ConfigureView } from './components/ConfigureView';
import { TestBenchView } from './components/TestBenchView';
import { FilesView } from './components/FilesView';
import { InstallGuideView } from './components/InstallGuideView';

const STORAGE_KEY = 'pagerelay_config_v3';

const NAV_ITEMS: { id: WorkspaceTab; label: string }[] = [
  { id: 'configure', label: 'Configure' },
  { id: 'test', label: 'Test Scraper' },
  { id: 'files', label: 'Extension Files' },
  { id: 'guide', label: 'Install Guide' },
];

function loadSavedConfig(): ExtensionConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<ExtensionConfig>;
    const savedVersion = String(parsed.extensionVersion || '').trim();
    const savedId = String(parsed.firefoxAddonId || '').trim();
    const savedDesc = String(parsed.extensionDescription || '').trim();
    const oldDefaultDesc =
      'Passively collects data by URL and filter across multiple tabs, exporting grouped files in a ZIP archive on request.';
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
      extensionDescription:
        !savedDesc || savedDesc === oldDefaultDesc ? DEFAULT_CONFIG.extensionDescription : savedDesc,
      extensionVersion:
        !savedVersion || savedVersion === '3.2.0' ? DEFAULT_CONFIG.extensionVersion : savedVersion,
      firefoxAddonId:
        !savedId || /\.local$/i.test(savedId) ? DEFAULT_CONFIG.firefoxAddonId : savedId,
      firefoxDataCollection: 'websiteContent',
      urlRules: Array.isArray(parsed.urlRules) ? parsed.urlRules : DEFAULT_CONFIG.urlRules,
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export default function App() {
  const [tab, setTab] = useState<WorkspaceTab>('configure');
  const [config, setConfig] = useState<ExtensionConfig>(loadSavedConfig);
  const [downloading, setDownloading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Ignore storage quota errors
    }
  }, [config]);

  const files = useMemo(() => generateExtensionFiles(config), [config]);
  const zipFilename = useMemo(() => getExtensionZipFilename(config), [config]);

  async function handleDownloadZip() {
    if (downloading) return;
    setDownloading(true);
    try {
      const result = await downloadExtensionZip(config);
      setToast(`Downloaded ${result.filename} (${result.fileCount} files, ${result.sizeKb} KB)`);
      setTimeout(() => setToast(null), 4000);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to build extension package.');
      setTimeout(() => setToast(null), 4500);
    } finally {
      setDownloading(false);
    }
  }

  function handleReset() {
    setConfig(DEFAULT_CONFIG);
    setToast('Configuration reset to defaults.');
    setTimeout(() => setToast(null), 2500);
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-[1320px] items-center justify-between gap-8 px-6 lg:px-8">
          <button
            type="button"
            onClick={() => setTab('configure')}
            className="shrink-0 whitespace-nowrap font-display text-lg font-bold tracking-tight text-slate-900"
          >
            PageRelay
          </button>

          <nav
            aria-label="Primary"
            className="flex items-center gap-6 overflow-x-auto text-sm font-medium"
          >
            {NAV_ITEMS.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`shrink-0 whitespace-nowrap border-b-2 py-5 text-[13px] transition-colors ${
                    active
                      ? 'border-slate-900 font-semibold text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={handleDownloadZip}
            disabled={downloading}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {downloading
              ? 'Packaging…'
              : config.targetBrowser === 'firefox'
                ? 'Download Firefox .zip'
                : 'Download Chrome .zip'}
          </button>
        </div>
      </header>

      <main className="pb-16">
        {tab === 'configure' && (
          <ConfigureView
            config={config}
            fileCount={files.length}
            onChange={setConfig}
            onReset={handleReset}
            onOpenTestBench={() => setTab('test')}
            onOpenFiles={() => setTab('files')}
            onOpenGuide={() => setTab('guide')}
          />
        )}

        {tab === 'test' && <TestBenchView config={config} />}

        {tab === 'files' && (
          <FilesView
            files={files}
            zipFilename={zipFilename}
            onDownloadZip={handleDownloadZip}
          />
        )}

        {tab === 'guide' && (
          <InstallGuideView config={config} onDownloadZip={handleDownloadZip} />
        )}
      </main>

      {toast && (
        <div
          role="status"
          className="fixed bottom-6 right-6 z-40 inline-flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 px-4 py-3 text-xs font-medium text-white shadow-lg"
        >
          <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
