import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

/**
 * Efferd `settings-8` + Clerk nested tray-and-card surface.
 * Outer tray holds the crisp tracked meta bar; inner panel floats with top hairline highlight & radial sheen.
 */
export function EfferdCard({
  className = '',
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`flex flex-col rounded-2xl border border-white/[0.08] bg-zinc-900/55 p-1 shadow-[0_12px_40px_-20px_rgba(0,0,0,0.85)] ${className}`}
    >
      {children}
    </div>
  );
}

export function EfferdCardMeta({
  className = '',
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`flex items-center justify-between gap-2 px-3.5 py-2 ${className}`}>
      {children}
    </div>
  );
}

export function EfferdCardTitle({
  icon,
  children,
}: {
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <span className="flex items-center gap-1.5 text-[11.5px] font-medium tracking-wide text-zinc-400">
      {icon}
      {children}
    </span>
  );
}

export function EfferdCardContent({
  className = '',
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`relative rounded-xl border border-white/[0.09] bg-[#111114] efferd-sheen shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * Efferd `settings-8` & `settings-9` 2-column horizontal settings row.
 */
export function SettingsField({
  title,
  description,
  children,
  className = '',
}: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`grid gap-3 py-4 px-5 lg:grid-cols-[1fr_1.15fr] lg:items-center ${className}`}
    >
      <div className="min-w-0 space-y-0.5">
        <div className="text-[13.5px] font-medium text-zinc-100">{title}</div>
        {description && (
          <div className="text-xs leading-relaxed text-zinc-400">{description}</div>
        )}
      </div>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-end gap-2 min-w-0">
        {children}
      </div>
    </div>
  );
}

/**
 * Efferd `settings-9` pulsing status dot.
 */
export function StatusIndicator({
  color = 'emerald',
  pulse = true,
}: {
  color?: 'emerald' | 'amber' | 'rose' | 'violet' | 'zinc';
  pulse?: boolean;
}) {
  const map = {
    emerald: 'bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.7)]',
    amber: 'bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.7)]',
    rose: 'bg-rose-400 shadow-[0_0_8px_rgba(244,63,94,0.7)]',
    violet: 'bg-violet-400 shadow-[0_0_8px_rgba(139,92,246,0.75)]',
    zinc: 'bg-zinc-500',
  };
  return (
    <span className="relative inline-flex h-2 w-2 shrink-0 items-center justify-center">
      {pulse && color !== 'zinc' && (
        <span
          className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-50 ${map[color]}`}
        />
      )}
      <span className={`relative inline-flex h-2 w-2 rounded-full ${map[color]}`} />
    </span>
  );
}

/**
 * Efferd `settings-9` architectural corner crosshair decorator.
 */
export function DecorCorner({
  position,
}: {
  position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
}) {
  const pos = {
    'top-left': '-top-2 -left-2',
    'top-right': '-top-2 -right-2',
    'bottom-left': '-bottom-2 -left-2',
    'bottom-right': '-bottom-2 -right-2',
  }[position];

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={`pointer-events-none absolute ${pos} size-4 text-zinc-600`}
    >
      <path d="M8 2v12M2 8h12" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Clerk-style copyable monospace command / path box.
 */
export function CopyCodeBox({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-zinc-950/90 px-3 py-2 font-mono text-xs text-zinc-200">
      <div className="min-w-0 truncate">
        {label && <span className="mr-2 text-zinc-500 select-none">{label}</span>}
        <span className="select-all">{value}</span>
      </div>
      <button
        type="button"
        onClick={handleCopy}
        className="shrink-0 inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-[11px] font-sans font-medium text-zinc-300 hover:bg-white/[0.1] hover:text-white transition cursor-pointer"
      >
        {copied ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

export function KbdBadge({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex items-center rounded-md border border-white/[0.12] bg-zinc-900 px-1.5 py-0.5 font-mono text-[11px] font-medium text-zinc-200 shadow-[0_1px_0_rgba(255,255,255,0.06)]">
      {children}
    </kbd>
  );
}
