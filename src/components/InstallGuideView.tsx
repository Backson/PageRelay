import { Download } from 'lucide-react';
import type { ExtensionConfig } from '../types';

interface InstallGuideViewProps {
  config: ExtensionConfig;
  onDownloadZip: () => void;
}

export function InstallGuideView({ config, onDownloadZip }: InstallGuideViewProps) {
  const isFirefox = config.targetBrowser === 'firefox';

  return (
    <div className="mx-auto max-w-[920px] px-6 py-10 lg:px-8">
      <div className="mb-10 border-b border-slate-200 pb-8">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Install and manage URL collection rules
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-slate-600">
          Collection runs passively inside {isFirefox ? 'Firefox' : 'Chrome'}—outbound requests
          only happen if you enable Google Sheets or a Webhook API and click to post. Switch
          between Chrome and Firefox builds anytime in <strong>Configure</strong>.
        </p>
      </div>

      <ol className="space-y-10">
        <li className="space-y-4 border-b border-slate-200 pb-8">
          <h2 className="text-base font-semibold text-slate-900">
            01. Download and load the extension
          </h2>

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <div
              className={`rounded-xl border p-4 ${
                !isFirefox ? 'border-slate-900 bg-white' : 'border-slate-200 bg-slate-50/70'
              }`}
            >
              <div className="text-xs font-semibold text-slate-900">Google Chrome / Chromium</div>
              <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs leading-relaxed text-slate-600">
                <li>Unzip the Chrome package to a permanent folder.</li>
                <li>
                  Open <span className="font-mono text-slate-900">chrome://extensions</span> and
                  turn on <strong>Developer mode</strong>.
                </li>
                <li>
                  Click <strong>Load unpacked</strong> and select the unzipped folder.
                </li>
              </ol>
            </div>

            <div
              className={`rounded-xl border p-4 ${
                isFirefox ? 'border-slate-900 bg-white' : 'border-slate-200 bg-slate-50/70'
              }`}
            >
              <div className="text-xs font-semibold text-slate-900">Mozilla Firefox (140+)</div>
              <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs leading-relaxed text-slate-600">
                <li>Unzip the Firefox package to a folder.</li>
                <li>
                  Open{' '}
                  <span className="font-mono text-slate-900">
                    about:debugging#/runtime/this-firefox
                  </span>
                  .
                </li>
                <li>
                  Click <strong>Load Temporary Add-on…</strong> and select{' '}
                  <span className="font-mono text-slate-900">manifest.json</span>.
                </li>
              </ol>
              <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                Temporary add-ons reset when Firefox restarts. To install permanently, sign it as
                a self-distributed <span className="font-mono">.xpi</span> below.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
            <h3 className="text-xs font-semibold text-slate-900">
              Self-distributed signing via Mozilla (permanent Firefox install)
            </h3>
            <ol className="list-decimal space-y-1 pl-4 text-xs leading-relaxed text-slate-600">
              <li>
                Select <strong>Firefox</strong> in <strong>Configure</strong> to confirm the
                permanent <span className="font-mono text-slate-900">gecko.id</span> and SemVer{' '}
                <strong>Version</strong> number (incremented before each new signing upload).
              </li>
              <li>
                Data collection is always declared as{' '}
                <span className="font-mono text-slate-900">websiteContent</span>. Click to
                download the Firefox <span className="font-mono">.zip</span>.
              </li>
              <li>
                Optional check inside the unzipped folder:{' '}
                <span className="font-mono text-slate-900">npx web-ext lint --source-dir .</span>
              </li>
              <li>
                Upload the <span className="font-mono">.zip</span> at{' '}
                <span className="font-mono text-slate-900">addons.mozilla.org/developers/</span>{' '}
                → <strong>Submit a New Add-on</strong> → <strong>On your own</strong> (unlisted),
                or run{' '}
                <span className="font-mono text-slate-900">
                  npx web-ext sign --channel=unlisted --source-dir .
                </span>
                . Because all scripts are unminified, no separate source archive is needed.
              </li>
              <li>Download the signed <span className="font-mono">.xpi</span> and open it in Firefox.</li>
            </ol>
          </div>

          <button
            type="button"
            onClick={onDownloadZip}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download {isFirefox ? 'Firefox' : 'Chrome'} .zip
          </button>
        </li>

        <li className="space-y-3 border-b border-slate-200 pb-8">
          <h2 className="text-base font-semibold text-slate-900">
            02. Create URL rules and multiple filters per URL
          </h2>
          <p className="text-sm leading-relaxed text-slate-600">
            Click the toolbar icon → <strong>Rules</strong> (or configure them here before
            downloading) to add website URL patterns with <span className="font-mono text-xs">*</span>{' '}
            wildcards. Attach as many filters as you want under each URL—each with its own
            extraction strategy (<span className="font-mono text-xs">Auto</span>,{' '}
            <span className="font-mono text-xs">Network JSON</span>,{' '}
            <span className="font-mono text-xs">DOM</span>, or{' '}
            <span className="font-mono text-xs">CSS Selector</span>) and output format (
            <span className="font-mono text-xs">CSV</span>,{' '}
            <span className="font-mono text-xs">TSV</span>,{' '}
            <span className="font-mono text-xs">JSON</span>, or{' '}
            <span className="font-mono text-xs">JSONL</span>).
          </p>
        </li>

        <li className="space-y-3 border-b border-slate-200 pb-8">
          <h2 className="text-base font-semibold text-slate-900">
            03. Export or import filter settings anytime
          </h2>
          <p className="text-sm leading-relaxed text-slate-600">
            Both PageRelay&apos;s <strong>Configure</strong> tab and the extension&apos;s own{' '}
            <strong>Rules</strong> page let you export a single URL or all URLs as JSON, and import
            saved rule files with either <strong>Merge</strong> or <strong>Replace</strong>.
          </p>
        </li>

        <li className="space-y-3 border-b border-slate-200 pb-8">
          <h2 className="text-base font-semibold text-slate-900">
            04. Download grouped ZIP archives or clear the session
          </h2>
          <p className="text-sm leading-relaxed text-slate-600">
            Press{' '}
            <kbd className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-xs text-slate-900">
              {config.shortcutKey}
            </kbd>{' '}
            or click <strong>Download .zip Archive</strong> in the popup to save one folder per URL
            containing one formatted file per filter (plus{' '}
            <span className="font-mono text-xs text-slate-900">summary.json</span>). Exports include
            only your configured columns (no source URL or domain columns). Click{' '}
            <strong>Clear Data → Confirm Discard?</strong> anytime to wipe all accumulated rows.
          </p>
        </li>

        <li className="space-y-3">
          <h2 className="text-base font-semibold text-slate-900">
            05. Optional: post each filter directly to a Google Sheet
          </h2>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-slate-600">
            <li>
              Open your Google Sheet and go to <strong>Extensions → Apps Script</strong>.
            </li>
            <li>
              Paste the contents of{' '}
              <span className="font-mono text-xs text-slate-900">apps-script/Code.gs</span> (found
              in <strong>Extension Files</strong> and inside the ZIP), save, and click{' '}
              <strong>Deploy → New deployment → Web app</strong>.
            </li>
            <li>
              Set <strong>Execute as: Me</strong> and <strong>Who has access: Anyone</strong>,
              deploy, and copy the <span className="font-mono text-xs">/exec</span> URL.
            </li>
            <li>
              Enable Google Sheets posting and paste that URL in <strong>Configure</strong> (or
              inside the extension&apos;s <strong>Rules</strong> page anytime). Click{' '}
              <strong>Post to Sheet</strong> in the popup to overwrite each filter&apos;s tab in
              place so referencing sheets and formulas update automatically.
            </li>
          </ol>
        </li>
      </ol>
    </div>
  );
}
