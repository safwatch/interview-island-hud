import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  FoldHorizontal,
  GripHorizontal,
  Headphones,
  Mic,
  MicOff,
  Minus,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  RotateCcw,
  ScanText,
  Send,
  Settings,
  ShieldCheck,
  ShieldOff,
  Square,
  X,
} from 'lucide-react';
import { streamLLMResponse } from '../background/llm';
import { StatusIndicator } from '../components/efferd/ui';
import { buildSystemPrompt, buildUserPrompt, parseTeleprompterAnswer } from '../shared/prompts';
import {
  DEFAULT_SETTINGS,
  getActiveProfile,
  loadSettings,
  STORAGE_KEY,
  updateSettings,
} from '../shared/storage';
import type {
  AskPayload,
  ExtensionSettings,
  StreamMessageFromBg,
  StreamMessageToBg,
} from '../shared/types';
import { useSpeech } from '../content/useSpeech';

interface DocumentPiPAPI {
  requestWindow: (opts?: { width?: number; height?: number }) => Promise<Window>;
  window: Window | null;
}

interface DesktopHUDAPI {
  isDesktop: boolean;
  moveBy: (dx: number, dy: number) => void;
  nudgeY: (dy: number) => void;
  centerTop: (y?: number) => void;
  setContentProtection: (enabled: boolean) => Promise<boolean>;
  setIgnoreMouse: (ignore: boolean) => void;
  hide: () => void;
  close: () => void;
  openControlCenter: () => void;
}

function getDocumentPiP(): DocumentPiPAPI | null {
  const w = window as unknown as { documentPictureInPicture?: DocumentPiPAPI };
  return w.documentPictureInPicture ?? null;
}

function getDesktopHUD(): DesktopHUDAPI | null {
  const w = window as unknown as { desktopHUD?: DesktopHUDAPI };
  return w.desktopHUD?.isDesktop ? w.desktopHUD : null;
}

