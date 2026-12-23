import React, { useEffect, useState } from 'react';
import {
  Bot,
  Briefcase,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Plug,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sliders,
  Sparkles,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  CopyCodeBox,
  DecorCorner,
  EfferdCard,
  EfferdCardContent,
  EfferdCardMeta,
  EfferdCardTitle,
  KbdBadge,
  SettingsField,
  StatusIndicator,
} from '../components/efferd/ui';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from '../shared/storage';
import type {
  AnswerLanguage,
  ExtensionSettings,
  InterviewProfile,
  ResponseStyle,
  RuntimeCommandMessage,
} from '../shared/types';

type TabKey = 'provider' | 'profiles' | 'teleprompter' | 'openbot';

interface BridgeHealth {
  reachable: boolean;
  openbotConnected: boolean;
  agents: Array<{ id?: string; name?: string }>;
  error?: string | null;
}

const OPENAI_PRESETS = [
  { label: 'Moyra AI (GLM Flash)', baseUrl: 'https://api.moyra.my.id/v1', model: 'moyra/glm-5.3-flash' },
  { label: 'Moyra AI (GPT Luna)', baseUrl: 'https://api.moyra.my.id/v1', model: 'moyra/gpt-6-luna' },
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
  { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'google/gemini-2.5-flash' },
  { label: 'Ollama', baseUrl: 'http://localhost:11434/v1', model: 'llama3.1:8b' },
];

const GEMINI_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.5-pro',
];

