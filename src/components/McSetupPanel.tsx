import { Check, Copy, Search } from 'lucide-react';
import { useState } from 'react';
import type { CopyBundle } from '../i18n/copy';
import type { McPingResult, ProfileConfig } from '../shared/types';

interface McSetupPanelProps {
  copy: CopyBundle;
  configA: ProfileConfig;
  configB: ProfileConfig;
}

const PRESET_SERVERS = [
  { label: 'ReallyWorld (Рилли Ворлд)', address: 'mc.reallyworld.ru' },
  { label: 'VimeWorld', address: 'vimeworld.net' },
  { label: 'WinWorld', address: 'mc.winworld.su' },
];

export function McSetupPanel({ copy, configA, configB }: McSetupPanelProps) {
  const [copiedId, setCopiedId] = useState<'A' | 'B' | 'IP' | null>(null);
  const [serverAddr, setServerAddr] = useState('mc.reallyworld.ru');
  const [pingBusy, setPingBusy] = useState(false);
  const [pingResult, setPingResult] = useState<McPingResult | null>(null);

  const jvmArgsA = `-DsocksProxyHost=127.0.0.1 -DsocksProxyPort=${configA.listenPort}`;
  const jvmArgsB = `-DsocksProxyHost=127.0.0.1 -DsocksProxyPort=${configB.listenPort}`;

  const copyText = async (id: 'A' | 'B' | 'IP', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      setCopiedId(null);
    }
  };

  const handleCheckServer = async (addressToCheck?: string) => {
    const target = (addressToCheck ?? serverAddr).trim();
    if (!target || pingBusy) return;
    setServerAddr(target);
    setPingBusy(true);
    try {
      const res = await fetch('/api/diagnostics/mc-ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: target, mcVersion: configA.mcVersion }),
      });
      const data = (await res.json()) as McPingResult;
      setPingResult(data);
    } catch (err) {
      setPingResult({
        ok: false,
        host: target,
        port: 25565,
        latencyMs: 0,
        version: null,
        playersOnline: null,
        playersMax: null,
        motd: null,
        error: err instanceof Error ? err.message : 'Network error',
      });
    } finally {
      setPingBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#F0F6FC] tracking-tight">
          {copy.setup.title}
        </h1>
        <p className="mt-1 text-sm text-[#8B949E] max-w-3xl">{copy.setup.subtitle}</p>
      </div>

      {/* Minecraft Server IP Checker */}
      <section className="bg-[#131820] border border-[#222936] rounded-xl p-6">
        <h2 className="font-display text-base font-semibold text-[#F0F6FC]">
          {copy.setup.pingTitle}
        </h2>
        <p className="mt-1 text-sm text-[#8B949E] max-w-3xl">{copy.setup.pingDesc}</p>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {PRESET_SERVERS.map((srv) => (
            <button
              key={srv.address}
              type="button"
              onClick={() => void handleCheckServer(srv.address)}
              className={`h-8 px-3 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                serverAddr === srv.address
                  ? 'bg-[#1D2430] border-[#3B82F6] text-[#F0F6FC]'
                  : 'bg-[#0B0E13] border-[#222936] text-[#9CA3AF] hover:text-[#F0F6FC]'
              }`}
            >
              {srv.label} · <span className="font-mono">{srv.address}</span>
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleCheckServer();
          }}
          className="mt-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
        >
          <input
            type="text"
            value={serverAddr}
            onChange={(e) => setServerAddr(e.target.value)}
            placeholder={copy.setup.pingPlaceholder}
            className="flex-1 h-10 px-3 rounded-lg bg-[#0B0E13] border border-[#262F3F] text-sm font-mono text-[#F0F6FC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          />
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => copyText('IP', serverAddr)}
              className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg bg-[#1D2430] hover:bg-[#273142] border border-[#303A4D] text-xs font-medium text-[#F0F6FC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedId === 'IP' ? <Check className="w-3.5 h-3.5 text-[#4ADE80]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'IP' ? copy.actions.copied : copy.actions.copy}</span>
            </button>
            <button
              type="submit"
              disabled={pingBusy}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Search className="w-4 h-4" />
              <span>{pingBusy ? copy.setup.pinging : copy.setup.pingAction}</span>
            </button>
          </div>
        </form>

        {pingResult && (
          <div className="mt-4 pt-4 border-t border-[#222936] text-xs space-y-1.5">
            {pingResult.ok ? (
              <>
                <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                  <span className="text-[#4ADE80] font-semibold">Онлайн</span>
                  <span className="text-[#5C6675]" aria-hidden="true">·</span>
                  <span className="text-[#F0F6FC]">{pingResult.host}:{pingResult.port}</span>
                  <span className="text-[#5C6675]" aria-hidden="true">·</span>
                  <span className="text-[#9CA3AF]">{pingResult.latencyMs} ms</span>
                  {pingResult.version && (
                    <>
                      <span className="text-[#5C6675]" aria-hidden="true">·</span>
                      <span className="text-[#E6EDF3]">{pingResult.version}</span>
                    </>
                  )}
                  {pingResult.playersOnline !== null && pingResult.playersMax !== null && (
                    <>
                      <span className="text-[#5C6675]" aria-hidden="true">·</span>
                      <span className="text-[#E6EDF3]">
                        {pingResult.playersOnline} / {pingResult.playersMax}
                      </span>
                    </>
                  )}
                </div>
                {pingResult.motd && (
                  <p className="text-[#8B949E] font-mono break-words">{pingResult.motd}</p>
                )}
              </>
            ) : (
              <div className="font-mono text-[#F87171]">
                {pingResult.error ?? 'Сервер недоступен'}
              </div>
            )}
          </div>
        )}
      </section>

      {/* JVM Arguments */}
      <section className="bg-[#131820] border border-[#222936] rounded-xl p-6">
        <h2 className="font-display text-base font-semibold text-[#F0F6FC]">
          {copy.setup.jvmTitle}
        </h2>
        <p className="mt-1 text-sm text-[#8B949E]">{copy.setup.jvmDesc}</p>

        <div className="mt-5 grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-[#E6EDF3]">{copy.setup.clientALabel}</span>
              <span className="text-xs font-mono tabular-nums text-[#60A5FA]">
                127.0.0.1:{configA.listenPort}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 h-10 px-3 flex items-center rounded-lg bg-[#0B0E13] border border-[#262F3F] text-xs font-mono text-[#E6EDF3] overflow-x-auto whitespace-nowrap">
                {jvmArgsA}
              </code>
              <button
                type="button"
                onClick={() => copyText('A', jvmArgsA)}
                className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg bg-[#1D2430] hover:bg-[#273142] border border-[#303A4D] text-xs font-medium text-[#F0F6FC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedId === 'A' ? <Check className="w-3.5 h-3.5 text-[#4ADE80]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'A' ? copy.actions.copied : copy.actions.copy}</span>
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-[#E6EDF3]">{copy.setup.clientBLabel}</span>
              <span className="text-xs font-mono tabular-nums text-[#A78BFA]">
                127.0.0.1:{configB.listenPort}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 h-10 px-3 flex items-center rounded-lg bg-[#0B0E13] border border-[#262F3F] text-xs font-mono text-[#E6EDF3] overflow-x-auto whitespace-nowrap">
                {jvmArgsB}
              </code>
              <button
                type="button"
                onClick={() => copyText('B', jvmArgsB)}
                className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg bg-[#1D2430] hover:bg-[#273142] border border-[#303A4D] text-xs font-medium text-[#F0F6FC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedId === 'B' ? <Check className="w-3.5 h-3.5 text-[#4ADE80]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'B' ? copy.actions.copied : copy.actions.copy}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Launch Steps */}
      <section className="bg-[#131820] border border-[#222936] rounded-xl p-6">
        <h2 className="font-display text-base font-semibold text-[#F0F6FC]">
          {copy.setup.stepsTitle}
        </h2>
        <div className="mt-4 divide-y divide-[#222936]">
          {copy.setup.steps.map((step, index) => (
            <div key={step.title} className="py-4 first:pt-2 last:pb-0 flex items-start gap-4">
              <span className="font-mono tabular-nums text-xs font-semibold text-[#60A5FA] pt-0.5 shrink-0">
                0{index + 1}.
              </span>
              <div>
                <h3 className="text-sm font-semibold text-[#F0F6FC]">{step.title}</h3>
                <p className="mt-1 text-sm text-[#8B949E] leading-relaxed">{step.body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
