# Interview Island — Webcam Teleprompter HUD

A local-first **Dynamic Island Teleprompter** for live video calls and one-way interviews, available both as a **Chrome Extension (MV3)** and a **Stealth Frameless Electron Desktop HUD**. Pinned directly beneath your webcam with real-time SSE streaming, narrow eye-lock typography, cue-card mode, and live audio capture.

## Features
- **Eye-Line Dynamic Island (Chrome MV3):** Isolated inside a Shadow DOM (`pixel-locked` CSS) at the top center of any webpage, with smart DOM question extraction, text selection triggers, and `Alt + R` / `Alt + I` shortcuts.
- **Stealth Frameless Desktop HUD (Electron):**
  - Always-on-top (`screen-saver` level) across Zoom Desktop, Google Meet, and full-screen apps.
  - **Screen-share protection** (`setContentProtection(true)` / Windows `WDA_EXCLUDEFROMCAPTURE`).
  - **Off-screen positioning** (`y < 0`) via custom pointer drag or `Alt + Up / Down`.
  - **System Audio Loopback (`Zoom` button)** + **Mic Recorder** (`MediaRecorder` + Gemini audio transcription).
- **Anti-Reading Teleprompter Ergonomics:**
  - **Cue Cards (`3-5w`):** Generates ultra-short 3–6 word memory triggers instead of long sentences so you speak naturally without moving your eyes.
  - **Narrow Eye-Lock (`360px`):** Centers text in a tight column directly under the camera lens.
  - **Stealth Auto-Scroll:** Hidden scrollbar with smooth float-accumulator RAF scrolling (`Space` play/pause, `Up/Down` glide, `[` / `]` speed).
- **Multi-Provider SSE Streaming:** Supports **Google Gemini API**, **OpenAI-Compatible** endpoints (OpenAI, Moyra AI, Groq, OpenRouter, Ollama), and an optional local **OpenBot OAuth Bridge** (`scripts/openbot-bridge.mjs`).

## Quick Start

### 1. Install & Build
```bash
pnpm install
pnpm build
```

### 2. Load the Chrome Extension
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the generated `dist/` directory.
3. Open the extension's **Control Center** (`options.html`) to configure your AI provider and interview profiles.

### 3. Run the Stealth Desktop HUD (Optional, for Zoom Desktop)
```bash
# Optional: register interview-island:// protocol & Native Messaging for 1-click launch from Chrome popup
pnpm desktop:register

# Launch the frameless always-on-top Desktop HUD
pnpm desktop:run
```

## Keyboard Shortcuts
- `Alt + R` — Read question from active webpage (or synced Chrome tab / clipboard in Desktop HUD)
- `Alt + I` — Global Panic Hide / Show
- `Alt + Up / Down` — Nudge Desktop HUD up/down (supports pushing partially above top screen edge)
- `Space` / `ArrowUp` / `ArrowDown` — Play/pause auto-scroll & discreetly scroll teleprompter
- `[` / `]` — Decrease / increase auto-scroll speed

## Privacy & Security
- Zero hardcoded API keys or personal data in source code.
- API keys are stored strictly locally in `chrome.storage.local` / local browser storage (`.local-settings.json` is git-ignored).
- Includes a built-in **Practice Studio** (`playground.html`) for safe rehearsal before live calls.

## License
[MIT](LICENSE)