export const OptionsApp: React.FC = () => {
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [tab, setTab] = useState<TabKey>('provider');
  const [selectedProfileId, setSelectedProfileId] = useState<string>(DEFAULT_SETTINGS.activeProfileId);
  const [showKey, setShowKey] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const [checkingBridge, setCheckingBridge] = useState(false);
  const [bridgeHealth, setBridgeHealth] = useState<BridgeHealth | null>(null);

  useEffect(() => {
    loadSettings().then((loaded) => {
      setSettings(loaded);
      setSelectedProfileId(loaded.activeProfileId);
    });
  }, []);

  const persist = async (next: ExtensionSettings) => {
    setSettings(next);
    await saveSettings(next);
    // Also sync to local bridge file so Chrome Extension & Desktop HUD share the exact same config
    fetch('http://127.0.0.1:4177/v1/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    }).catch(() => {});
    setSavedToast(true);
    window.setTimeout(() => setSavedToast(false), 1800);
  };

  const selectedProfile =
    settings.profiles.find((p) => p.id === selectedProfileId) ?? settings.profiles[0];

  const updateSelectedProfile = (patch: Partial<InterviewProfile>) => {
    const nextProfiles = settings.profiles.map((p) =>
      p.id === selectedProfile.id ? { ...p, ...patch } : p,
    );
    setSettings((prev) => ({ ...prev, profiles: nextProfiles }));
  };

  const addNewProfile = () => {
    const id = `profile_${Date.now()}`;
    const created: InterviewProfile = {
      id,
      name: 'New Interview Profile',
      company: '',
      role: 'Senior Frontend Engineer',
      platform: 'general',
      language: 'en',
      style: 'concise',
      context: '',
      cvHighlights: selectedProfile?.cvHighlights ?? '',
    };
    const next = {
      ...settings,
      profiles: [...settings.profiles, created],
      activeProfileId: id,
    };
    setSettings(next);
    setSelectedProfileId(id);
  };

  const deleteProfile = (id: string) => {
    if (settings.profiles.length <= 1) return;
    const remaining = settings.profiles.filter((p) => p.id !== id);
    const nextActive = settings.activeProfileId === id ? remaining[0].id : settings.activeProfileId;
    const next = { ...settings, profiles: remaining, activeProfileId: nextActive };
    setSettings(next);
    setSelectedProfileId(remaining[0].id);
  };

  const checkBridge = async () => {
    setCheckingBridge(true);
    try {
      const base = (settings.llm.openbotBridgeUrl || 'http://127.0.0.1:4177/v1').replace(/\/+$/, '');
      const healthUrl = base.endsWith('/v1') ? `${base}/health` : `${base}/v1/health`;
      const res = await fetch(healthUrl, { method: 'GET' });
      const data = await res.json();
      setBridgeHealth({
        reachable: true,
        openbotConnected: Boolean(data.openbotConnected),
        agents: Array.isArray(data.agents) ? data.agents : [],
        error: data.error || null,
      });
    } catch {
      setBridgeHealth({
        reachable: false,
        openbotConnected: false,
        agents: [],
        error: 'Bridge belum berjalan. Jalankan `pnpm bridge` di d:\\web\\interview-helper.',
      });
    } finally {
      setCheckingBridge(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      await saveSettings(settings);
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        const res = await chrome.runtime.sendMessage({
          type: 'TEST_CONNECTION',
          llm: settings.llm,
        } satisfies RuntimeCommandMessage);
        setTestResult({ ok: Boolean(res?.ok), message: res?.message || 'Unknown response' });
      } else {
        // Direct bridge health check when running in local Vite preview
        if (settings.llm.provider === 'openbot-bridge') {
          await checkBridge();
          setTestResult({
            ok: true,
            message: 'Bridge health dicek langsung. Muat di Chrome Extension untuk tes streaming penuh.',
          });
        } else {
          setTestResult({
            ok: true,
            message: 'Preview mode aktif. Muat dist/ di chrome://extensions untuk tes koneksi live.',
          });
        }
      }
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  const openPlayground = () => {
    const url =
      typeof chrome !== 'undefined' && chrome.runtime?.getURL
        ? chrome.runtime.getURL('playground.html')
        : './playground.html';
    window.open(url, '_blank');
  };

  const providerLabel =
    settings.llm.provider === 'openbot-bridge'
      ? 'OpenBot OAuth'
      : settings.llm.provider === 'gemini'
        ? settings.llm.geminiModel
        : settings.llm.openaiModel;

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 pb-20">
      {/* Clerk-inspired Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#09090b]/85 backdrop-blur-xl">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="size-9 rounded-xl border border-violet-500/35 bg-gradient-to-br from-violet-500/20 via-indigo-500/15 to-emerald-500/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] flex items-center justify-center shrink-0">
              <Sparkles className="size-4 text-violet-300" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-[15px] font-semibold tracking-tight text-white truncate">
                  Interview Island
                </h1>
                <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-zinc-900 px-2 py-0.5 text-[11px] font-mono text-zinc-300">
                  <StatusIndicator color="emerald" pulse={false} />
                  {providerLabel}
                </span>
              </div>
              <p className="text-xs text-zinc-400 truncate">
                Webcam Teleprompter HUD · OpenBot OAuth Add-on
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={openPlayground}
              className="h-9 px-3.5 rounded-xl border border-white/[0.1] bg-zinc-900/80 hover:bg-zinc-800/90 text-xs font-medium text-zinc-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
            >
              <ExternalLink className="size-3.5 text-zinc-400" />
              Practice Studio
            </button>
            <button
              onClick={() => persist(settings)}
              className="h-9 px-4 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer shadow-[0_1px_2px_rgba(0,0,0,0.5)]"
            >
              <Save className="size-3.5" />
              {savedToast ? 'Saved' : 'Save Changes'}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 pt-8 space-y-6">
        {/* Page Heading + Efferd settings-8 Recessed Pill Tabs */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl font-semibold tracking-tight text-white">Control Center</h2>
            <p className="text-[13px] text-zinc-400">
              Konfigurasi provider AI (OpenBot OAuth / Gemini / OpenAI), profil interview, dan ergonomi teleprompter.
            </p>
          </div>

          <div className="inline-flex rounded-xl border border-white/[0.08] bg-zinc-900/75 p-1 overflow-x-auto max-w-full">
            {(
              [
                { key: 'provider', label: 'AI & Bridge', icon: Cpu },
                { key: 'profiles', label: 'Profiles', icon: Briefcase },
                { key: 'teleprompter', label: 'Teleprompter', icon: Sliders },
                { key: 'openbot', label: 'OpenBot Add-on', icon: Bot },
              ] as const
            ).map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`relative px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
                  tab === key
                    ? 'bg-[#111114] text-white border border-white/[0.1] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] efferd-sheen'
                    : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                }`}
              >
                <Icon className="size-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* TAB 1: AI PROVIDER & OPENBOT BRIDGE */}
        {tab === 'provider' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 space-y-5">
              <EfferdCard>
                <EfferdCardMeta>
                  <EfferdCardTitle icon={<Cpu className="size-3.5 text-violet-400" />}>
                    Inference Engine
                  </EfferdCardTitle>
                  <span className="text-[11px] font-mono text-zinc-500">SSE Streaming</span>
                </EfferdCardMeta>

                <EfferdCardContent className="divide-y divide-white/[0.06]">
                  {/* Provider Selector Grid */}
                  <div className="p-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {(
                      [
                        {
                          id: 'openbot-bridge',
                          title: 'OpenBot OAuth',
                          badge: 'Recommended',
                          desc: 'Pakai OAuth Gemini & GitHub Copilot milik OpenBot tanpa API key baru.',
                        },
                        {
                          id: 'gemini',
                          title: 'Google Gemini API',
                          badge: 'Fastest',
                          desc: 'Direct SSE ke Gemini 2.5 Flash (~0.5s first token).',
                        },
                        {
                          id: 'openai-compatible',
                          title: 'OpenAI-Compatible',
                          badge: 'Flexible',
                          desc: 'OpenAI, Groq, OpenRouter, atau Ollama lokal.',
                        },
                      ] as const
                    ).map((opt) => {
                      const active = settings.llm.provider === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            setSettings((s) => ({ ...s, llm: { ...s.llm, provider: opt.id } }))
                          }
                          className={`relative p-3.5 rounded-xl border text-left transition cursor-pointer flex flex-col gap-1.5 ${
                            active
                              ? 'border-violet-500/55 bg-violet-500/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                              : 'border-white/[0.08] bg-zinc-950/60 hover:border-white/[0.16] hover:bg-zinc-900/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13px] font-semibold text-white">{opt.title}</span>
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                                active
                                  ? 'bg-violet-500/25 text-violet-200'
                                  : 'bg-white/[0.06] text-zinc-400'
                              }`}
                            >
                              {opt.badge}
                            </span>
                          </div>
                          <p className="text-[11.5px] leading-relaxed text-zinc-400">{opt.desc}</p>
                        </button>
                      );
                    })}
                  </div>

                  {/* OPENBOT BRIDGE CONFIG */}
                  {settings.llm.provider === 'openbot-bridge' && (
                    <>
                      <SettingsField
                        title="Local Bridge URL"
                        description="Endpoint lokal yang menjembatani Chrome Extension ke OpenBot CLI."
                      >
                        <input
                          type="text"
                          value={settings.llm.openbotBridgeUrl}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              llm: { ...s.llm, openbotBridgeUrl: e.target.value },
                            }))
                          }
                          className="clerk-input h-9 w-full sm:max-w-xs rounded-lg px-3 font-mono text-xs text-zinc-100"
                        />
                      </SettingsField>

                      <SettingsField
                        title="Target OpenBot Agent"
                        description='Isi "auto" untuk otomatis pilih Interview Coach / agent aktif, atau pilih dari hasil scan.'
                      >
                        <div className="flex items-center gap-2 w-full sm:max-w-xs">
                          <input
                            type="text"
                            value={settings.llm.openbotAgent}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                llm: { ...s.llm, openbotAgent: e.target.value },
                              }))
                            }
                            placeholder="auto"
                            className="clerk-input h-9 flex-1 rounded-lg px-3 font-mono text-xs text-zinc-100"
                          />
                          <button
                            type="button"
                            onClick={checkBridge}
                            disabled={checkingBridge}
                            className="h-9 px-3 rounded-lg border border-white/10 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`size-3.5 ${checkingBridge ? 'animate-spin' : ''}`}
                            />
                            Scan
                          </button>
                        </div>
                      </SettingsField>

                      <div className="px-5 py-4 space-y-3 bg-zinc-950/40">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-zinc-400">Jalankan bridge di terminal lokal:</span>
                          {bridgeHealth && (
                            <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                              <StatusIndicator
                                color={
                                  bridgeHealth.openbotConnected
                                    ? 'emerald'
                                    : bridgeHealth.reachable
                                      ? 'amber'
                                      : 'rose'
                                }
                                pulse={bridgeHealth.openbotConnected}
                              />
                              <span
                                className={
                                  bridgeHealth.openbotConnected
                                    ? 'text-emerald-300'
                                    : bridgeHealth.reachable
                                      ? 'text-amber-300'
                                      : 'text-rose-300'
                                }
                              >
                                {bridgeHealth.openbotConnected
                                  ? `Connected (${bridgeHealth.agents.length} agent)`
                                  : bridgeHealth.reachable
                                    ? 'Bridge OK · OpenBot Local scripts off'
                                    : 'Bridge Offline'}
                              </span>
                            </span>
                          )}
                        </div>
                        <CopyCodeBox label="$" value="pnpm bridge" />
                        {bridgeHealth?.agents && bridgeHealth.agents.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {bridgeHealth.agents.map((a, i) => {
                              const id = a.id || a.name || `agent-${i}`;
                              return (
                                <button
                                  key={id}
                                  type="button"
                                  onClick={() =>
                                    setSettings((s) => ({
                                      ...s,
                                      llm: { ...s.llm, openbotAgent: id },
                                    }))
                                  }
                                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono border cursor-pointer transition ${
                                    settings.llm.openbotAgent === id
                                      ? 'border-violet-400/50 bg-violet-500/20 text-violet-200'
                                      : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.08]'
                                  }`}
                                >
                                  {a.name || id}
                                </button>
                              );
                            })}
                          </div>
                        )}
                        {bridgeHealth?.error && (
                          <p className="text-[11.5px] text-amber-300/90 leading-relaxed">
                            {bridgeHealth.error}
                          </p>
                        )}
                      </div>
                    </>
                  )}

                  {/* GEMINI API CONFIG */}
                  {settings.llm.provider === 'gemini' && (
                    <>
                      <SettingsField
                        title="Gemini API Key"
                        description="Disimpan lokal di chrome.storage.local, tidak pernah keluar kecuali ke Google API."
                      >
                        <div className="relative w-full sm:max-w-xs">
                          <input
                            type={showKey ? 'text' : 'password'}
                            value={settings.llm.geminiApiKey}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                llm: { ...s.llm, geminiApiKey: e.target.value },
                              }))
                            }
                            placeholder="AIzaSy..."
                            className="clerk-input h-9 w-full rounded-lg pl-3 pr-9 font-mono text-xs text-zinc-100"
                          />
                          <button
                            type="button"
                            onClick={() => setShowKey((v) => !v)}
                            className="absolute right-2.5 top-2.5 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                          >
                            {showKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                          </button>
                        </div>
                      </SettingsField>

                      <SettingsField
                        title="Gemini Model"
                        description="gemini-2.5-flash direkomendasikan untuk respons teleprompter tercepat."
                      >
                        <div className="w-full sm:max-w-xs space-y-2">
                          <input
                            type="text"
                            value={settings.llm.geminiModel}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                llm: { ...s.llm, geminiModel: e.target.value },
                              }))
                            }
                            className="clerk-input h-9 w-full rounded-lg px-3 font-mono text-xs text-zinc-100"
                          />
                          <div className="flex flex-wrap gap-1.5">
                            {GEMINI_MODELS.map((m) => (
                              <button
                                key={m}
                                type="button"
                                onClick={() =>
                                  setSettings((s) => ({ ...s, llm: { ...s.llm, geminiModel: m } }))
                                }
                                className={`px-2 py-0.5 rounded-md text-[11px] font-mono border cursor-pointer transition ${
                                  settings.llm.geminiModel === m
                                    ? 'border-violet-400/50 bg-violet-500/20 text-violet-200'
                                    : 'border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:text-zinc-200'
                                }`}
                              >
                                {m}
                              </button>
                            ))}
                          </div>
                        </div>
                      </SettingsField>
                    </>
                  )}

                  {/* OPENAI-COMPATIBLE CONFIG */}
                  {settings.llm.provider === 'openai-compatible' && (
                    <>
                      <SettingsField
                        title="Quick Presets"
                        description="Isi otomatis Base URL dan model default untuk provider populer."
                      >
                        <div className="flex flex-wrap gap-1.5">
                          {OPENAI_PRESETS.map((p) => (
                            <button
                              key={p.label}
                              type="button"
                              onClick={() =>
                                setSettings((s) => ({
                                  ...s,
                                  llm: {
                                    ...s.llm,
                                    openaiBaseUrl: p.baseUrl,
                                    openaiModel: p.model,
                                  },
                                }))
                              }
                              className="px-2.5 py-1 rounded-lg text-xs border border-white/10 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 cursor-pointer transition"
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>
                      </SettingsField>

                      <SettingsField title="Base URL" description="Endpoint kompatibel /chat/completions.">
                        <input
                          type="text"
                          value={settings.llm.openaiBaseUrl}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              llm: { ...s.llm, openaiBaseUrl: e.target.value },
                            }))
                          }
                          className="clerk-input h-9 w-full sm:max-w-xs rounded-lg px-3 font-mono text-xs text-zinc-100"
                        />
                      </SettingsField>

                      <SettingsField
                        title="API Key"
                        description="Kosongkan bila menggunakan Ollama / server lokal."
                      >
                        <div className="relative w-full sm:max-w-xs">
                          <input
                            type={showKey ? 'text' : 'password'}
                            value={settings.llm.openaiApiKey}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                llm: { ...s.llm, openaiApiKey: e.target.value },
                              }))
                            }
                            placeholder="sk-..."
                            className="clerk-input h-9 w-full rounded-lg pl-3 pr-9 font-mono text-xs text-zinc-100"
                          />
                          <button
                            type="button"
                            onClick={() => setShowKey((v) => !v)}
                            className="absolute right-2.5 top-2.5 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                          >
                            {showKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                          </button>
                        </div>
                      </SettingsField>

                      <SettingsField title="Model Name" description="ID model target di provider tersebut.">
                        <input
                          type="text"
                          value={settings.llm.openaiModel}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              llm: { ...s.llm, openaiModel: e.target.value },
                            }))
                          }
                          className="clerk-input h-9 w-full sm:max-w-xs rounded-lg px-3 font-mono text-xs text-zinc-100"
                        />
                      </SettingsField>
                    </>
                  )}

                  {/* Temperature & Test Connection Row */}
                  <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-zinc-400">
                        Temperature{' '}
                        <span className="font-mono text-zinc-200">{settings.llm.temperature}</span>
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.1}
                        value={settings.llm.temperature}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            llm: { ...s.llm, temperature: parseFloat(e.target.value) },
                          }))
                        }
                        className="w-28 accent-violet-500"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={handleTestConnection}
                      disabled={testing}
                      className="h-9 px-4 rounded-xl border border-white/12 bg-zinc-900 hover:bg-zinc-800 text-xs font-semibold text-white inline-flex items-center gap-2 transition cursor-pointer disabled:opacity-50"
                    >
                      {testing ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Plug className="size-3.5 text-emerald-400" />
                      )}
                      Test Connection
                    </button>
                  </div>

                  {testResult && (
                    <div
                      className={`mx-5 mb-4 p-3 rounded-xl border text-xs flex items-start gap-2 ${
                        testResult.ok
                          ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
                          : 'bg-rose-500/10 border-rose-400/30 text-rose-200'
                      }`}
                    >
                      {testResult.ok ? (
                        <CheckCircle2 className="size-4 shrink-0 mt-0.5 text-emerald-400" />
                      ) : (
                        <XCircle className="size-4 shrink-0 mt-0.5 text-rose-400" />
                      )}
                      <span>{testResult.message}</span>
                    </div>
                  )}
                </EfferdCardContent>
              </EfferdCard>
            </div>

            {/* Right Sidebar: Shortcuts & Safety */}
            <div className="lg:col-span-4 space-y-5">
              <EfferdCard>
                <EfferdCardMeta>
                  <EfferdCardTitle icon={<Terminal className="size-3.5 text-zinc-400" />}>
                    Hotkeys
                  </EfferdCardTitle>
                </EfferdCardMeta>
                <EfferdCardContent className="divide-y divide-white/[0.06] px-4 py-1 text-xs">
                  <div className="py-3 flex items-center justify-between">
                    <span className="text-zinc-300">Read Page &amp; Stream</span>
                    <KbdBadge>Alt + R</KbdBadge>
                  </div>
                  <div className="py-3 flex items-center justify-between">
                    <span className="text-zinc-300">Panic Hide / Show</span>
                    <KbdBadge>Alt + I</KbdBadge>
                  </div>
                  <div className="py-3 flex items-center justify-between">
                    <span className="text-zinc-300">Collapse to Pill</span>
                    <KbdBadge>Esc</KbdBadge>
                  </div>
                </EfferdCardContent>
              </EfferdCard>

              <EfferdCard>
                <EfferdCardMeta>
                  <EfferdCardTitle icon={<ShieldCheck className="size-3.5 text-emerald-400" />}>
                    Interview Safety
                  </EfferdCardTitle>
                </EfferdCardMeta>
                <EfferdCardContent className="p-4 text-xs leading-relaxed text-zinc-400 space-y-2.5">
                  <p>
                    <strong className="text-zinc-200">Paired (Hireflix):</strong> Hanya merekam kamera &amp; mikrofon, sehingga overlay browser tidak terlihat di rekaman.
                  </p>
                  <p>
                    <strong className="text-zinc-200">NinjaOne (Zoom):</strong> Aman selama kamera saja yang aktif. Tekan <KbdBadge>Alt+I</KbdBadge> sebelum melakukan *share screen*.
                  </p>
                </EfferdCardContent>
              </EfferdCard>
            </div>
          </div>
        )}

        {/* TAB 2: INTERVIEW PROFILES */}
        {tab === 'profiles' && selectedProfile && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-4">
              <EfferdCard>
                <EfferdCardMeta>
                  <EfferdCardTitle icon={<Briefcase className="size-3.5 text-violet-400" />}>
                    Saved Profiles
                  </EfferdCardTitle>
                  <button
                    type="button"
                    onClick={addNewProfile}
                    className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium text-zinc-200 hover:bg-white/[0.12] cursor-pointer"
                  >
                    <Plus className="size-3" /> New
                  </button>
                </EfferdCardMeta>
                <EfferdCardContent className="p-2 space-y-1">
                  {settings.profiles.map((p) => {
                    const isSelected = p.id === selectedProfile.id;
                    const isActive = settings.activeProfileId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedProfileId(p.id)}
                        className={`w-full text-left px-3 py-2.5 rounded-lg border transition cursor-pointer flex items-center justify-between gap-2 ${
                          isSelected
                            ? 'border-violet-500/45 bg-violet-500/10'
                            : 'border-transparent hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium text-white truncate">{p.name}</div>
                          <div className="text-[11px] text-zinc-400 truncate">
                            {p.company || 'Company'} · {p.role || 'Role'}
                          </div>
                        </div>
                        {isActive && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-2 py-0.5 text-[10px] font-medium text-emerald-300 shrink-0">
                            <StatusIndicator color="emerald" pulse={false} />
                            Active
                          </span>
                        )}
                      </button>
                    );
                  })}
                </EfferdCardContent>
              </EfferdCard>
            </div>

            <div className="lg:col-span-8">
              <EfferdCard>
                <EfferdCardMeta>
                  <EfferdCardTitle>Profile Configuration</EfferdCardTitle>
                  <div className="flex items-center gap-2">
                    {settings.activeProfileId !== selectedProfile.id && (
                      <button
                        type="button"
                        onClick={() =>
                          setSettings((s) => ({ ...s, activeProfileId: selectedProfile.id }))
                        }
                        className="rounded-md border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
                      >
                        Set Active
                      </button>
                    )}
                    {settings.profiles.length > 1 && (
                      <button
                        type="button"
                        onClick={() => deleteProfile(selectedProfile.id)}
                        className="rounded-md border border-rose-500/30 bg-rose-500/10 p-1 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                        title="Delete profile"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </div>
                </EfferdCardMeta>

                <EfferdCardContent className="divide-y divide-white/[0.06]">
                  <SettingsField title="Profile Label" description="Nama tampil di dropdown Dynamic Island.">
                    <input
                      value={selectedProfile.name}
                      onChange={(e) => updateSelectedProfile({ name: e.target.value })}
                      className="clerk-input h-9 w-full sm:max-w-xs rounded-lg px-3 text-xs text-white"
                    />
                  </SettingsField>

                  <SettingsField title="Company & Target Role" description="Menyelaraskan framing jawaban AI.">
                    <div className="grid grid-cols-2 gap-2 w-full sm:max-w-xs">
                      <input
                        value={selectedProfile.company}
                        onChange={(e) => updateSelectedProfile({ company: e.target.value })}
                        placeholder="Company"
                        className="clerk-input h-9 rounded-lg px-3 text-xs text-white"
                      />
                      <input
                        value={selectedProfile.role}
                        onChange={(e) => updateSelectedProfile({ role: e.target.value })}
                        placeholder="Role"
                        className="clerk-input h-9 rounded-lg px-3 text-xs text-white"
                      />
                    </div>
                  </SettingsField>

                  <SettingsField title="Style & Spoken Language" description="Struktur poin dan bahasa jawaban.">
                    <div className="grid grid-cols-2 gap-2 w-full sm:max-w-xs">
                      <select
                        value={selectedProfile.style}
                        onChange={(e) =>
                          updateSelectedProfile({ style: e.target.value as ResponseStyle })
                        }
                        className="clerk-input h-9 rounded-lg px-2.5 text-xs text-white"
                      >
                        <option value="cues" className="bg-zinc-950">Cue Cards (3-5 Keywords)</option>
                        <option value="concise" className="bg-zinc-950">Concise Bullets</option>
                        <option value="star" className="bg-zinc-950">STAR Method</option>
                        <option value="technical" className="bg-zinc-950">Technical Depth</option>
                        <option value="conversational" className="bg-zinc-950">Conversational</option>
                      </select>
                      <select
                        value={selectedProfile.language}
                        onChange={(e) =>
                          updateSelectedProfile({ language: e.target.value as AnswerLanguage })
                        }
                        className="clerk-input h-9 rounded-lg px-2.5 text-xs text-white"
                      >
                        <option value="en" className="bg-zinc-950">English</option>
                        <option value="id" className="bg-zinc-950">Indonesian</option>
                        <option value="bilingual" className="bg-zinc-950">EN + ID cues</option>
                      </select>
                    </div>
                  </SettingsField>

                  <div className="p-5 space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-[13px] font-medium text-zinc-200">
                        Interview &amp; Company Context
                      </label>
                      <textarea
                        rows={3}
                        value={selectedProfile.context}
                        onChange={(e) => updateSelectedProfile({ context: e.target.value })}
                        className="clerk-input w-full rounded-xl p-3 text-xs leading-relaxed text-zinc-100"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[13px] font-medium text-zinc-200">
                        Real CV / Portfolio Highlights (Ground Truth)
                      </label>
                      <textarea
                        rows={5}
                        value={selectedProfile.cvHighlights}
                        onChange={(e) => updateSelectedProfile({ cvHighlights: e.target.value })}
                        className="clerk-input w-full rounded-xl p-3 text-xs leading-relaxed text-zinc-100"
                      />
                    </div>
                  </div>
                </EfferdCardContent>
              </EfferdCard>
            </div>
          </div>
        )}

        {/* TAB 3: TELEPROMPTER ERGONOMICS + LIVE PREVIEW */}
        {tab === 'teleprompter' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5">
              <EfferdCard>
                <EfferdCardMeta>
                  <EfferdCardTitle icon={<Sliders className="size-3.5 text-violet-400" />}>
                    HUD Typography &amp; Geometry
                  </EfferdCardTitle>
                </EfferdCardMeta>
                <EfferdCardContent className="p-5 space-y-5">
                  {(
                    [
                      { key: 'fontSize', label: 'Font Size', min: 13, max: 24, step: 1, unit: 'px' },
                      { key: 'islandWidth', label: 'Island Width', min: 460, max: 760, step: 10, unit: 'px' },
                      { key: 'maxBodyHeight', label: 'Max Reading Height', min: 220, max: 520, step: 10, unit: 'px' },
                      { key: 'autoScrollSpeed', label: 'Auto-Scroll Speed', min: 12, max: 70, step: 2, unit: 'px/s' },
                    ] as const
                  ).map((ctrl) => (
                    <div key={ctrl.key} className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-zinc-300">{ctrl.label}</span>
                        <span className="font-mono text-violet-300">
                          {settings.appearance[ctrl.key]}
                          {ctrl.unit}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={ctrl.min}
                        max={ctrl.max}
                        step={ctrl.step}
                        value={settings.appearance[ctrl.key]}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            appearance: { ...s.appearance, [ctrl.key]: Number(e.target.value) },
                          }))
                        }
                        className="w-full accent-violet-500"
                      />
                    </div>
                  ))}

                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-zinc-300">Glass Opacity</span>
                      <span className="font-mono text-violet-300">
                        {Math.round(settings.appearance.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.72}
                      max={0.98}
                      step={0.02}
                      value={settings.appearance.opacity}
                      onChange={(e) =>
                        setSettings((s) => ({
                          ...s,
                          appearance: { ...s.appearance, opacity: Number(e.target.value) },
                        }))
                      }
                      className="w-full accent-violet-500"
                    />
                  </div>

                  <div className="pt-3 border-t border-white/[0.06] space-y-3">
                    <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                      <span>High-Contrast Text (#FFFFFF)</span>
                      <input
                        type="checkbox"
                        checked={settings.appearance.highContrast}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            appearance: { ...s.appearance, highContrast: e.target.checked },
                          }))
                        }
                        className="accent-violet-500 size-4"
                      />
                    </label>
                    <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                      <span>Show Detected Question Header</span>
                      <input
                        type="checkbox"
                        checked={settings.appearance.showQuestionHeader}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            appearance: { ...s.appearance, showQuestionHeader: e.target.checked },
                          }))
                        }
                        className="accent-violet-500 size-4"
                      />
                    </label>
                  </div>
                </EfferdCardContent>
              </EfferdCard>
            </div>

            <div className="lg:col-span-7">
              <EfferdCard className="h-full">
                <EfferdCardMeta>
                  <EfferdCardTitle icon={<Sparkles className="size-3.5 text-emerald-400" />}>
                    Live Webcam Eye-Line Preview
                  </EfferdCardTitle>
                  <span className="text-[11px] font-mono text-zinc-500">
                    {settings.appearance.islandWidth}px · {settings.appearance.fontSize}px
                  </span>
                </EfferdCardMeta>
                <EfferdCardContent className="relative p-6 efferd-dot-grid flex flex-col items-center justify-start min-h-[400px]">
                  <DecorCorner position="top-left" />
                  <DecorCorner position="top-right" />
                  <DecorCorner position="bottom-left" />
                  <DecorCorner position="bottom-right" />

                  <div
                    style={{
                      width: `${Math.min(settings.appearance.islandWidth, 560)}px`,
                      maxWidth: '100%',
                      background: `rgba(9, 9, 11, ${settings.appearance.opacity})`,
                    }}
                    className="rounded-2xl border border-white/[0.12] shadow-[0_24px_60px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.08)] overflow-hidden"
                  >
                    <div className="h-9 px-3.5 border-b border-white/[0.07] flex items-center justify-between text-[11px] text-zinc-300">
                      <div className="flex items-center gap-2">
                        <StatusIndicator color="emerald" pulse={false} />
                        <span className="font-medium text-zinc-100">{selectedProfile?.name}</span>
                      </div>
                      <span className="font-mono text-[10.5px] text-zinc-500">
                        {providerLabel} · 0.5s
                      </span>
                    </div>

                    <div className="p-4 space-y-3">
                      <div className="p-3 rounded-xl bg-emerald-500/[0.1] border border-emerald-400/25 border-l-[3px] border-l-emerald-400">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300 mb-1">
                          Opening Hook
                        </div>
                        <div
                          style={{ fontSize: `${settings.appearance.fontSize + 1}px` }}
                          className="font-semibold text-white leading-snug"
                        >
                          I prioritize measurable user experience first, then engineer the simplest architecture that scales cleanly.
                        </div>
                      </div>

                      <ul className="space-y-2.5">
                        {[
                          {
                            anchor: 'Diagnose First',
                            body: 'Profile real bottlenecks (LCP, hydration, layout shift) before refactoring.',
                          },
                          {
                            anchor: 'Pragmatic Trade-offs',
                            body: 'Ship incremental wins with clear metrics so product and engineering stay aligned.',
                          },
                          {
                            anchor: 'Team Clarity',
                            body: 'Write short async RFCs so distributed teammates can review decisions fast.',
                          },
                        ].map((b, i) => (
                          <li
                            key={i}
                            style={{
                              fontSize: `${settings.appearance.fontSize}px`,
                              color: settings.appearance.highContrast ? '#fafafa' : '#d4d4d8',
                            }}
                            className="flex items-start gap-2.5 leading-relaxed"
                          >
                            <span className="size-1.5 rounded-full bg-sky-400 mt-2.5 shrink-0" />
                            <span>
                              <strong className="text-sky-300 font-semibold mr-1.5">{b.anchor}:</strong>
                              {b.body}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </EfferdCardContent>
              </EfferdCard>
            </div>
          </div>
        )}

        {/* TAB 4: OPENBOT ADD-ON & HANDOFF */}
        {tab === 'openbot' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 space-y-5">
              <EfferdCard>
                <EfferdCardMeta>
                  <EfferdCardTitle icon={<Bot className="size-3.5 text-violet-400" />}>
                    OpenBot Add-on &amp; OAuth Bridge Setup
                  </EfferdCardTitle>
                  <span className="text-[11px] font-mono text-emerald-400">Gemini + Copilot OAuth</span>
                </EfferdCardMeta>
                <EfferdCardContent className="divide-y divide-white/[0.06]">
                  <div className="p-5 space-y-3">
                    <div className="text-sm font-semibold text-white">
                      1. Buat / Hubungkan Agent di OpenBot (Pointer-Based Blueprint)
                    </div>
                    <p className="text-xs leading-relaxed text-zinc-400">
                      Blueprint resmi sudah disimpan di direktori Shared OpenBot Anda. Buat agent baru bernama{' '}
                      <strong className="text-zinc-200">Interview Island Coach</strong>, nyalakan{' '}
                      <strong className="text-zinc-200">Local scripts</strong> di pengaturannya, lalu tempel instruksi pointer ini di Description:
                    </p>
                    <CopyCodeBox value="Baca dan ikuti seluruh instruksi di D:\OpenBotData\UserOpenBot\Shared\agents\interview-island-coach.md" />
                  </div>

                  <div className="p-5 space-y-3">
                    <div className="text-sm font-semibold text-white">
                      2. Jalankan OpenBot Local Bridge
                    </div>
                    <p className="text-xs leading-relaxed text-zinc-400">
                      Bridge lokal ini meneruskan permintaan teleprompter ke <code className="font-mono text-zinc-200">openbot-cli.mjs</code> menggunakan akun OAuth Gemini atau GitHub Copilot yang sudah login di OpenBot.
                    </p>
                    <CopyCodeBox label="$" value="cd d:\web\interview-helper && pnpm bridge" />
                  </div>

                  <div className="p-5 space-y-3">
                    <div className="text-sm font-semibold text-white">
                      3. Plugin Manifest &amp; Continuation Path
                    </div>
                    <p className="text-xs leading-relaxed text-zinc-400">
                      Agent OpenBot lain (atau sesi coding berikutnya) dapat langsung membaca manifest ini untuk memelihara, menambah fitur, atau mem-build ulang ekstensi.
                    </p>
                    <CopyCodeBox value="d:\web\interview-helper\openbot-addon\plugin-manifest.json" />
                  </div>
                </EfferdCardContent>
              </EfferdCard>
            </div>

            <div className="lg:col-span-4 space-y-5">
              <EfferdCard>
                <EfferdCardMeta>
                  <EfferdCardTitle>Quota-Efficient Routing</EfferdCardTitle>
                </EfferdCardMeta>
                <EfferdCardContent className="p-4 space-y-3 text-xs text-zinc-400">
                  <div className="p-3 rounded-lg border border-white/[0.08] bg-zinc-950/70 space-y-1">
                    <div className="font-semibold text-zinc-100">Live Teleprompter</div>
                    <div className="font-mono text-[11px] text-emerald-300">
                      gemini-4-hydrogen · Effort: Low
                    </div>
                    <p className="text-[11px] text-zinc-400">
                      Cepat dan hemat kuota untuk poin jawaban real-time.
                    </p>
                  </div>

                  <div className="p-3 rounded-lg border border-white/[0.08] bg-zinc-950/70 space-y-1">
                    <div className="font-semibold text-zinc-100">Coding &amp; UI Maintenance</div>
                    <div className="font-mono text-[11px] text-violet-300">
                      GitHub Copilot · gpt-6.1-terra
                    </div>
                    <p className="text-[11px] text-zinc-400">
                      Memisahkan beban coding ekstensi agar kuota Gemini tetap aman untuk interview.
                    </p>
                  </div>
                </EfferdCardContent>
              </EfferdCard>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
