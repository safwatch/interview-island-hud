import type { LLMConfig } from '../shared/types';

export interface StreamCallbacks {
  onDelta: (delta: string) => void;
  signal?: AbortSignal;
}

export async function streamLLMResponse(
  llm: LLMConfig,
  systemPrompt: string,
  userPrompt: string,
  callbacks: StreamCallbacks,
): Promise<{ model: string }> {
  if (llm.provider === 'openbot-bridge') {
    const baseUrl = (llm.openbotBridgeUrl.trim() || 'http://127.0.0.1:4177/v1').replace(/\/+$/, '');
    const agent = llm.openbotAgent.trim() || 'auto';
    const model = `openbot:${agent}`;
    await streamOpenAICompatible(
      baseUrl,
      '',
      model,
      llm.temperature,
      systemPrompt,
      userPrompt,
      callbacks,
    );
    return { model };
  }

  if (llm.provider === 'gemini') {
    if (!llm.geminiApiKey.trim()) {
      throw new Error('Gemini API key belum diisi. Buka Options ekstensi untuk memasukkan API key.');
    }
    const primaryModel = llm.geminiModel.trim() || 'gemini-3.5-flash-lite';
    const fallbackModel = 'gemini-3.5-flash-lite';

    let receivedChars = 0;
    const wrappedCallbacks: StreamCallbacks = {
      signal: callbacks.signal,
      onDelta: (delta) => {
        receivedChars += delta.length;
        callbacks.onDelta(delta);
      },
    };

    try {
      await streamGemini(llm.geminiApiKey.trim(), primaryModel, llm.temperature, systemPrompt, userPrompt, wrappedCallbacks);
      if (receivedChars === 0 && primaryModel !== fallbackModel) {
        await streamGemini(llm.geminiApiKey.trim(), fallbackModel, llm.temperature, systemPrompt, userPrompt, callbacks);
        return { model: fallbackModel };
      }
      return { model: primaryModel };
    } catch (err) {
      if (callbacks.signal?.aborted) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      if (primaryModel !== fallbackModel && /\((503|429|404|500)\)|empty/i.test(msg)) {
        await streamGemini(llm.geminiApiKey.trim(), fallbackModel, llm.temperature, systemPrompt, userPrompt, callbacks);
        return { model: fallbackModel };
      }
      throw err;
    }
  }

  // OpenAI-compatible (OpenAI, Groq, OpenRouter, Ollama, LM Studio, etc.)
  const baseUrl = (llm.openaiBaseUrl.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = llm.openaiModel.trim() || 'gpt-4o-mini';
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(baseUrl);
  if (!llm.openaiApiKey.trim() && !isLocal) {
    throw new Error('API key OpenAI-compatible belum diisi. Buka Options ekstensi untuk mengatur API key.');
  }

  await streamOpenAICompatible(
    baseUrl,
    llm.openaiApiKey.trim(),
    model,
    llm.temperature,
    systemPrompt,
    userPrompt,
    callbacks,
  );
  return { model };
}

async function streamGemini(
  apiKey: string,
  model: string,
  temperature: number,
  systemPrompt: string,
  userPrompt: string,
  { onDelta, signal }: StreamCallbacks,
): Promise<void> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model,
  )}:streamGenerateContent?alt=sse`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    signal,
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: userPrompt }],
        },
      ],
      generationConfig: {
        temperature,
        maxOutputTokens: 700,
      },
    }),
  });

  if (!res.ok) {
    const errText = await safeReadText(res);
    throw new Error(`Gemini API error (${res.status}): ${extractApiError(errText)}`);
  }

  await readSSEStream(res, (data) => {
    try {
      const parsed = JSON.parse(data);
      const parts = parsed?.candidates?.[0]?.content?.parts;
      if (Array.isArray(parts)) {
        for (const part of parts) {
          if (typeof part?.text === 'string' && part.text.length > 0) {
            onDelta(part.text);
          }
        }
      }
    } catch {
      // Ignore partial or heartbeat lines
    }
  });
}

async function streamOpenAICompatible(
  baseUrl: string,
  apiKey: string,
  model: string,
  temperature: number,
  systemPrompt: string,
  userPrompt: string,
  { onDelta, signal }: StreamCallbacks,
): Promise<void> {
  const url = `${baseUrl}/chat/completions`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({
      model,
      temperature,
      max_tokens: 700,
      stream: true,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await safeReadText(res);
    throw new Error(`API error (${res.status}): ${extractApiError(errText)}`);
  }

  await readSSEStream(res, (data) => {
    if (data === '[DONE]') return;
    try {
      const parsed = JSON.parse(data);
      const delta = parsed?.choices?.[0]?.delta?.content;
      if (typeof delta === 'string' && delta.length > 0) {
        onDelta(delta);
      }
    } catch {
      // Ignore partial or keepalive chunks
    }
  });
}

async function readSSEStream(res: Response, onData: (data: string) => void): Promise<void> {
  if (!res.body) {
    throw new Error('Response stream is empty.');
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('data:')) {
        const data = line.slice(5).trim();
        if (data) onData(data);
      }
    }
  }

  if (buffer.trim().startsWith('data:')) {
    const data = buffer.trim().slice(5).trim();
    if (data) onData(data);
  }
}

export async function testLLMConnection(llm: LLMConfig): Promise<{ ok: boolean; latencyMs: number; model: string; message: string }> {
  const start = performance.now();
  let collected = '';
  try {
    const { model } = await streamLLMResponse(
      llm,
      'You are a concise connection check. Reply with exactly: OK',
      'Ping',
      {
        onDelta: (d) => {
          collected += d;
        },
      },
    );
    const latencyMs = Math.round(performance.now() - start);
    return {
      ok: true,
      latencyMs,
      model,
      message: `Connected (${model}) in ${latencyMs}ms — "${collected.trim().slice(0, 40) || 'OK'}"`,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start);
    return {
      ok: false,
      latencyMs,
      model:
        llm.provider === 'openbot-bridge'
          ? `openbot:${llm.openbotAgent || 'auto'}`
          : llm.provider === 'gemini'
            ? llm.geminiModel
            : llm.openaiModel,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

async function safeReadText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return '';
  }
}

function extractApiError(body: string): string {
  if (!body) return 'Unknown error';
  try {
    const json = JSON.parse(body);
    return json?.error?.message || json?.message || body.slice(0, 220);
  } catch {
    return body.slice(0, 220);
  }
}
