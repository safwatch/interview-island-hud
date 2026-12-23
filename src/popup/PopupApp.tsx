import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  PictureInPicture2,
  Power,
  ScanText,
  Settings,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  EfferdCard,
  EfferdCardContent,
  EfferdCardMeta,
  EfferdCardTitle,
  KbdBadge,
  StatusIndicator,
} from '../components/efferd/ui';
import { DEFAULT_SETTINGS, loadSettings, updateSettings } from '../shared/storage';
import type { ExtensionSettings, RuntimeCommandMessage } from '../shared/types';

export const PopupApp: React.FC = () => {
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [hostname, setHostname] = useState<string>('');
  const [tabId, setTabId] = useState<number | null>(null);
  const [siteEnabled, setSiteEnabled] = useState(false);
  const [restricted, setRestricted] = useState(false);

  useEffect(() => {
    (async () => {
      const loaded = await loadSettings();
      setSettings(loaded);

      if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.id && tab.url) {
          setTabId(tab.id);
          try {
            const url = new URL(tab.url);
            if (url.protocol === 'chrome:' || url.protocol === 'edge:' || url.protocol === 'about:') {
              setRestricted(true);
              setHostname('Chrome System Tab');
            } else {
              setHostname(url.hostname || 'local');
              const enabled = loaded.siteStates[url.hostname] ?? loaded.defaultEnabledOnNewSites;
              setSiteEnabled(enabled);
            }
          } catch {
            setRestricted(true);
          }
        }
      } else {
        setHostname('localhost');
        setSiteEnabled(true);
      }
    })();
  }, []);

  const isConfigured =
    settings.llm.provider === 'openbot-bridge'
      ? true
      : settings.llm.provider === 'gemini'
        ? Boolean(settings.llm.geminiApiKey.trim())
        : Boolean(settings.llm.openaiApiKey.trim()) ||
          /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(settings.llm.openaiBaseUrl);

  const providerChip =
    settings.llm.provider === 'openbot-bridge'
      ? 'OpenBot OAuth'
      : settings.llm.provider === 'gemini'
        ? 'Gemini API'
        : 'OpenAI-Compat';

  const toggleSite = async () => {
    if (!hostname || restricted) return;
    const next = !siteEnabled;
    setSiteEnabled(next);
    const updated = await updateSettings((cur) => ({
      ...cur,
      siteStates: { ...cur.siteStates, [hostname]: next },
    }));
    setSettings(updated);

    if (tabId && typeof chrome !== 'undefined' && chrome.tabs?.sendMessage) {
      try {
        await chrome.tabs.sendMessage(tabId, {
          type: 'SET_SITE_ENABLED',
          enabled: next,
        } satisfies RuntimeCommandMessage);
      } catch {
        // Content script may require page refresh if just installed
      }
    }
  };

  const triggerReadPage = async () => {
    if (!tabId || restricted) return;
    if (!siteEnabled) await toggleSite();
    try {
      await chrome.tabs.sendMessage(tabId, {
        type: 'READ_PAGE_AND_ASK',
      } satisfies RuntimeCommandMessage);
      window.close();
    } catch {
      // ignore
    }
  };

  const switchProfile = async (id: string) => {
    const updated = await updateSettings((cur) => ({ ...cur, activeProfileId: id }));
    setSettings(updated);
  };

  const openOptions = () => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.openOptionsPage) {
      chrome.runtime.openOptionsPage();
    } else {
      window.open('./options.html', '_blank');
    }
  };

  const openPlayground = () => {
    const url =
      typeof chrome !== 'undefined' && chrome.runtime?.getURL
        ? chrome.runtime.getURL('playground.html')
        : './playground.html';
    if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
      chrome.tabs.create({ url });
    } else {
      window.open(url, '_blank');
    }
  };

  const openFloatingHudWindow = () => {
    const url =
      typeof chrome !== 'undefined' && chrome.runtime?.getURL
        ? chrome.runtime.getURL('hud.html')
        : './hud.html';
    const width = 620;
    const height = 460;
    const left = Math.max(0, Math.round((window.screen.availWidth - width) / 2));

    if (typeof chrome !== 'undefined' && chrome.windows?.create) {
      chrome.windows.create({
        url,
        type: 'popup',
        width,
        height,
        top: 12,
        left,
        focused: true,
      });
      window.close();
    } else {
      window.open(url, 'interview-island-hud', `popup=yes,width=${width},height=${height},top=12,left=${left}`);
    }
  };

  return (
    <div className="p-3.5 flex flex-col gap-3 bg-[#09090b] text-zinc-100">
      {/* Header */}
      <div className="flex items-center justify-between px-0.5">
        <div className="flex items-center gap-2.5">
          <div className="size-8 rounded-xl border border-violet-500/35 bg-gradient-to-br from-violet-500/20 to-emerald-500/15 flex items-center justify-center">
            <Sparkles className="size-4 text-violet-300" />
          </div>
          <div>
            <h1 className="text-[13.5px] font-semibold tracking-tight text-white">Interview Island</h1>
            <div className="flex items-center gap-1.5 text-[10.5px] font-mono text-zinc-400">
              <StatusIndicator color={siteEnabled ? 'emerald' : 'zinc'} pulse={siteEnabled} />
              <span>{providerChip}</span>
            </div>
          </div>
        </div>
        <button
          onClick={openOptions}
          className="p-1.5 rounded-lg border border-white/10 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white transition cursor-pointer"
          title="Open Control Center"
        >
          <Settings className="size-4" />
        </button>
      </div>

      {/* Config Notice */}
      {!isConfigured && (
        <button
          onClick={openOptions}
          className="w-full text-left p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2 hover:bg-amber-500/15 transition cursor-pointer"
        >
          <AlertTriangle className="size-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="text-[11.5px] leading-snug text-amber-200">
            <span className="font-semibold">API Key belum diatur.</span> Klik untuk membuka Control Center atau aktifkan OpenBot OAuth Bridge.
          </div>
        </button>
      )}

      {/* Nested Efferd Site Control Card */}
      <EfferdCard>
        <EfferdCardMeta>
          <EfferdCardTitle>Active Site</EfferdCardTitle>
          <span className="font-mono text-[10.5px] text-zinc-400 truncate max-w-[160px]">
            {hostname || 'Unknown'}
          </span>
        </EfferdCardMeta>
        <EfferdCardContent className="p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs text-zinc-300">Overlay Teleprompter</div>
            <button
              onClick={toggleSite}
              disabled={restricted}
              className={`px-3 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                siteEnabled
                  ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200 hover:bg-emerald-500/30'
                  : 'bg-zinc-900 border-white/12 text-zinc-300 hover:bg-zinc-800'
              }`}
            >
              <Power className="size-3" />
              {siteEnabled ? 'Active' : 'Off'}
            </button>
          </div>

          <div className="space-y-1">
            <label className="text-[10.5px] uppercase tracking-wider text-zinc-500 font-medium">
              Profile
            </label>
            <select
              value={settings.activeProfileId}
              onChange={(e) => switchProfile(e.target.value)}
              className="clerk-input w-full h-8 px-2.5 rounded-lg text-xs font-medium text-zinc-100"
            >
              {settings.profiles.map((p) => (
                <option key={p.id} value={p.id} className="bg-zinc-950 text-zinc-100">
                  {p.name} — {p.role}
                </option>
              ))}
            </select>
          </div>
        </EfferdCardContent>
      </EfferdCard>

      {/* Primary Actions */}
      <button
        onClick={() => {
          chrome.runtime.sendMessage({ type: 'LAUNCH_DESKTOP_HUD' } satisfies RuntimeCommandMessage);
          window.setTimeout(() => window.close(), 400);
        }}
        className="w-full h-9 px-3 rounded-xl bg-gradient-to-r from-violet-500 to-indigo-500 hover:from-violet-400 hover:to-indigo-400 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer shadow-[0_6px_20px_-6px_rgba(139,92,246,0.65)]"
      >
        <PictureInPicture2 className="size-3.5" />
        Launch Desktop HUD (Stealth, Off-Screen)
      </button>
      <button
        onClick={openFloatingHudWindow}
        className="w-full h-8 px-3 rounded-xl border border-white/12 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 text-[11px] font-medium flex items-center justify-center gap-1.5 transition cursor-pointer"
      >
        Chrome HUD window (fallback)
      </button>

      <div className="grid grid-cols-2 gap-2">
        <button
          onClick={triggerReadPage}
          disabled={restricted}
          className="h-9 px-3 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-40"
        >
          <ScanText className="size-3.5" />
          Read Page
        </button>
        <button
          onClick={openPlayground}
          className="h-9 px-3 rounded-xl border border-white/12 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer"
        >
          <ExternalLink className="size-3.5 text-violet-400" />
          Practice Studio
        </button>
      </div>

      {/* Footer Safety */}
      <div className="pt-2 border-t border-white/[0.08] flex items-center justify-between gap-2 text-[11px] text-zinc-400">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="size-3.5 text-emerald-400 shrink-0" />
          Panic hide before screen-share
        </span>
        <KbdBadge>Alt+I</KbdBadge>
      </div>
    </div>
  );
};