export const HudApp: React.FC = () => {
  const desktopHUD = useMemo(() => getDesktopHUD(), []);
  const isDesktop = Boolean(desktopHUD);

  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [question, setQuestion] = useState('');
  const [questionSource, setQuestionSource] = useState('');
  const [manualInput, setManualInput] = useState('');

  const [rawAnswer, setRawAnswer] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [modelUsed, setModelUsed] = useState('');
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [autoScroll, setAutoScroll] = useState(false);
  const [stealthProtected, setStealthProtected] = useState(true);
  const [bridgeStatus, setBridgeStatus] = useState<'checking' | 'connected' | 'bridge-only' | 'offline'>('checking');
  const [bridgeAgentName, setBridgeAgentName] = useState('');

  const [pipContainer, setPipContainer] = useState<HTMLElement | null>(null);
  const pipWindowRef = useRef<Window | null>(null);

  const bodyRef = useRef<HTMLDivElement | null>(null);
  const portRef = useRef<chrome.runtime.Port | null>(null);
  const activeReqIdRef = useRef<string | null>(null);
  const directAbortRef = useRef<AbortController | null>(null);
  const lastClipboardRef = useRef<string>('');
  const lastSyncedRef = useRef<string>('');

  // Custom pointer drag state for Desktop window (supports negative y off-screen!)
  const dragRef = useRef<{ lastX: number; lastY: number } | null>(null);

  const speech = useSpeech(settings.speechLang, {
    preferRecorder: isDesktop,
    geminiApiKey: settings.llm.geminiApiKey,
  });
  const activeProfile = useMemo(() => getActiveProfile(settings), [settings]);
  const parsed = useMemo(() => parseTeleprompterAnswer(rawAnswer), [rawAnswer]);
  const pipSupported = !isDesktop && typeof window !== 'undefined' && getDocumentPiP() !== null;

  useEffect(() => {
    loadSettings().then((local) => {
      setSettings(local);
      if (isDesktop) {
        fetch('http://127.0.0.1:4177/v1/settings', { signal: AbortSignal.timeout(1500) })
          .then((r) => r.json())
          .then((d) => {
            if (d?.ok && d?.settings) {
              setSettings(d.settings);
            }
          })
          .catch(() => {});
      }
    });

    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
        if (area === 'local' && changes[STORAGE_KEY]?.newValue) {
          loadSettings().then(setSettings);
        }
      };
      chrome.storage.onChanged.addListener(listener);
      return () => chrome.storage.onChanged.removeListener(listener);
    }

    // Sync settings when edited in Desktop Control Center window
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        loadSettings().then(setSettings);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const checkBridgeConnection = useCallback(async () => {
    if (settings.llm.provider !== 'openbot-bridge') {
      setBridgeStatus('connected');
      setBridgeAgentName(settings.llm.provider === 'gemini' ? 'Gemini API' : 'OpenAI-Compat');
      return;
    }
    try {
      const base = (settings.llm.openbotBridgeUrl || 'http://127.0.0.1:4177/v1').replace(/\/+$/, '');
      const healthUrl = base.endsWith('/v1') ? `${base}/health` : `${base}/v1/health`;
      const res = await fetch(healthUrl, { signal: AbortSignal.timeout(4000) });
      const data = await res.json();
      if (data?.openbotConnected) {
        setBridgeStatus('connected');
        const first = Array.isArray(data.agents) && data.agents[0];
        setBridgeAgentName(first?.name || first?.id || 'OpenBot');
      } else {
        setBridgeStatus('bridge-only');
        setBridgeAgentName('OpenBot Off');
      }
    } catch {
      setBridgeStatus('offline');
      setBridgeAgentName('Bridge Off');
    }
  }, [settings.llm.provider, settings.llm.openbotBridgeUrl]);

  useEffect(() => {
    checkBridgeConnection();
    const timer = window.setInterval(checkBridgeConnection, 20000);
    return () => window.clearInterval(timer);
  }, [checkBridgeConnection]);

  const ensurePort = useCallback((): chrome.runtime.Port | null => {
    if (isDesktop || typeof chrome === 'undefined' || !chrome.runtime?.connect) return null;
    if (portRef.current) return portRef.current;

    const port = chrome.runtime.connect({ name: 'llm-stream' });
    port.onMessage.addListener((msg: StreamMessageFromBg) => {
      if (msg.requestId !== activeReqIdRef.current) return;
      if (msg.type === 'START') {
        setModelUsed(msg.model);
        setErrorMsg(null);
      } else if (msg.type === 'CHUNK') {
        setRawAnswer((prev) => prev + msg.delta);
      } else if (msg.type === 'DONE') {
        setStreaming(false);
        setLatencyMs(msg.latencyMs);
      } else if (msg.type === 'ERROR') {
        setStreaming(false);
        setErrorMsg(msg.error);
      }
    });
    port.onDisconnect.addListener(() => {
      portRef.current = null;
      setStreaming(false);
    });
    portRef.current = port;
    return port;
  }, [isDesktop]);

  const stopStream = useCallback(() => {
    if (directAbortRef.current) {
      directAbortRef.current.abort();
      directAbortRef.current = null;
    }
    if (portRef.current && activeReqIdRef.current) {
      try {
        portRef.current.postMessage({
          type: 'ABORT',
          requestId: activeReqIdRef.current,
        } satisfies StreamMessageToBg);
      } catch {
        // ignore
      }
    }
    setStreaming(false);
  }, []);

  const askQuestion = useCallback(
    async (qText: string, sourceLabel: string, modifier?: AskPayload['modifier']) => {
      const cleaned = qText.trim();
      if (!cleaned) return;

      setQuestion(cleaned);
      setQuestionSource(sourceLabel);
      setErrorMsg(null);
      setLatencyMs(null);
      setAutoScroll(false);

      const previousAnswer = modifier ? rawAnswer : undefined;
      setRawAnswer('');
      setStreaming(true);
      if (bodyRef.current) bodyRef.current.scrollTop = 0;

      const reqId = `hud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      activeReqIdRef.current = reqId;

      const payload: AskPayload = {
        question: cleaned,
        modifier: modifier ?? null,
        previousAnswer,
        profileId: settings.activeProfileId,
      };

      // Mode 1: Dedicated Desktop App (direct SSE to OpenBot Bridge / Gemini / OpenAI)
      if (isDesktop) {
        directAbortRef.current?.abort();
        const controller = new AbortController();
        directAbortRef.current = controller;
        const start = performance.now();
        try {
          let latest = await loadSettings();
          try {
            const syncRes = await fetch('http://127.0.0.1:4177/v1/settings', {
              signal: AbortSignal.timeout(1000),
            });
            const syncData = await syncRes.json();
            if (syncData?.ok && syncData?.settings) {
              latest = syncData.settings;
              setSettings(latest);
            }
          } catch {
            // Use local settings if bridge is not running
          }
          const profile = getActiveProfile(latest, payload.profileId);
          const { model } = await streamLLMResponse(
            latest.llm,
            buildSystemPrompt(profile),
            buildUserPrompt(payload),
            {
              signal: controller.signal,
              onDelta: (delta) => {
                if (activeReqIdRef.current === reqId) {
                  setRawAnswer((prev) => prev + delta);
                }
              },
            },
          );
          if (activeReqIdRef.current === reqId) {
            setModelUsed(model);
            setLatencyMs(Math.round(performance.now() - start));
            setStreaming(false);
          }
        } catch (err) {
          if (controller.signal.aborted) return;
          if (activeReqIdRef.current === reqId) {
            setStreaming(false);
            setErrorMsg(err instanceof Error ? err.message : String(err));
          }
        }
        return;
      }

      // Mode 2: Chrome Extension MV3 background Port
      const port = ensurePort();
      if (!port) {
        setModelUsed('preview-demo');
        const demo = [
          `HOOK: Great question — I focus on measurable user impact first, then build the cleanest architecture to support it.`,
          `- **Root-Cause First:** Profile real bottlenecks in DevTools and logs before touching architecture.`,
          `- **Incremental Shipping:** Deliver high-leverage fixes early so product velocity never stalls.`,
          `- **Clear Communication:** Keep async RFCs and trade-off notes crisp for remote teammates.`,
          `CLOSE: That mix of speed and rigor is what I'd bring to ${activeProfile.company || 'your team'}.`,
        ].join('\n');
        let idx = 0;
        const timer = window.setInterval(() => {
          if (activeReqIdRef.current !== reqId) {
            window.clearInterval(timer);
            return;
          }
          const chunk = demo.slice(idx, idx + 16);
          idx += 16;
          if (chunk) setRawAnswer((p) => p + chunk);
          if (idx >= demo.length) {
            window.clearInterval(timer);
            setStreaming(false);
            setLatencyMs(380);
          }
        }, 24);
        return;
      }

      port.postMessage({
        type: 'ASK',
        requestId: reqId,
        payload,
      } satisfies StreamMessageToBg);
    },
    [ensurePort, isDesktop, rawAnswer, settings.activeProfileId, activeProfile.company],
  );

  // Read question from active Chrome tab (Desktop HUD checks synced Chrome question first, then clean clipboard)
  const readQuestionAction = useCallback(async () => {
    if (isDesktop) {
      // 1. Prioritize live question synced from Chrome (Practice Studio / Paired / active web tab)
      try {
        const base = (settings.llm.openbotBridgeUrl || 'http://127.0.0.1:4177/v1').replace(/\/+$/, '');
        const qUrl = base.endsWith('/v1') ? `${base}/latest-question` : `${base}/v1/latest-question`;
        const res = await fetch(qUrl, { signal: AbortSignal.timeout(2000) });
        const data = await res.json();
        if (
          typeof data?.text === 'string' &&
          data.text.trim().length >= 8 &&
          data.text.trim() !== lastSyncedRef.current
        ) {
          lastSyncedRef.current = data.text.trim();
          askQuestion(data.text.trim(), data.source || 'Chrome Sync');
          return;
        }
      } catch {
        // Bridge unreachable
      }

      // 2. Fallback to clipboard (only if user copied something new that isn't an OpenBot instruction path)
      try {
        const clip = (await navigator.clipboard.readText()).trim();
        const isInternalNote = /D:\\OpenBotData\\|interview-island-coach\.md/i.test(clip);
        if (clip.length >= 12 && !isInternalNote && clip !== lastClipboardRef.current) {
          lastClipboardRef.current = clip;
          askQuestion(clip.slice(0, 600), 'Clipboard');
          return;
        }
      } catch {
        // Ignore clipboard permission error
      }

      // 3. Re-read synced Chrome question if user clicks again on the same question
      try {
        const base = (settings.llm.openbotBridgeUrl || 'http://127.0.0.1:4177/v1').replace(/\/+$/, '');
        const qUrl = base.endsWith('/v1') ? `${base}/latest-question` : `${base}/v1/latest-question`;
        const res = await fetch(qUrl, { signal: AbortSignal.timeout(2000) });
        const data = await res.json();
        if (typeof data?.text === 'string' && data.text.trim().length >= 8) {
          askQuestion(data.text.trim(), data.source || 'Chrome Sync');
          return;
        }
      } catch {
        // Ignore
      }

      setErrorMsg(
        'Belum ada soal yang terbaca dari Chrome maupun clipboard. Muat ulang tab Practice Studio/Paired, atau Ctrl+C soalnya lalu klik Read/Paste (atau Ctrl+V di Quick ask).',
      );
      return;
    }

    if (typeof chrome === 'undefined' || !chrome.tabs?.query || !chrome.scripting?.executeScript) {
      askQuestion(
        'Tell me about a time you solved a tough frontend performance or architecture problem.',
        'Demo Question',
      );
      return;
    }

    try {
      const allActive = await chrome.tabs.query({ active: true });
      const candidate = allActive.find(
        (t) =>
          t.id &&
          t.url &&
          !t.url.includes('hud.html') &&
          !t.url.includes('options.html') &&
          (/^https?:\/\//i.test(t.url) || t.url.includes('playground.html')),
      );

      if (!candidate?.id || !candidate.url) {
        setErrorMsg(
          'Tidak menemukan tab interview/Practice Studio yang aktif. Klik dulu tab Practice Studio atau halaman interview di Chrome, lalu klik Read Tab lagi.',
        );
        return;
      }

      if (candidate.url.includes('playground.html')) {
        try {
          const resp = (await chrome.tabs.sendMessage(candidate.id, {
            type: 'GET_PLAYGROUND_QUESTION',
          })) as { text?: string } | undefined;
          if (resp?.text) {
            askQuestion(resp.text, 'Practice Studio');
            return;
          }
        } catch {
          // fall through
        }
      }

      const [res] = await chrome.scripting.executeScript({
        target: { tabId: candidate.id },
        func: () => {
          const sel = window.getSelection()?.toString().trim();
          if (sel && sel.length >= 8) return { text: sel, source: 'Tab Selection' };
          const selectors = [
            '[data-testid*="question" i]',
            '[class*="question" i]',
            'main h1',
            'main h2',
            'h1',
            'h2',
          ];
          for (const s of selectors) {
            const el = document.querySelector(s) as HTMLElement | null;
            const txt = (el?.innerText || '').replace(/\s+/g, ' ').trim();
            if (txt.length >= 16 && txt.length <= 500) {
              return { text: txt, source: 'Active Tab' };
            }
          }
          return null;
        },
      });

      const found = res?.result as { text: string; source: string } | null;
      if (!found?.text) {
        setErrorMsg(
          'Tidak menemukan teks pertanyaan di tab aktif. Seleksi/blok teks soalnya di tab tersebut, atau pakai Mic / Quick Ask.',
        );
        return;
      }
      askQuestion(found.text, found.source);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membaca tab aktif.');
    }
  }, [askQuestion, isDesktop, settings.llm.openbotBridgeUrl]);

  // Discreet keyboard controls (Alt+R = read/paste, Space = play/pause, Up/Down = silent glide, [ / ] = speed)
  useEffect(() => {
    const targetWin = pipWindowRef.current || window;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && (e.code === 'KeyR' || e.key.toLowerCase() === 'r')) {
        e.preventDefault();
        readQuestionAction();
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        setAutoScroll((v) => !v);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        bodyRef.current?.scrollBy({ top: 72, behavior: 'smooth' });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        bodyRef.current?.scrollBy({ top: -72, behavior: 'smooth' });
      } else if (e.key === '[') {
        const next = Math.max(12, settings.appearance.autoScrollSpeed - 4);
        setSettings((p) => ({ ...p, appearance: { ...p.appearance, autoScrollSpeed: next } }));
        updateSettings((c) => ({ ...c, appearance: { ...c.appearance, autoScrollSpeed: next } })).catch(() => {});
      } else if (e.key === ']') {
        const next = Math.min(70, settings.appearance.autoScrollSpeed + 4);
        setSettings((p) => ({ ...p, appearance: { ...p.appearance, autoScrollSpeed: next } }));
        updateSettings((c) => ({ ...c, appearance: { ...c.appearance, autoScrollSpeed: next } })).catch(() => {});
      }
    };
    targetWin.addEventListener('keydown', onKeyDown);
    return () => targetWin.removeEventListener('keydown', onKeyDown);
  }, [pipContainer, settings.appearance.autoScrollSpeed, readQuestionAction]);

  // Smooth RAF auto-scroll using float accumulator (prevents Chromium sub-pixel 0.4px rounding stall)
  useEffect(() => {
    if (!autoScroll) return;
    const el = bodyRef.current;
    if (!el) return;
    let virtualTop = el.scrollTop;
    let rafId = 0;
    let lastTs = performance.now();

    const step = (ts: number) => {
      const dt = Math.min((ts - lastTs) / 1000, 0.1);
      lastTs = ts;
      const node = bodyRef.current;
      if (node) {
        const maxScroll = node.scrollHeight - node.clientHeight;
        if (maxScroll > 0) {
          // Sync if user manually scrolled with wheel/keys
          if (Math.abs(node.scrollTop - virtualTop) > 3) {
            virtualTop = node.scrollTop;
          }
          if (virtualTop < maxScroll - 0.5) {
            virtualTop = Math.min(maxScroll, virtualTop + settings.appearance.autoScrollSpeed * dt);
            node.scrollTop = virtualTop;
          } else {
            setAutoScroll(false);
            return;
          }
        }
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [autoScroll, settings.appearance.autoScrollSpeed]);

  // Custom IPC drag handlers for Desktop mode (lets you drag above y=0 off-screen!)
  const onDesktopDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!desktopHUD) return;
    if ((e.target as HTMLElement).closest('button, select, input')) return;
    dragRef.current = { lastX: e.screenX, lastY: e.screenY };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onDesktopDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!desktopHUD || !dragRef.current) return;
    const dx = e.screenX - dragRef.current.lastX;
    const dy = e.screenY - dragRef.current.lastY;
    if (dx !== 0 || dy !== 0) {
      desktopHUD.moveBy(dx, dy);
      dragRef.current = { lastX: e.screenX, lastY: e.screenY };
    }
  };

  const onDesktopDragEnd = () => {
    dragRef.current = null;
  };

  const toggleStealthProtection = async () => {
    if (!desktopHUD) return;
    const next = await desktopHUD.setContentProtection(!stealthProtected);
    setStealthProtected(next);
  };

  // Pin Always-On-Top via Chrome Document Picture-in-Picture API
  const toggleAlwaysOnTopPiP = async () => {
    const pip = getDocumentPiP();
    if (!pip) return;

    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      pipWindowRef.current.close();
      pipWindowRef.current = null;
      setPipContainer(null);
      return;
    }

    try {
      const pipWin = await pip.requestWindow({
        width: Math.min(Math.max(settings.appearance.islandWidth, 520), 720),
        height: 440,
      });

      for (const sheet of Array.from(document.styleSheets)) {
        try {
          if (sheet.href) {
            const link = pipWin.document.createElement('link');
            link.rel = 'stylesheet';
            link.href = sheet.href;
            pipWin.document.head.appendChild(link);
          } else if (sheet.cssRules) {
            const style = pipWin.document.createElement('style');
            style.textContent = Array.from(sheet.cssRules)
              .map((r) => r.cssText)
              .join('\n');
            pipWin.document.head.appendChild(style);
          }
        } catch {
          // ignore
        }
      }

      pipWin.document.documentElement.className = 'dark';
      pipWin.document.body.className = 'bg-[#09090b] text-zinc-100 m-0 overflow-hidden';

      const mount = pipWin.document.createElement('div');
      mount.className = 'h-screen w-screen';
      pipWin.document.body.appendChild(mount);

      pipWin.addEventListener('pagehide', () => {
        pipWindowRef.current = null;
        setPipContainer(null);
      });

      pipWindowRef.current = pipWin;
      setPipContainer(mount);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Gagal membuka Always-On-Top PiP: ${err.message}`
          : 'Gagal membuka Always-On-Top PiP.',
      );
    }
  };

  const adjustFontSize = (delta: number) => {
    const next = Math.max(13, Math.min(24, settings.appearance.fontSize + delta));
    setSettings((prev) => ({ ...prev, appearance: { ...prev.appearance, fontSize: next } }));
    updateSettings((cur) => ({ ...cur, appearance: { ...cur.appearance, fontSize: next } })).catch(() => {});
  };

  const toggleNarrowMode = () => {
    const next = !settings.appearance.narrowMode;
    setSettings((prev) => ({ ...prev, appearance: { ...prev.appearance, narrowMode: next } }));
    updateSettings((cur) => ({ ...cur, appearance: { ...cur.appearance, narrowMode: next } })).catch(() => {});
  };

  const handleProfileChange = (id: string) => {
    setSettings((prev) => ({ ...prev, activeProfileId: id }));
    updateSettings((cur) => ({ ...cur, activeProfileId: id })).catch(() => {});
  };

  const toggleSpeechLang = () => {
    const next = settings.speechLang === 'en-US' ? 'id-ID' : 'en-US';
    setSettings((prev) => ({ ...prev, speechLang: next }));
    updateSettings((cur) => ({ ...cur, speechLang: next })).catch(() => {});
    if (speech.listening) {
      speech.stop();
      window.setTimeout(() => speech.start(), 120);
    }
  };

  const handleSendSpeech = async () => {
    if (speech.recordingAudio) {
      const transcribed = await speech.finishAndTranscribe();
      if (transcribed) {
        speech.clear();
        askQuestion(transcribed, 'Live Mic');
      }
      return;
    }
    const combined = `${speech.transcript} ${speech.interim}`.trim();
    if (!combined) return;
    speech.clear();
    askQuestion(combined, 'Live Mic');
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    const txt = manualInput.trim();
    setManualInput('');
    askQuestion(txt, 'Quick Ask');
  };

  const openOptionsPage = () => {
    if (desktopHUD) {
      desktopHUD.openControlCenter();
    } else if (typeof chrome !== 'undefined' && chrome.runtime?.openOptionsPage) {
      chrome.runtime.openOptionsPage();
    } else {
      window.open('./options.html', '_blank');
    }
  };

  const isPinned = Boolean(pipContainer);

  const hudSurface = (
    <div
      className={`h-screen w-screen flex flex-col bg-[#09090b]/95 efferd-sheen text-zinc-100 select-none ${
        isDesktop ? 'rounded-2xl border border-white/[0.12] overflow-hidden' : ''
      }`}
    >
      {/* Top Bar (Draggable anywhere in Desktop mode — even above y=0!) */}
      <div
        onPointerDown={onDesktopDragStart}
        onPointerMove={onDesktopDragMove}
        onPointerUp={onDesktopDragEnd}
        className={`h-11 px-3 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0 bg-zinc-950/80 ${
          isDesktop ? 'cursor-grab active:cursor-grabbing' : ''
        }`}
        title={isDesktop ? 'Drag bebas (bisa didorong keluar tepi atas layar)' : undefined}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          {isDesktop && <GripHorizontal className="size-3.5 text-zinc-500 shrink-0" />}
          <button
            type="button"
            onClick={checkBridgeConnection}
            className="inline-flex items-center gap-1.5 rounded-full px-1.5 py-0.5 hover:bg-white/[0.06] cursor-pointer transition shrink-0"
            title={
              errorMsg
                ? `Error: ${errorMsg} (Klik untuk cek ulang koneksi)`
                : bridgeStatus === 'connected'
                  ? `Terhubung: ${bridgeAgentName || 'Ready'} (Klik untuk refresh)`
                  : bridgeStatus === 'bridge-only'
                    ? 'Bridge aktif, tapi OpenBot belum aktif / Local scripts off (Klik untuk refresh)'
                    : bridgeStatus === 'offline'
                      ? 'Bridge offline (Klik untuk cek ulang)'
                      : 'Memeriksa koneksi...'
            }
          >
            <StatusIndicator
              color={
                errorMsg || bridgeStatus === 'bridge-only'
                  ? 'amber'
                  : bridgeStatus === 'offline'
                    ? 'rose'
                    : speech.listening
                      ? 'rose'
                      : streaming
                        ? 'violet'
                        : bridgeStatus === 'connected'
                          ? 'emerald'
                          : 'zinc'
              }
              pulse={speech.listening || streaming || bridgeStatus === 'checking'}
            />
            {bridgeStatus !== 'connected' && !errorMsg && (
              <span className="text-[10px] font-mono text-amber-300">
                {bridgeStatus === 'checking'
                  ? '...'
                  : bridgeStatus === 'bridge-only'
                    ? 'OpenBot Off'
                    : 'Offline'}
              </span>
            )}
          </button>
          <select
            value={activeProfile.id}
            onChange={(e) => handleProfileChange(e.target.value)}
            className="h-7 min-w-0 max-w-[130px] truncate rounded-full border border-white/10 bg-zinc-900 px-2.5 text-[11px] font-medium text-zinc-100 outline-none cursor-pointer"
          >
            {settings.profiles.map((p) => (
              <option key={p.id} value={p.id} className="bg-zinc-950 text-zinc-100">
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={readQuestionAction}
            className="h-7 px-2.5 rounded-full border border-emerald-400/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition"
            title={isDesktop ? 'Ask from Clipboard (Ctrl+C)' : 'Read question from active Chrome tab'}
          >
            <ScanText className="size-3" />
            {isDesktop ? 'Read/Paste' : 'Read Tab'}
          </button>

          {speech.supported && (
            <>
              {isDesktop && (
                <button
                  type="button"
                  onClick={() =>
                    speech.listening && speech.recordingSource === 'system'
                      ? speech.stop()
                      : speech.start('system')
                  }
                  className={`h-7 px-2 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition ${
                    speech.listening && speech.recordingSource === 'system'
                      ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                      : 'border-sky-400/35 bg-sky-500/12 hover:bg-sky-500/22 text-sky-200'
                  }`}
                  title="Dengar suara pewawancara dari Zoom/System Audio (aman walau pakai headset!)"
                >
                  <Headphones className="size-3" />
                  {speech.listening && speech.recordingSource === 'system' ? 'Stop' : 'Zoom'}
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  speech.listening && speech.recordingSource !== 'system'
                    ? speech.stop()
                    : speech.start('mic')
                }
                className={`h-7 px-2 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition ${
                  speech.listening && speech.recordingSource !== 'system'
                    ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                    : 'border-white/10 bg-zinc-900 hover:bg-zinc-800 text-zinc-200'
                }`}
                title="Listen via microphone"
              >
                {speech.listening && speech.recordingSource !== 'system' ? (
                  <MicOff className="size-3" />
                ) : (
                  <Mic className="size-3" />
                )}
                {speech.listening && speech.recordingSource !== 'system' ? 'Stop' : 'Mic'}
              </button>
            </>
          )}

          {isDesktop && (
            <>
              <button
                type="button"
                onClick={toggleStealthProtection}
                className={`h-7 px-2 rounded-full border text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition ${
                  stealthProtected
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                    : 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                }`}
                title={
                  stealthProtected
                    ? 'Screen-share Stealth ON (invisible in Zoom share screen)'
                    : 'Screen-share Stealth OFF (visible in screenshots)'
                }
              >
                {stealthProtected ? <ShieldCheck className="size-3" /> : <ShieldOff className="size-3" />}
                Stealth
              </button>
              <button
                type="button"
                onClick={() => desktopHUD?.nudgeY(-28)}
                className="size-7 rounded-full border border-white/10 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 inline-flex items-center justify-center cursor-pointer"
                title="Dorong naik / keluar atas layar (Alt+Up)"
              >
                <ArrowUp className="size-3" />
              </button>
              <button
                type="button"
                onClick={() => desktopHUD?.nudgeY(28)}
                className="size-7 rounded-full border border-white/10 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 inline-flex items-center justify-center cursor-pointer"
                title="Tarik turun (Alt+Down)"
              >
                <ArrowDown className="size-3" />
              </button>
            </>
          )}

          {pipSupported && (
            <button
              type="button"
              onClick={toggleAlwaysOnTopPiP}
              className={`h-7 px-2.5 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition ${
                isPinned
                  ? 'border-violet-400/55 bg-violet-500/25 text-violet-100'
                  : 'border-violet-400/40 bg-violet-500/15 hover:bg-violet-500/25 text-violet-200'
              }`}
              title="Float always-on-top above Zoom Desktop and all other apps"
            >
              <PictureInPicture2 className="size-3" />
              {isPinned ? 'Unpin' : 'Pin Top'}
            </button>
          )}

          <button
            type="button"
            onClick={toggleNarrowMode}
            className={`size-7 rounded-full border inline-flex items-center justify-center cursor-pointer transition ${
              settings.appearance.narrowMode
                ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                : 'border-white/10 bg-zinc-900 hover:bg-zinc-800 text-zinc-300'
            }`}
            title={
              settings.appearance.narrowMode
                ? 'Narrow Eye-Lock ON (kolom sempit 360px agar mata tidak gerak kiri-kanan)'
                : 'Narrow Eye-Lock OFF (lebar penuh)'
            }
          >
            <FoldHorizontal className="size-3" />
          </button>

          <button
            type="button"
            onClick={() => setAutoScroll((v) => !v)}
            className={`size-7 rounded-full border inline-flex items-center justify-center cursor-pointer transition ${
              autoScroll
                ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                : 'border-white/10 bg-zinc-900 hover:bg-zinc-800 text-zinc-300'
            }`}
            title="Auto-scroll (Space)"
          >
            {autoScroll ? <Pause className="size-3" /> : <Play className="size-3" />}
          </button>

          <button
            type="button"
            onClick={() => adjustFontSize(-1)}
            className="size-7 rounded-full border border-white/10 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 inline-flex items-center justify-center cursor-pointer"
            title="Smaller font"
          >
            <Minus className="size-3" />
          </button>
          <button
            type="button"
            onClick={() => adjustFontSize(1)}
            className="size-7 rounded-full border border-white/10 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 inline-flex items-center justify-center cursor-pointer"
            title="Larger font"
          >
            <Plus className="size-3" />
          </button>
          <button
            type="button"
            onClick={openOptionsPage}
            className="size-7 rounded-full border border-white/10 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 inline-flex items-center justify-center cursor-pointer"
            title="Control Center"
          >
            <Settings className="size-3" />
          </button>

          {isDesktop && (
            <button
              type="button"
              onClick={() => desktopHUD?.close()}
              className="size-7 rounded-full border border-white/10 bg-zinc-900 hover:bg-rose-500/30 hover:border-rose-400/50 text-zinc-300 hover:text-rose-200 inline-flex items-center justify-center cursor-pointer"
              title="Close Desktop HUD"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
      </div>

      {/* Live Speech Bar */}
      {(speech.listening || speech.transcribing || speech.transcript || speech.error) && (
        <div className="px-3.5 py-2 border-b border-rose-500/25 bg-rose-500/10 flex items-center gap-2 shrink-0">
          <div className="flex-1 text-xs text-rose-100 max-h-12 overflow-y-auto stealth-scroll select-text">
            {speech.error ? (
              <span>{speech.error}</span>
            ) : speech.transcribing ? (
              <span>Transcribing audio...</span>
            ) : speech.recordingAudio ? (
              <span>
                {speech.recordingSource === 'system'
                  ? 'Listening to Zoom / System Audio... klik Ask saat pewawancara selesai bertanya'
                  : 'Recording mic... klik Ask saat selesai bertanya'}
              </span>
            ) : (
              <>
                <span>{speech.transcript || (speech.interim ? '' : 'Listening...')}</span>
                {speech.interim && <span className="italic text-rose-300"> {speech.interim}</span>}
              </>
            )}
          </div>
          <button
            type="button"
            onClick={toggleSpeechLang}
            className="h-6 px-2 rounded-md border border-white/12 bg-zinc-900 text-[10.5px] font-mono text-zinc-200 cursor-pointer"
          >
            {settings.speechLang === 'en-US' ? 'EN' : 'ID'}
          </button>
          <button
            type="button"
            onClick={handleSendSpeech}
            disabled={speech.transcribing || (!speech.recordingAudio && !speech.transcript && !speech.interim)}
            className="h-6 px-2.5 rounded-md bg-emerald-500 text-zinc-950 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
          >
            <Send className="size-3" /> Ask
          </button>
        </div>
      )}

      {/* Question Header */}
      {settings.appearance.showQuestionHeader && question && (
        <div className="px-4 py-2 border-b border-white/[0.06] bg-white/[0.02] flex items-start gap-2 shrink-0">
          <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 shrink-0 mt-0.5">
            {questionSource || 'Q'}
          </span>
          <div className="text-xs text-zinc-300 line-clamp-2 leading-snug select-text">{question}</div>
        </div>
      )}

      {/* Teleprompter Reading Viewport (stealth scrollbar — Narrow Eye-Lock centers text to ~360px) */}
      <div
        ref={bodyRef}
        className="flex-1 overflow-y-auto stealth-scroll px-5 py-4 select-text"
      >
        <div
          className={`space-y-3 mx-auto transition-all duration-200 ${
            settings.appearance.narrowMode ? 'max-w-[360px]' : 'max-w-full'
          }`}
        >
        {errorMsg && (
          <div className="p-3 rounded-xl border border-amber-500/35 bg-amber-500/10 text-xs text-amber-200 leading-relaxed">
            {errorMsg}
          </div>
        )}

        {!errorMsg && !rawAnswer && !streaming && (
          <div className="space-y-2.5 text-xs text-zinc-400 leading-relaxed">
            <div className="text-sm font-semibold text-white">
              {isDesktop
                ? `Stealth Desktop HUD Ready (${activeProfile.name})`
                : `Floating Teleprompter Ready (${activeProfile.name})`}
            </div>
            {isDesktop ? (
              <p>
                <strong className="text-emerald-300">Anti-Share-Screen aktif (Stealth ON)</strong>. Anda bisa{' '}
                <strong className="text-zinc-200">drag bebas bar atas</strong> atau tekan{' '}
                <strong className="text-zinc-200">Alt+↑ / Alt+↓</strong> untuk mendorong jendela ini sebagian keluar tepi atas layar, dan{' '}
                <strong className="text-zinc-200">Alt+I</strong> untuk sembunyi/tampil instan.
              </p>
            ) : (
              <p>
                Klik <strong className="text-violet-300">Pin Top</strong> di kanan atas agar jendela ini{' '}
                <strong className="text-zinc-200">melayang Always-On-Top di atas Zoom Desktop</strong> atau aplikasi apa pun tepat di bawah webcam Anda.
              </p>
            )}
            <p>
              Gunakan <strong className="text-emerald-300">{isDesktop ? 'Paste Ask' : 'Read Tab'}</strong>,{' '}
              <strong className="text-zinc-200">Mic</strong>, atau ketik kata kunci di bawah. Tekan{' '}
              <strong className="text-zinc-200">Space</strong> untuk *auto-scroll* diam-diam.
            </p>
          </div>
        )}

        {!errorMsg && (rawAnswer || streaming) && (
          <>
            {parsed.hook && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-400/25 border-l-[3px] border-l-emerald-400">
                <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 mb-1">
                  Opening Hook
                </div>
                <div
                  style={{ fontSize: `${settings.appearance.fontSize + 1}px` }}
                  className="font-semibold text-white leading-snug"
                >
                  {parsed.hook}
                </div>
              </div>
            )}

            {parsed.bullets.length > 0 && (
              <ul className="space-y-2.5">
                {parsed.bullets.map((b, i) => (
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
                      {b.anchor && <strong className="text-sky-300 font-semibold mr-1.5">{b.anchor}:</strong>}
                      {b.body}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {parsed.close && (
              <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/[0.08]">
                <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-0.5">
                  Close
                </div>
                <div
                  style={{ fontSize: `${settings.appearance.fontSize - 1}px` }}
                  className="text-zinc-200 leading-snug"
                >
                  {parsed.close}
                </div>
              </div>
            )}

            {!parsed.hook && parsed.bullets.length === 0 && (
              <div
                style={{ fontSize: `${settings.appearance.fontSize}px` }}
                className="text-zinc-100 whitespace-pre-wrap leading-relaxed"
              >
                {parsed.rawFallback || (streaming ? 'Thinking...' : '')}
              </div>
            )}
          </>
        )}
        </div>
      </div>

      {/* Footer: Quick Modifiers + Quick Ask */}
      <div className="px-3.5 py-2.5 border-t border-white/[0.08] bg-zinc-950/75 space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            {streaming ? (
              <button
                type="button"
                onClick={stopStream}
                className="h-6 px-2.5 rounded-full border border-rose-400/45 bg-rose-500/20 text-rose-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Square className="size-2.5" /> Stop
              </button>
            ) : (
              <>
                {(
                  [
                    { id: 'cues', label: 'Cues (3-5w)' },
                    { id: 'shorter', label: 'Shorter' },
                    { id: 'star', label: 'STAR' },
                    { id: 'technical', label: 'Technical' },
                    { id: 'example', label: 'Example' },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    disabled={!question}
                    onClick={() => askQuestion(question, `Refined: ${chip.label}`, chip.id)}
                    className="h-6 px-2.5 rounded-full border border-white/10 bg-white/[0.04] hover:bg-violet-500/20 hover:border-violet-400/40 text-[11px] text-zinc-300 hover:text-white cursor-pointer disabled:opacity-40 transition"
                  >
                    {chip.label}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={!question}
                  onClick={() => askQuestion(question, questionSource || 'Retry')}
                  className="h-6 px-2 rounded-full border border-white/10 bg-white/[0.04] hover:bg-white/[0.1] text-[11px] text-zinc-300 inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                >
                  <RotateCcw className="size-2.5" /> Retry
                </button>
              </>
            )}
          </div>
          <div className="font-mono text-[10.5px] text-zinc-500">
            {modelUsed}
            {latencyMs !== null ? ` · ${(latencyMs / 1000).toFixed(1)}s` : ''}
          </div>
        </div>

        <form onSubmit={handleManualSubmit} className="flex items-center gap-1.5">
          <input
            type="text"
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            placeholder="Quick ask (e.g. 'why NinjaOne' or 'conflict with PM')..."
            className="clerk-input h-8 flex-1 rounded-lg px-3 text-xs text-zinc-100"
          />
          <button
            type="submit"
            disabled={!manualInput.trim()}
            className="h-8 px-3 rounded-lg bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold inline-flex items-center justify-center cursor-pointer disabled:opacity-40"
          >
            <Send className="size-3.5" />
          </button>
        </form>
      </div>
    </div>
  );

  if (pipContainer) {
    return (
      <>
        {createPortal(hudSurface, pipContainer)}
        <div className="h-screen w-screen flex flex-col items-center justify-center gap-3 p-6 bg-[#09090b] text-center">
          <div className="text-sm font-semibold text-white">
            Teleprompter sedang melayang Always-On-Top
          </div>
          <p className="text-xs text-zinc-400 max-w-xs leading-relaxed">
            Biarkan jendela kecil ini terbuka di latar belakang agar jendela Always-On-Top tetap aktif di atas Zoom Desktop.
          </p>
          <button
            type="button"
            onClick={toggleAlwaysOnTopPiP}
            className="h-8 px-3.5 rounded-lg border border-white/12 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-200 cursor-pointer"
          >
            Kembalikan ke Jendela Ini
          </button>
        </div>
      </>
    );
  }

  return hudSurface;
};
