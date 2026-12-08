import { Activity, Globe } from 'lucide-react';
import { useState } from 'react';
import type { CopyBundle } from '../i18n/copy';
import type { DiagnosticResult, ProfileConfig } from '../shared/types';

interface DiagnosticsPanelProps {
  copy: CopyBundle;
  diagnostics: DiagnosticResult[];
  configA: ProfileConfig;
  configB: ProfileConfig;
  onRunRelayTest: (profile: 'A' | 'B') => Promise<void>;
  onRunUpstreamTest: (profile: 'A' | 'B', upstream: string) => Promise<void>;
}

export function DiagnosticsPanel({
  copy,
  diagnostics,
  configA,
  configB,
  onRunRelayTest,
  onRunUpstreamTest,
}: DiagnosticsPanelProps) {
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const runAction = async (key: string, fn: () => Promise<void>) => {
    if (busyKey) return;
    setBusyKey(key);
    try {
      await fn();
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-bold text-[#F0F6FC] tracking-tight">
          {copy.diagnostics.title}
        </h1>
        <p className="text-sm text-[#8B949E] max-w-3xl">{copy.diagnostics.subtitle}</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        <section className="flex flex-col justify-between bg-[#131820] border border-[#222936] rounded-xl p-6">
          <div>
            <div className="flex items-center gap-2.5">
              <Activity className="w-4 h-4 text-[#60A5FA]" />
              <h2 className="font-display text-base font-semibold text-[#F0F6FC]">
                {copy.diagnostics.relayCardTitle}
              </h2>
            </div>
            <p className="mt-2 text-sm text-[#8B949E] leading-relaxed">
              {copy.diagnostics.relayCardDesc}
            </p>
          </div>

          <div className="mt-6 pt-4 border-t border-[#222936] flex flex-wrap gap-3">
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => runAction('relay-a', () => onRunRelayTest('A'))}
              className="inline-flex items-center justify-center h-10 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {busyKey === 'relay-a' ? '...' : `${copy.actions.testRelayA} (${configA.listenPort})`}
            </button>
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => runAction('relay-b', () => onRunRelayTest('B'))}
              className="inline-flex items-center justify-center h-10 px-4 rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-50 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {busyKey === 'relay-b' ? '...' : `${copy.actions.testRelayB} (${configB.listenPort})`}
            </button>
          </div>
        </section>

        <section className="flex flex-col justify-between bg-[#131820] border border-[#222936] rounded-xl p-6">
          <div>
            <div className="flex items-center gap-2.5">
              <Globe className="w-4 h-4 text-[#A78BFA]" />
              <h2 className="font-display text-base font-semibold text-[#F0F6FC]">
                {copy.diagnostics.upstreamCardTitle}
              </h2>
            </div>
            <p className="mt-2 text-sm text-[#8B949E] leading-relaxed">
              {copy.diagnostics.upstreamCardDesc}
            </p>
          </div>

          <div className="mt-6 pt-4 border-t border-[#222936] flex flex-wrap gap-3">
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => runAction('up-a', () => onRunUpstreamTest('A', configA.upstream))}
              className="inline-flex items-center justify-center h-10 px-4 rounded-lg bg-[#1D2430] hover:bg-[#273142] border border-[#303A4D] disabled:opacity-50 text-sm font-medium text-[#F0F6FC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {busyKey === 'up-a' ? '...' : copy.actions.testUpstreamA}
            </button>
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => runAction('up-b', () => onRunUpstreamTest('B', configB.upstream))}
              className="inline-flex items-center justify-center h-10 px-4 rounded-lg bg-[#1D2430] hover:bg-[#273142] border border-[#303A4D] disabled:opacity-50 text-sm font-medium text-[#F0F6FC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {busyKey === 'up-b' ? '...' : copy.actions.testUpstreamB}
            </button>
          </div>
        </section>
      </div>

      {/* Diagnostic History Table */}
      <section className="bg-[#131820] border border-[#222936] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#222936] flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-[#F0F6FC]">
            {copy.diagnostics.historyTitle}
          </h2>
          <span className="text-xs font-mono tabular-nums text-[#8B949E]">
            {diagnostics.length}
          </span>
        </div>

        {diagnostics.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-[#E6EDF3]">{copy.diagnostics.emptyTitle}</p>
            <p className="mt-1 text-xs text-[#8B949E] max-w-md mx-auto">
              {copy.diagnostics.emptyDesc}
            </p>
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => runAction('relay-a', () => onRunRelayTest('A'))}
              className="mt-4 inline-flex items-center justify-center h-10 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copy.actions.runFirstCheck}
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#222936] text-xs font-medium text-[#8B949E]">
                  <th className="py-3 px-6 whitespace-nowrap">{copy.diagnostics.colTime}</th>
                  <th className="py-3 px-4 whitespace-nowrap">{copy.diagnostics.colProfile}</th>
                  <th className="py-3 px-4 whitespace-nowrap">{copy.diagnostics.colKind}</th>
                  <th className="py-3 px-4 whitespace-nowrap">{copy.diagnostics.colTarget}</th>
                  <th className="py-3 px-4 whitespace-nowrap">{copy.diagnostics.colResult}</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">{copy.diagnostics.colLatency}</th>
                  <th className="py-3 px-6 whitespace-nowrap">{copy.diagnostics.colFrames}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D2430] text-xs">
                {diagnostics.map((item) => (
                  <tr key={item.id} className="hover:bg-[#171D27] transition-colors">
                    <td className="py-3 px-6 font-mono tabular-nums text-[#8B949E] whitespace-nowrap">
                      {item.timestamp}
                    </td>
                    <td className="py-3 px-4 font-mono font-medium text-[#F0F6FC] whitespace-nowrap">
                      {item.profile}
                    </td>
                    <td className="py-3 px-4 text-[#E6EDF3] whitespace-nowrap">
                      {item.kind === 'relay-echo' ? copy.diagnostics.kindRelay : copy.diagnostics.kindUpstream}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#9CA3AF] whitespace-nowrap">
                      {item.target}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={item.ok ? 'text-[#4ADE80] font-medium' : 'text-[#F87171] font-medium'}>
                        {item.ok ? copy.diagnostics.statusPass : copy.diagnostics.statusFail}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#E6EDF3] whitespace-nowrap">
                      {item.latencyMs} ms
                    </td>
                    <td className="py-3 px-6 font-mono text-[#9CA3AF]">
                      <div className="space-y-0.5 max-w-md">
                        <div className="text-[#E6EDF3] font-sans">{item.detail}</div>
                        {item.frames.map((frame, idx) => (
                          <div key={idx} className="text-[11px] text-[#7D8590]">
                            {frame}
                          </div>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
