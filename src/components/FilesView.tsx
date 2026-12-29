import { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2 } from 'lucide-react';
import type { GeneratedFile } from '../types';

interface FilesViewProps {
  files: GeneratedFile[];
  zipFilename: string;
  onDownloadZip: () => void;
}

export function FilesView({ files, zipFilename, onDownloadZip }: FilesViewProps) {
  const [activePath, setActivePath] = useState<string>(files[0]?.path ?? 'manifest.json');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const activeFile = useMemo(
    () => files.find((f) => f.path === activePath) ?? files[0],
    [files, activePath]
  );

  const lines = useMemo(
    () => (activeFile ? activeFile.content.split('\n') : []),
    [activeFile]
  );

  async function handleCopy() {
    if (!activeFile) return;
    await navigator.clipboard.writeText(activeFile.content);
    setCopiedPath(activeFile.path);
    setTimeout(() => setCopiedPath(null), 1800);
  }

  return (
    <div className="mx-auto max-w-[1280px] px-6 py-10 lg:px-8">
      <div className="mb-8 flex flex-col gap-4 border-b border-slate-200 pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Generated extension files</h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Every file updates live as you adjust your settings. Download{' '}
            <span className="font-mono text-xs text-slate-800">{zipFilename}</span> to get all{' '}
            {files.length} source files plus browser-ready PNG icons.
          </p>
        </div>

        <button
          type="button"
          onClick={onDownloadZip}
          className="inline-flex shrink-0 items-center gap-1.5 self-start whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 md:self-auto"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Download .zip
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* File Tree Sidebar */}
        <nav
          aria-label="Extension files"
          className="rounded-xl border border-slate-200 bg-white p-2 lg:self-start"
        >
          {files.map((file) => {
            const active = file.path === activeFile?.path;
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => setActivePath(file.path)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                  active
                    ? 'bg-slate-900 font-semibold text-white'
                    : 'font-medium text-slate-700 hover:bg-slate-100'
                }`}
              >
                <FileCode2
                  className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-sky-300' : 'text-slate-400'}`}
                  aria-hidden="true"
                />
                <span className="truncate font-mono">{file.path}</span>
              </button>
            );
          })}
          <div className="mt-2 border-t border-slate-100 px-3 pt-2 pb-1 text-[11px] text-slate-500">
            Plus generated PNG icons: 16, 48, 128px
          </div>
        </nav>

        {/* Code Viewer */}
        {activeFile && (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-slate-900">
                    {activeFile.path}
                  </span>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-slate-500">
                    {lines.length} lines
                  </span>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-slate-500">
                    {(new Blob([activeFile.content]).size / 1024).toFixed(1)} KB
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600">{activeFile.description}</p>
              </div>

              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex shrink-0 items-center gap-1.5 self-start whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:self-auto"
              >
                {copiedPath === activeFile.path ? (
                  <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copiedPath === activeFile.path ? 'Copied' : 'Copy file'}
              </button>
            </div>

            <div className="max-h-[620px] overflow-auto bg-white">
              <table className="w-full border-collapse font-mono text-xs leading-6">
                <tbody>
                  {lines.map((line, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/70">
                      <td className="w-12 select-none border-r border-slate-100 pr-3 text-right align-top tabular-nums text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="whitespace-pre pl-4 pr-6 text-slate-800">{line || ' '}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
