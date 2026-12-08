import { Check, Copy, Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CopyBundle, Lang } from '../i18n/copy';
import { buildCompactMacTerminalCommand, buildMacTerminalCommand } from '../shared/localCommands';
import { STANDALONE_NODE_SCRIPT } from '../shared/nodeScript';
import { FIXED_PYTHON_SCRIPT, SCRIPT_REPAIRS } from '../shared/pythonScript';
import type { ProfileConfig } from '../shared/types';

interface PythonScriptPanelProps {
  copy: CopyBundle;
  lang: Lang;
  room: string;
  configA: ProfileConfig;
  configB: ProfileConfig;
}

export function PythonScriptPanel({ copy, lang, room, configA, configB }: PythonScriptPanelProps) {
  const [scriptKind, setScriptKind] = useState<'node' | 'python'>('node');
  const [copied, setCopied] = useState<'code' | 'cmd' | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://localhost:3000';
  const fallbackCmd = buildMacTerminalCommand(configA, configB, origin, room);
  const [nodeCommand, setNodeCommand] = useState<string>(fallbackCmd);
  useEffect(() => {
    let active = true;
    setNodeCommand(fallbackCmd);
    void buildCompactMacTerminalCommand(configA, configB, origin, room).then((compact) => {
      if (active) setNodeCommand(compact);
    });
    return () => {
      active = false;
    };
  }, [configA, configB, origin, room, fallbackCmd]);
  const activeCode = scriptKind === 'node' ? STANDALONE_NODE_SCRIPT : FIXED_PYTHON_SCRIPT;
  const activeFileName = scriptKind === 'node' ? 'duallink-node.mjs' : 'duallink_1.21.11.py';

  const handleCopy = async (kind: 'code' | 'cmd', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      setCopied(null);
    }
  };

  const handleDownload = () => {
    const mime = scriptKind === 'node' ? 'text/javascript;charset=utf-8' : 'text/x-python;charset=utf-8';
    const blob = new Blob([activeCode], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = activeFileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#F3F4F6] tracking-tight">
            {copy.scripts.title}
          </h1>
          <p className="mt-1 text-sm text-[#7D8590] max-w-3xl">{copy.scripts.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopy('code', activeCode)}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#161B24] hover:bg-[#1E2532] border border-[#252C3A] text-sm font-medium text-[#F3F4F6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied === 'code' ? <Check className="w-4 h-4 text-[#4ADE80]" /> : <Copy className="w-4 h-4" />}
            <span>{copied === 'code' ? copy.actions.copied : copy.actions.copy}</span>
          </button>

          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{scriptKind === 'node' ? copy.actions.downloadNode : copy.actions.downloadPy}</span>
          </button>
        </div>
      </div>

      {/* Script Runtime Switcher */}
      <div className="inline-flex items-center p-1 bg-[#11141B] border border-[#1E2430] rounded-lg">
        <button
          type="button"
          onClick={() => setScriptKind('node')}
          className={`h-9 px-3.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            scriptKind === 'node' ? 'bg-[#1D2430] text-[#F3F4F6]' : 'text-[#7D8590] hover:text-[#E6EDF3]'
          }`}
        >
          {copy.scripts.nodeTab}
        </button>
        <button
          type="button"
          onClick={() => setScriptKind('python')}
          className={`h-9 px-3.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            scriptKind === 'python' ? 'bg-[#1D2430] text-[#F3F4F6]' : 'text-[#7D8590] hover:text-[#E6EDF3]'
          }`}
        >
          {copy.scripts.pythonTab}
        </button>
      </div>

      {scriptKind === 'node' ? (
        <section className="bg-[#11141B] border border-[#1E2430] rounded-xl p-6 space-y-3">
          <div className="text-xs font-medium text-[#9CA3AF]">{copy.scripts.nodeCommandLabel}</div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <code className="flex-1 h-10 px-3 flex items-center rounded-lg bg-[#090B0F] border border-[#1E2430] text-xs font-mono text-[#F3F4F6] overflow-x-auto whitespace-nowrap">
              {nodeCommand}
            </code>
            <button
              type="button"
              onClick={() => void handleCopy('cmd', nodeCommand)}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-3.5 rounded-lg bg-[#161B24] hover:bg-[#1E2532] border border-[#252C3A] text-xs font-medium text-[#F3F4F6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied === 'cmd' ? <Check className="w-3.5 h-3.5 text-[#4ADE80]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied === 'cmd' ? copy.actions.copied : copy.actions.copy}</span>
            </button>
          </div>
          <p className="text-xs text-[#7D8590]">{copy.scripts.nodeCommandHint}</p>
        </section>
      ) : (
        <section className="bg-[#11141B] border border-[#1E2430] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#1E2430] flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#F3F4F6]">
              {copy.scripts.repairsTitle}
            </h2>
            <span className="text-xs font-mono tabular-nums text-[#7D8590]">
              {SCRIPT_REPAIRS.length}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1E2430] text-xs font-medium text-[#7D8590]">
                  <th className="py-3 px-6 whitespace-nowrap">{copy.scripts.colIssue}</th>
                  <th className="py-3 px-4 whitespace-nowrap">{copy.scripts.colBefore}</th>
                  <th className="py-3 px-6 whitespace-nowrap">{copy.scripts.colAfter}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A202C] text-xs">
                {SCRIPT_REPAIRS.map((item) => (
                  <tr key={item.id} className="hover:bg-[#151A24] transition-colors">
                    <td className="py-3 px-6 text-[#E6EDF3] max-w-md">
                      {lang === 'ru' ? item.descriptionRu : item.descriptionEn}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#F87171] whitespace-nowrap">
                      {item.original}
                    </td>
                    <td className="py-3 px-6 font-mono text-[#4ADE80] whitespace-nowrap">
                      {item.fixed}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Code Block */}
      <section className="bg-[#11141B] border border-[#1E2430] rounded-xl overflow-hidden">
        <div className="px-6 py-3.5 border-b border-[#1E2430] flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs font-medium text-[#F3F4F6]">{activeFileName}</span>
          <span className="text-xs text-[#7D8590]">
            {scriptKind === 'node' ? 'node duallink-node.mjs' : copy.scripts.runHint}
          </span>
        </div>
        <pre className="p-6 bg-[#090B0F] overflow-x-auto max-h-[540px] text-xs font-mono leading-relaxed text-[#C9D1D9] duallink-scroll">
          <code>{activeCode}</code>
        </pre>
      </section>
    </div>
  );
}
