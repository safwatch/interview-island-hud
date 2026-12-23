import { buildSystemPrompt, buildUserPrompt } from '../shared/prompts';
import { getActiveProfile, loadSettings } from '../shared/storage';
import type { RuntimeCommandMessage, StreamMessageFromBg, StreamMessageToBg } from '../shared/types';
import { streamLLMResponse, testLLMConnection } from './llm';

const CONTEXT_MENU_ID = 'interview-island-ask-selection';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: CONTEXT_MENU_ID,
      title: 'Ask Interview Island: "%s"',
      contexts: ['selection'],
    });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID || !tab?.id || !info.selectionText) return;
  const text = info.selectionText.trim();
  if (!text) return;
  try {
    await chrome.tabs.sendMessage(tab.id, {
      type: 'ASK_SELECTION',
      text,
    } satisfies RuntimeCommandMessage);
  } catch {
    // Tab might not have content script injected (e.g., chrome:// page)
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  try {
    if (command === 'toggle-island') {
      await chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_ISLAND' } satisfies RuntimeCommandMessage);
    } else if (command === 'read-page-question') {
      await chrome.tabs.sendMessage(tab.id, { type: 'READ_PAGE_AND_ASK' } satisfies RuntimeCommandMessage);
    }
  } catch {
    // Ignore restricted tabs
  }
});

chrome.runtime.onMessage.addListener((message: RuntimeCommandMessage, _sender, sendResponse) => {
  if (message?.type === 'LAUNCH_DESKTOP_HUD') {
    // 1) Silent launch via Native Messaging (no Chrome dialog)
    chrome.runtime.sendNativeMessage('com.interview_island.launcher', { cmd: 'launch' }, (resp) => {
      if (!chrome.runtime.lastError && resp?.ok) {
        sendResponse({ ok: true, via: 'native' });
        return;
      }
      // 2) Fallback: custom protocol (Chrome will show an "Open Electron?" dialog)
      chrome.tabs
        .create({ url: 'interview-island://open', active: false })
        .then((tab) => {
          if (tab.id) setTimeout(() => chrome.tabs.remove(tab.id!).catch(() => {}), 2500);
          sendResponse({ ok: true, via: 'protocol' });
        })
        .catch(() => sendResponse({ ok: false }));
    });
    return true;
  }
  if (message?.type === 'TEST_CONNECTION') {
    testLLMConnection(message.llm)
      .then((res) => sendResponse(res))
      .catch((err) =>
        sendResponse({
          ok: false,
          latencyMs: 0,
          model: '',
          message: err instanceof Error ? err.message : String(err),
        }),
      );
    return true;
  }
  return false;
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'llm-stream') return;

  let activeController: AbortController | null = null;
  let activeRequestId: string | null = null;

  port.onDisconnect.addListener(() => {
    activeController?.abort();
    activeController = null;
  });

  port.onMessage.addListener(async (msg: StreamMessageToBg) => {
    if (msg.type === 'ABORT') {
      if (activeRequestId === msg.requestId || !msg.requestId) {
        activeController?.abort();
        activeController = null;
      }
      return;
    }

    if (msg.type !== 'ASK') return;

    // Cancel any previous in-flight request on this port
    activeController?.abort();
    const controller = new AbortController();
    activeController = controller;
    activeRequestId = msg.requestId;

    const start = performance.now();

    const safePost = (data: StreamMessageFromBg) => {
      try {
        port.postMessage(data);
      } catch {
        controller.abort();
      }
    };

    try {
      const settings = await loadSettings();
      const profile = getActiveProfile(settings, msg.payload.profileId);
      const systemPrompt = buildSystemPrompt(profile);
      const userPrompt = buildUserPrompt(msg.payload);
      const modelName =
        settings.llm.provider === 'openbot-bridge'
          ? `openbot:${settings.llm.openbotAgent || 'auto'}`
          : settings.llm.provider === 'gemini'
            ? settings.llm.geminiModel || 'gemini-2.5-flash'
            : settings.llm.openaiModel || 'gpt-4o-mini';

      safePost({
        type: 'START',
        requestId: msg.requestId,
        model: modelName,
      });

      await streamLLMResponse(settings.llm, systemPrompt, userPrompt, {
        signal: controller.signal,
        onDelta: (delta) => {
          safePost({
            type: 'CHUNK',
            requestId: msg.requestId,
            delta,
          });
        },
      });

      safePost({
        type: 'DONE',
        requestId: msg.requestId,
        latencyMs: Math.round(performance.now() - start),
      });
    } catch (err) {
      if (controller.signal.aborted) return;
      safePost({
        type: 'ERROR',
        requestId: msg.requestId,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (activeController === controller) {
        activeController = null;
      }
    }
  });
});
