import React, { useEffect, useState } from 'react';
import { Camera, ChevronLeft, ChevronRight, Clock, ShieldCheck, Video } from 'lucide-react';
import {
  DecorCorner,
  EfferdCard,
  EfferdCardContent,
  EfferdCardMeta,
  EfferdCardTitle,
  KbdBadge,
  StatusIndicator,
} from '../components/efferd/ui';

const PRACTICE_QUESTIONS = [
  {
    company: 'Paired (Hireflix)',
    timeLimit: '02:00',
    question:
      'Tell me about a time you inherited a messy or slow frontend codebase. How did you diagnose the bottlenecks and prioritize what to fix first?',
  },
  {
    company: 'Paired (Hireflix)',
    timeLimit: '02:00',
    question:
      'Why are you excited about working in a fully remote, async-first product team, and how do you keep stakeholders aligned without constant meetings?',
  },
  {
    company: 'NinjaOne (Zoom)',
    timeLimit: 'Live',
    question:
      'Walk me through a complex production bug or performance regression you debugged recently. What was the root cause and how did you prevent it from recurring?',
  },
  {
    company: 'NinjaOne (Zoom)',
    timeLimit: 'Live',
    question:
      'How do you approach designing a reusable component system when multiple product teams need flexibility without breaking visual consistency?',
  },
  {
    company: 'General Senior',
    timeLimit: '01:30',
    question:
      'Describe a disagreement you had with a designer or product manager about technical scope. How did you reach a decision?',
  },
];

export const PlaygroundApp: React.FC = () => {
  const [idx, setIdx] = useState(0);
  const current = PRACTICE_QUESTIONS[idx];

  useEffect(() => {
    // Sync current practice question to local bridge so Desktop HUD can read it directly
    fetch('http://127.0.0.1:4177/v1/latest-question', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: current.question, source: 'Practice Studio' }),
    }).catch(() => {});

    if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) return;
    const listener = (
      msg: { type?: string },
      _sender: chrome.runtime.MessageSender,
      sendResponse: (r: unknown) => void,
    ) => {
      if (msg?.type === 'GET_PLAYGROUND_QUESTION') {
        sendResponse({ text: current.question });
      }
      return false;
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, [current.question]);

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col efferd-dot-grid">
      {/* Top Bezel Spacer */}
      <div className="h-14 border-b border-white/[0.06] bg-[#09090b]/80 backdrop-blur-md px-6 flex items-center justify-between text-xs text-zinc-500">
        <span className="font-medium text-zinc-300">Hireflix &amp; Live Interview Practice Studio</span>
        <span className="hidden md:inline-flex items-center gap-2 text-zinc-400">
          <ShieldCheck className="size-3.5 text-emerald-400" />
          Klik <strong className="text-zinc-200">Read</strong> di island atas atau tekan <KbdBadge>Alt+R</KbdBadge>
        </span>
      </div>

      <main className="flex-1 max-w-4xl w-full mx-auto px-6 py-10 flex flex-col gap-6">
        {/* Efferd Nested Question Card */}
        <EfferdCard>
          <EfferdCardMeta>
            <EfferdCardTitle icon={<StatusIndicator color="violet" pulse={false} />}>
              Question {idx + 1} of {PRACTICE_QUESTIONS.length} · {current.company}
            </EfferdCardTitle>
            <span className="inline-flex items-center gap-1.5 font-mono text-xs text-zinc-300">
              <Clock className="size-3.5 text-amber-400" />
              {current.timeLimit}
            </span>
          </EfferdCardMeta>

          <EfferdCardContent className="relative p-7 space-y-5">
            <DecorCorner position="top-left" />
            <DecorCorner position="top-right" />
            <DecorCorner position="bottom-left" />
            <DecorCorner position="bottom-right" />

            <h1
              data-testid="interview-question-text"
              className="text-2xl font-semibold leading-snug text-white tracking-tight"
            >
              {current.question}
            </h1>

            <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
              <button
                onClick={() =>
                  setIdx((i) => (i - 1 + PRACTICE_QUESTIONS.length) % PRACTICE_QUESTIONS.length)
                }
                className="h-9 px-3.5 rounded-xl border border-white/10 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer transition"
              >
                <ChevronLeft className="size-4" /> Previous
              </button>
              <button
                onClick={() => setIdx((i) => (i + 1) % PRACTICE_QUESTIONS.length)}
                className="h-9 px-3.5 rounded-xl border border-white/10 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer transition"
              >
                Next Question <ChevronRight className="size-4" />
              </button>
            </div>
          </EfferdCardContent>
        </EfferdCard>

        {/* Mock Webcam Viewport */}
        <EfferdCard>
          <EfferdCardMeta>
            <EfferdCardTitle icon={<Camera className="size-3.5 text-zinc-400" />}>
              Mock Webcam Framing
            </EfferdCardTitle>
            <span className="font-mono text-[11px] text-zinc-500">16:9 · Eye-line check</span>
          </EfferdCardMeta>
          <EfferdCardContent className="aspect-video w-full flex flex-col items-center justify-center gap-3 relative overflow-hidden bg-gradient-to-b from-zinc-950 to-[#0d0d11]">
            <div className="size-16 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center">
              <Camera className="size-7 text-zinc-400" />
            </div>
            <div className="text-sm font-medium text-zinc-200">Camera Eye-Line Zone</div>
            <p className="text-xs text-zinc-500 max-w-md text-center leading-relaxed">
              Interview Island menempel tepat di tepi atas layar di bawah lensa webcam agar pandangan mata tetap natural ke kamera saat membaca poin jawaban.
            </p>
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-200 text-xs font-medium">
              <Video className="size-3.5" />
              Practice Mode (Not Recording)
            </div>
          </EfferdCardContent>
        </EfferdCard>
      </main>
    </div>
  );
};
