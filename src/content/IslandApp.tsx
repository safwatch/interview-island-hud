import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  EyeOff,
  Mic,
  MicOff,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ScanText,
  Send,
  Settings,
  Sparkles,
  Square,
} from 'lucide-react';
import { parseTeleprompterAnswer } from '../shared/prompts';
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
  RuntimeCommandMessage,
  StreamMessageFromBg,
  StreamMessageToBg,
} from '../shared/types';
import { extractQuestionFromPage } from './extractor';
import { useSpeech } from './useSpeech';

interface SelectionPillState {
  text: string;
  x: number;
  y: number;
}

export const IslandApp: React.FC<{ forceVisible?: boolean }> = ({ forceVisible = false }) => {
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [visible, setVisible] = useState(forceVisible);
  const [expanded, setExpanded] = useState(false);

  const [question, setQuestion] = useState('');
  const [questionSource, setQuestionSource] = useState<string>('');
  const [manualInput, setManualInput] = useState('');

  const [rawAnswer, setRawAnswer] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [modelUsed, setModelUsed] = useState('');
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [autoScroll, setAutoScroll] = useState(false);
  const [selectionPill, setSelectionPill] = useState<SelectionPillState | null>(null);

  // Dragging state for horizontal/vertical webcam alignment
  const [dragging, setDragging] = useState(false);
  const dragOriginRef = useRef<{ startX: number; startY: number; initOffsetX: number; initOffsetY: number } | null>(
    null,
  );

  const bodyRef = useRef<HTMLDivElement | null>(null);
  const hoverPauseRef = useRef(false);
  const portRef = useRef<chrome.runtime.Port | null>(null);
  const activeReqIdRef = useRef<string | null>(null);

  const hostname = typeof window !== 'undefined' ? window.location.hostname || 'local' : 'local';
  const speech = useSpeech(settings.speechLang);
  const activeProfile = useMemo(() => getActiveProfile(settings), [settings]);
  const parsed = useMemo(() => parseTeleprompterAnswer(rawAnswer), [rawAnswer]);

  // Load initial settings + listen for storage changes across tabs/options
  useEffect(() => {
    let mounted = true;
    loadSettings().then((loaded) => {
      if (!mounted) return;
      setSettings(loaded);
      if (forceVisible) {
        setVisible(true);
      } else {
        const siteFlag = loaded.siteStates[hostname];
        const isPlayground =
          window.location.pathname.endsWith('/playground.html') ||
          document.documentElement.dataset.interviewIslandPlayground === 'true';
        setVisible(isPlayground ? true : (siteFlag ?? loaded.defaultEnabledOnNewSites));
      }
    });

    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
        if (area === 'local' && changes[STORAGE_KEY]?.newValue) {
          loadSettings().then((loaded) => {
            if (!mounted) return;
            setSettings(loaded);
            if (!forceVisible && hostname in loaded.siteStates) {
              setVisible(loaded.siteStates[hostname]);
            }
          });
        }
      };
      chrome.storage.onChanged.addListener(listener);
      return () => {
        mounted = false;
        chrome.storage.onChanged.removeListener(listener);
      };
    }
    return () => {
      mounted = false;
    };
  }, [hostname, forceVisible]);

  // Connect MV3 streaming port on demand
  const ensurePort = useCallback((): chrome.runtime.Port | null => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.connect) return null;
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
  }, []);

  const stopStream = useCallback(() => {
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
    (qText: string, sourceLabel: string, modifier?: AskPayload['modifier']) => {
      const cleaned = qText.trim();
      if (!cleaned) return;

      setVisible(true);
      setExpanded(true);
      setQuestion(cleaned);
      setQuestionSource(sourceLabel);
      setErrorMsg(null);
      setLatencyMs(null);
      setAutoScroll(false);

      if (!modifier) {
        fetch('http://127.0.0.1:4177/v1/latest-question', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: cleaned, source: sourceLabel }),
        }).catch(() => {});
      }

      const previousAnswer = modifier ? rawAnswer : undefined;
      setRawAnswer('');
      setStreaming(true);
      if (bodyRef.current) bodyRef.current.scrollTop = 0;

      const reqId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      activeReqIdRef.current = reqId;

      const port = ensurePort();
      if (!port) {
        // Local preview fallback when running outside Chrome Extension runtime (e.g. Vite dev server)
        setModelUsed('preview-demo');
        const demo = [
          `HOOK: That's a great question — I approach this by pairing clear architecture with measurable user impact.`,
          `- **Context & Ownership:** In my recent frontend architecture work, I led end-to-end delivery from technical spec to production rollout.`,
          `- **Performance Rigor:** By auditing Core Web Vitals and eliminating render-blocking bottlenecks, we pushed mobile LCP well under 2.5s.`,
          `- **Cross-Team Clarity:** I document trade-offs early and keep async updates concise so remote stakeholders stay aligned.`,
          `CLOSE: That balance of execution speed and maintainability is exactly what I'd bring to ${activeProfile.company || 'your team'}.`,
        ].join('\n');
        let idx = 0;
        const timer = window.setInterval(() => {
          if (activeReqIdRef.current !== reqId) {
            window.clearInterval(timer);
            return;
          }
          const step = 14;
          const nextChunk = demo.slice(idx, idx + step);
          idx += step;
          if (nextChunk) setRawAnswer((prev) => prev + nextChunk);
          if (idx >= demo.length) {
            window.clearInterval(timer);
            setStreaming(false);
            setLatencyMs(420);
          }
        }, 28);
        return;
      }

      port.postMessage({
        type: 'ASK',
        requestId: reqId,
        payload: {
          question: cleaned,
          modifier: modifier ?? null,
          previousAnswer,
          profileId: settings.activeProfileId,
        },
      } satisfies StreamMessageToBg);
    },
    [ensurePort, rawAnswer, settings.activeProfileId, activeProfile.company],
  );

  const handleReadPage = useCallback(() => {
    const extracted = extractQuestionFromPage();
    if (!extracted) {
      setVisible(true);
      setExpanded(true);
      setErrorMsg(
        'Tidak menemukan teks pertanyaan yang jelas di halaman ini. Coba blok/seleksi teks soalnya lalu klik Ask, atau ketik kata kunci di bawah.',
      );
      return;
    }
    const labelMap = {
      selection: 'Selection',
      hireflix: 'Hireflix DOM',
      dom: 'Page DOM',
      fallback: 'Page Text',
    };
    askQuestion(extracted.text, labelMap[extracted.source]);
  }, [askQuestion]);

  // Listen for Chrome runtime commands (popup toggle, context menu, keyboard commands)
  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) return;
    const handler = (
      msg: RuntimeCommandMessage,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (resp?: unknown) => void,
    ) => {
      if (msg.type === 'TOGGLE_ISLAND') {
        setVisible((prev) => !prev);
        sendResponse({ ok: true });
      } else if (msg.type === 'SET_SITE_ENABLED') {
        setVisible(msg.enabled);
        sendResponse({ ok: true });
      } else if (msg.type === 'READ_PAGE_AND_ASK') {
        handleReadPage();
        sendResponse({ ok: true });
      } else if (msg.type === 'ASK_SELECTION') {
        askQuestion(msg.text, 'Selection');
        sendResponse({ ok: true });
      } else if (msg.type === 'GET_SITE_STATUS') {
        sendResponse({ visible, hostname });
      }
      return false;
    };
    chrome.runtime.onMessage.addListener(handler);
    return () => chrome.runtime.onMessage.removeListener(handler);
  }, [handleReadPage, askQuestion, visible, hostname]);

  // Local keyboard shortcuts inside page: Alt+I (panic hide/show), Alt+R (read page), Escape (collapse)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && (e.code === 'KeyI' || e.key.toLowerCase() === 'i')) {
        e.preventDefault();
        e.stopPropagation();
        setVisible((prev) => !prev);
      } else if (e.altKey && (e.code === 'KeyR' || e.key.toLowerCase() === 'r') && visible) {
        e.preventDefault();
        e.stopPropagation();
        handleReadPage();
      } else if (e.key === 'Escape' && visible && expanded) {
        setExpanded(false);
      }
    };
    document.addEventListener('keydown', onKeyDown, { capture: true });
    return () => document.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [visible, expanded, handleReadPage]);

  // Floating selection trigger pill when island is active on the page
  useEffect(() => {
    if (!visible) {
      setSelectionPill(null);
      return;
    }
    const onMouseUp = (e: MouseEvent) => {
      // Ignore selections inside our own Shadow DOM
      const path = e.composedPath?.() ?? [];
      if (path.some((el) => (el as HTMLElement)?.id === 'interview-island-host')) {
        return;
      }
      window.setTimeout(() => {
        const sel = window.getSelection();
        const text = sel?.toString().trim() ?? '';
        if (text.length >= 10 && text.length <= 500 && sel && sel.rangeCount > 0) {
          const rect = sel.getRangeAt(0).getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            setSelectionPill({
              text,
              x: Math.min(Math.max(rect.left + rect.width / 2, 70), window.innerWidth - 70),
              y: Math.max(rect.top - 8, 44),
            });
            return;
          }
        }
        setSelectionPill(null);
      }, 20);
    };
    document.addEventListener('mouseup', onMouseUp);
    return () => document.removeEventListener('mouseup', onMouseUp);
  }, [visible]);

  // Smooth RAF auto-scroll for teleprompter reading (float accumulator prevents sub-pixel rounding stall)
  useEffect(() => {
    if (!autoScroll || !expanded) return;
    const el = bodyRef.current;
    if (!el) return;
    let virtualTop = el.scrollTop;
    let rafId = 0;
    let lastTs = performance.now();

    const step = (ts: number) => {
      const dt = Math.min((ts - lastTs) / 1000, 0.1);
      lastTs = ts;
      const node = bodyRef.current;
      if (node && !hoverPauseRef.current) {
        const maxScroll = node.scrollHeight - node.clientHeight;
        if (maxScroll > 0) {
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
  }, [autoScroll, expanded, settings.appearance.autoScrollSpeed]);

  // Drag handlers for aligning directly beneath any webcam
  const onTopbarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button, select, input')) return;
    setDragging(true);
    dragOriginRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initOffsetX: settings.appearance.offsetX,
      initOffsetY: settings.appearance.offsetY,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onTopbarPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !dragOriginRef.current) return;
    const dx = e.clientX - dragOriginRef.current.startX;
    const dy = e.clientY - dragOriginRef.current.startY;
    const nextX = Math.max(-420, Math.min(420, Math.round(dragOriginRef.current.initOffsetX + dx)));
    const nextY = Math.max(4, Math.min(180, Math.round(dragOriginRef.current.initOffsetY + dy)));
    setSettings((prev) => ({
      ...prev,
      appearance: { ...prev.appearance, offsetX: nextX, offsetY: nextY },
    }));
  };

  const onTopbarPointerUp = () => {
    if (!dragging) return;
    setDragging(false);
    dragOriginRef.current = null;
    updateSettings((cur) => ({
      ...cur,
      appearance: {
        ...cur.appearance,
        offsetX: settings.appearance.offsetX,
        offsetY: settings.appearance.offsetY,
      },
    })).catch(() => {});
  };

  const adjustFontSize = (delta: number) => {
    const next = Math.max(13, Math.min(24, settings.appearance.fontSize + delta));
    setSettings((prev) => ({ ...prev, appearance: { ...prev.appearance, fontSize: next } }));
    updateSettings((cur) => ({ ...cur, appearance: { ...cur.appearance, fontSize: next } })).catch(() => {});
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

  const handleSendSpeech = () => {
    const combined = `${speech.transcript} ${speech.interim}`.trim();
    if (!combined) return;
    speech.clear();
    askQuestion(combined, 'Live Mic');
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    const text = manualInput.trim();
    setManualInput('');
    askQuestion(text, 'Quick Ask');
  };

  const openOptionsPage = () => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.openOptionsPage) {
      chrome.runtime.openOptionsPage();
    } else {
      window.open('./options.html', '_blank');
    }
  };

  if (!visible) return null;

  const statusClass = errorMsg
    ? 'error'
    : speech.listening
      ? 'listening'
      : streaming
        ? 'streaming'
        : '';

  const cssVars = {
    '--ii-width': `${settings.appearance.islandWidth}px`,
    '--ii-max-height': `${settings.appearance.maxBodyHeight}px`,
    '--ii-font-size': `${settings.appearance.fontSize}px`,
    '--ii-opacity': String(settings.appearance.opacity),
    '--ii-offset-x': `${settings.appearance.offsetX}px`,
    '--ii-top': `${settings.appearance.offsetY}px`,
    '--ii-text-color': settings.appearance.highContrast ? '#f8fafc' : '#cbd5e1',
  } as React.CSSProperties;

  return (
    <div className="ii-root" style={cssVars}>
      {selectionPill && (
        <button
          type="button"
          className="ii-selection-pill"
          style={{ left: `${selectionPill.x}px`, top: `${selectionPill.y}px` }}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const txt = selectionPill.text;
            setSelectionPill(null);
            askQuestion(txt, 'Selection');
          }}
        >
          <Sparkles size={13} />
          Ask Island
        </button>
      )}

      <div className={`ii-island-anchor ${dragging ? 'ii-dragging' : ''}`}>
        <div className={`ii-shell ${expanded ? '' : 'ii-collapsed'}`}>
          {/* Top Bar — always pinned right under webcam */}
          <div
            className="ii-topbar"
            onPointerDown={onTopbarPointerDown}
            onPointerMove={onTopbarPointerMove}
            onPointerUp={onTopbarPointerUp}
            title="Drag to align under your webcam"
          >
            <div className="ii-left">
              <span className={`ii-status-dot ${statusClass}`} />
              <select
                className="ii-profile-select"
                value={activeProfile.id}
                onChange={(e) => handleProfileChange(e.target.value)}
                aria-label="Active interview profile"
              >
                {settings.profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="ii-right">
              <button
                type="button"
                className="ii-btn primary"
                onClick={handleReadPage}
                title="Read question from page or selection (Alt+R)"
              >
                <ScanText size={13} />
                <span>Read</span>
              </button>

              {speech.supported && (
                <button
                  type="button"
                  className={`ii-btn ${speech.listening ? 'danger' : ''}`}
                  onClick={() => {
                    if (speech.listening) {
                      speech.stop();
                    } else {
                      setExpanded(true);
                      speech.start();
                    }
                  }}
                  title={speech.listening ? 'Stop live microphone' : 'Listen to live audio (Web Speech API)'}
                >
                  {speech.listening ? <MicOff size={13} /> : <Mic size={13} />}
                  <span>{speech.listening ? 'Stop' : 'Mic'}</span>
                </button>
              )}

              {expanded && (
                <>
                  <button
                    type="button"
                    className={`ii-btn icon-only ${autoScroll ? 'active' : ''}`}
                    onClick={() => setAutoScroll((v) => !v)}
                    title={autoScroll ? 'Pause auto-scroll' : 'Start teleprompter auto-scroll'}
                  >
                    {autoScroll ? <Pause size={12} /> : <Play size={12} />}
                  </button>
                  <button
                    type="button"
                    className="ii-btn icon-only"
                    onClick={() => adjustFontSize(-1)}
                    title="Smaller font"
                  >
                    <Minus size={12} />
                  </button>
                  <button
                    type="button"
                    className="ii-btn icon-only"
                    onClick={() => adjustFontSize(1)}
                    title="Larger font"
                  >
                    <Plus size={12} />
                  </button>
                  <button
                    type="button"
                    className="ii-btn icon-only"
                    onClick={openOptionsPage}
                    title="Open Control Center (Options)"
                  >
                    <Settings size={12} />
                  </button>
                </>
              )}

              <button
                type="button"
                className="ii-btn icon-only"
                onClick={() => setExpanded((v) => !v)}
                title={expanded ? 'Collapse to pill (Esc)' : 'Expand teleprompter'}
              >
                {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>

              <button
                type="button"
                className="ii-btn icon-only"
                onClick={() => setVisible(false)}
                title="Hide island immediately (Alt+I to restore)"
              >
                <EyeOff size={12} />
              </button>
            </div>
          </div>

          {expanded && (
            <>
              {/* Live Speech Transcript Strip */}
              {(speech.listening || speech.transcript || speech.error) && (
                <div className="ii-speech-bar">
                  <div className="ii-speech-text">
                    {speech.error ? (
                      <span>{speech.error}</span>
                    ) : (
                      <>
                        <span>{speech.transcript || (speech.interim ? '' : 'Listening... speak or play interviewer audio')}</span>
                        {speech.interim && <span className="ii-speech-interim"> {speech.interim}</span>}
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    className="ii-btn"
                    onClick={toggleSpeechLang}
                    title="Switch speech language"
                  >
                    {settings.speechLang === 'en-US' ? 'EN' : 'ID'}
                  </button>
                  <button
                    type="button"
                    className="ii-btn primary"
                    onClick={handleSendSpeech}
                    disabled={!speech.transcript && !speech.interim}
                  >
                    <Send size={11} />
                    <span>Ask</span>
                  </button>
                </div>
              )}

              {/* Detected Question Strip */}
              {settings.appearance.showQuestionHeader && question && (
                <div className="ii-question-strip">
                  <span className="ii-question-badge">{questionSource || 'Question'}</span>
                  <div className="ii-question-text" title={question}>
                    {question}
                  </div>
                </div>
              )}

              {/* Main Teleprompter Reading Viewport */}
              <div
                ref={bodyRef}
                className="ii-body"
                onMouseEnter={() => {
                  hoverPauseRef.current = true;
                }}
                onMouseLeave={() => {
                  hoverPauseRef.current = false;
                }}
              >
                {errorMsg && <div className="ii-error-box">{errorMsg}</div>}

                {!errorMsg && !rawAnswer && !streaming && (
                  <div className="ii-empty">
                    <div className="ii-empty-title">
                      Ready under your webcam ({activeProfile.company || activeProfile.name})
                    </div>
                    <div>
                      Click <strong>Read</strong> to grab the Hireflix/page question, highlight any text on screen,
                      start <strong>Mic</strong> for live Zoom audio, or type quick keywords below.
                    </div>
                    <div className="ii-kbd-row">
                      <span className="ii-kbd">Alt+R Read &amp; Ask</span>
                      <span className="ii-kbd">Alt+I Panic Hide</span>
                      <span className="ii-kbd">Esc Collapse</span>
                    </div>
                  </div>
                )}

                {!errorMsg && (rawAnswer || streaming) && (
                  <>
                    {parsed.hook && (
                      <div className="ii-hook-card">
                        <div className="ii-hook-label">Opening Hook</div>
                        <div className="ii-hook-text">
                          {parsed.hook}
                          {streaming && parsed.bullets.length === 0 && <span className="ii-cursor" />}
                        </div>
                      </div>
                    )}

                    {parsed.bullets.length > 0 && (
                      <ul className="ii-bullets">
                        {parsed.bullets.map((b, i) => (
                          <li key={i} className="ii-bullet-item">
                            <span className="ii-bullet-dot" />
                            <span>
                              {b.anchor && <strong className="ii-bullet-anchor">{b.anchor}:</strong>}
                              {b.body}
                              {streaming && !parsed.close && i === parsed.bullets.length - 1 && (
                                <span className="ii-cursor" />
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {parsed.close && (
                      <div className="ii-close-card">
                        <span className="ii-close-label">Close</span>
                        {parsed.close}
                        {streaming && <span className="ii-cursor" />}
                      </div>
                    )}

                    {!parsed.hook && parsed.bullets.length === 0 && (
                      <div className="ii-raw-text">
                        {parsed.rawFallback || (streaming ? 'Thinking...' : '')}
                        {streaming && <span className="ii-cursor" />}
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Footer: Quick Refinement Chips + Manual Ask */}
              <div className="ii-footer">
                <div className="ii-tools-row">
                  <div className="ii-chip-group">
                    {streaming ? (
                      <button type="button" className="ii-btn danger" onClick={stopStream}>
                        <Square size={10} />
                        <span>Stop</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="ii-chip"
                          disabled={!question}
                          onClick={() => askQuestion(question, 'Refined: Cues', 'cues')}
                        >
                          Cues
                        </button>
                        <button
                          type="button"
                          className="ii-chip"
                          disabled={!question}
                          onClick={() => askQuestion(question, 'Refined: Shorter', 'shorter')}
                        >
                          Shorter
                        </button>
                        <button
                          type="button"
                          className="ii-chip"
                          disabled={!question}
                          onClick={() => askQuestion(question, 'Refined: STAR', 'star')}
                        >
                          STAR
                        </button>
                        <button
                          type="button"
                          className="ii-chip"
                          disabled={!question}
                          onClick={() => askQuestion(question, 'Refined: Tech', 'technical')}
                        >
                          Technical
                        </button>
                        <button
                          type="button"
                          className="ii-chip"
                          disabled={!question}
                          onClick={() => askQuestion(question, 'Refined: Example', 'example')}
                        >
                          Example
                        </button>
                        <button
                          type="button"
                          className="ii-chip"
                          disabled={!question}
                          onClick={() => askQuestion(question, questionSource || 'Retry')}
                          title="Regenerate answer"
                        >
                          <RotateCcw size={10} style={{ display: 'inline', marginRight: 3 }} />
                          Retry
                        </button>
                      </>
                    )}
                  </div>

                  <div className="ii-meta">
                    {modelUsed && <span>{modelUsed}</span>}
                    {latencyMs !== null && <span>· {(latencyMs / 1000).toFixed(1)}s</span>}
                    {settings.appearance.offsetX !== 0 && (
                      <button
                        type="button"
                        className="ii-chip"
                        onClick={() => {
                          setSettings((prev) => ({
                            ...prev,
                            appearance: { ...prev.appearance, offsetX: 0, offsetY: 8 },
                          }));
                          updateSettings((cur) => ({
                            ...cur,
                            appearance: { ...cur.appearance, offsetX: 0, offsetY: 8 },
                          })).catch(() => {});
                        }}
                      >
                        Center
                      </button>
                    )}
                  </div>
                </div>

                <form className="ii-ask-form" onSubmit={handleManualSubmit}>
                  <input
                    type="text"
                    className="ii-ask-input"
                    placeholder="Quick ask (e.g. 'biggest technical challenge' or 'why Paired')..."
                    value={manualInput}
                    onChange={(e) => setManualInput(e.target.value)}
                  />
                  <button type="submit" className="ii-btn primary" disabled={!manualInput.trim()}>
                    <Send size={12} />
                  </button>
                </form>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
