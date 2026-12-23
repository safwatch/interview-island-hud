#!/usr/bin/env node
/**
 * Interview Island <-> OpenBot Local OAuth Bridge
 *
 * Exposes a local OpenAI-compatible HTTP + SSE endpoint on http://127.0.0.1:4177
 * that forwards interview teleprompter prompts to your local OpenBot agents
 * (reusing your already-authenticated OpenBot Gemini & GitHub Copilot OAuth).
 *
 * Usage:
 *   pnpm bridge
 *   PORT=4177 OPENBOT_CLI="D:\Apps\OpenBot\resources\cli\openbot-cli.mjs" node scripts/openbot-bridge.mjs
 */

import http from 'http';
import { spawn } from 'child_process';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SETTINGS_FILE = resolve(__dirname, '..', '.local-settings.json');

const PORT = Number(process.env.PORT || 4177);
const HOST = process.env.HOST || '127.0.0.1';
const OPENBOT_CLI =
  process.env.OPENBOT_CLI || 'D:\\Apps\\OpenBot\\resources\\cli\\openbot-cli.mjs';

let latestCapturedQuestion = { text: '', source: '', updatedAt: 0 };

function runOpenBotCli(args, stdinText = null, timeoutMs = 90_000) {
  return new Promise((resolve) => {
    if (!existsSync(OPENBOT_CLI)) {
      resolve({
        ok: false,
        code: 5,
        stdout: '',
        stderr: `OpenBot CLI not found at ${OPENBOT_CLI}`,
      });
      return;
    }

    const child = spawn(process.execPath, [OPENBOT_CLI, ...args], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          child.kill('SIGTERM');
        } catch {
          // ignore
        }
        resolve({ ok: false, code: 4, stdout, stderr: 'OpenBot CLI timed out.' });
      }
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: false, code: 1, stdout, stderr: err.message });
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: code === 0, code: code ?? 1, stdout, stderr });
    });

    if (stdinText !== null) {
      child.stdin.write(stdinText);
    }
    child.stdin.end();
  });
}

function parseJsonSafe(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    // Try extracting last JSON object from mixed stdout
    const start = raw.lastIndexOf('{');
    if (start >= 0) {
      try {
        return JSON.parse(raw.slice(start));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function extractReplyText(parsed, fallbackStdout) {
  if (!parsed) return fallbackStdout.trim();
  const candidates = [
    parsed.answer,
    parsed.reply,
    parsed.response,
    parsed.output,
    parsed.text,
    parsed.message,
    parsed.result?.answer,
    parsed.result?.reply,
    parsed.result?.text,
    parsed.result?.output,
    parsed.turn?.answer,
    parsed.turn?.reply,
    parsed.turn?.text,
    parsed.data?.answer,
    parsed.data?.reply,
    parsed.data?.text,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim();
  }
  return fallbackStdout.trim();
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function sendJson(res, status, payload) {
  setCors(res);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk.toString('utf8');
      if (data.length > 2_000_000) {
        reject(new Error('Request body too large'));
      }
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

async function listAgents() {
  const result = await runOpenBotCli(['list', '--json'], null, 10_000);
  const parsed = parseJsonSafe(result.stdout);
  if (!result.ok) {
    return {
      ok: false,
      agents: [],
      error:
        parsed?.error ||
        result.stderr ||
        'OpenBot tidak aktif atau belum ada agent dengan "Local scripts" aktif.',
    };
  }
  const agents = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.agents)
      ? parsed.agents
      : [];
  return { ok: true, agents, error: null };
}

const server = http.createServer(async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);

  // Health & OpenBot discovery
  if (req.method === 'GET' && (url.pathname === '/v1/health' || url.pathname === '/health')) {
    const discovery = await listAgents();
    sendJson(res, 200, {
      bridge: 'interview-island-openbot-bridge',
      status: 'running',
      port: PORT,
      cliPath: OPENBOT_CLI,
      cliExists: existsSync(OPENBOT_CLI),
      openbotConnected: discovery.ok,
      agents: discovery.agents,
      error: discovery.error,
    });
    return;
  }

  // Sync settings between Chrome Extension <-> Desktop HUD Electron
  if (req.method === 'GET' && url.pathname === '/v1/settings') {
    if (existsSync(SETTINGS_FILE)) {
      try {
        const saved = JSON.parse(readFileSync(SETTINGS_FILE, 'utf8'));
        sendJson(res, 200, { ok: true, settings: saved });
        return;
      } catch {
        // ignore corrupt file
      }
    }
    sendJson(res, 200, { ok: false, settings: null });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/v1/settings') {
    try {
      const rawBody = await readBody(req);
      const parsed = JSON.parse(rawBody || '{}');
      writeFileSync(SETTINGS_FILE, JSON.stringify(parsed, null, 2), 'utf8');
      sendJson(res, 200, { ok: true });
    } catch {
      sendJson(res, 400, { ok: false });
    }
    return;
  }

  // Sync latest visible question from Chrome Extension -> Desktop HUD
  if (req.method === 'GET' && url.pathname === '/v1/latest-question') {
    sendJson(res, 200, latestCapturedQuestion);
    return;
  }

  if (req.method === 'POST' && url.pathname === '/v1/latest-question') {
    try {
      const rawBody = await readBody(req);
      const body = JSON.parse(rawBody || '{}');
      if (typeof body.text === 'string' && body.text.trim()) {
        latestCapturedQuestion = {
          text: body.text.trim().slice(0, 800),
          source: String(body.source || 'Chrome Tab'),
          updatedAt: Date.now(),
        };
      }
      sendJson(res, 200, { ok: true });
    } catch {
      sendJson(res, 400, { ok: false });
    }
    return;
  }

  // OpenAI-compatible models list (maps to OpenBot agents)
  if (req.method === 'GET' && url.pathname === '/v1/models') {
    const discovery = await listAgents();
    const data = discovery.agents.map((a) => ({
      id: a.id || a.name || String(a),
      object: 'model',
      owned_by: 'openbot-oauth',
      meta: a,
    }));
    sendJson(res, 200, { object: 'list', data, openbotConnected: discovery.ok, error: discovery.error });
    return;
  }

  // OpenAI-compatible chat completions (supports SSE streaming)
  if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
    try {
      const rawBody = await readBody(req);
      const body = JSON.parse(rawBody || '{}');
      const messages = Array.isArray(body.messages) ? body.messages : [];
      const stream = Boolean(body.stream);
      let agentName = (body.model || '').replace(/^openbot:/i, '').trim();

      let agentList = [];
      if (!agentName || agentName === 'auto') {
        const discovery = await listAgents();
        if (!discovery.ok || discovery.agents.length === 0) {
          sendJson(res, 503, {
            error: {
              message:
                discovery.error ||
                'Tidak ada agent OpenBot dengan Local scripts aktif. Nyalakan Local scripts di salah satu agent OpenBot (misal Interview Coach).',
            },
          });
          return;
        }
        // Prefer interview/coach agents first, keeping others as rate-limit fallbacks
        const sorted = [...discovery.agents].sort((a, b) => {
          const aMatch = /interview|coach|island/i.test(a.name || a.id || '') ? 0 : 1;
          const bMatch = /interview|coach|island/i.test(b.name || b.id || '') ? 0 : 1;
          return aMatch - bMatch;
        });
        agentList = sorted.map((a) => a.id || a.name);
        agentName = agentList[0];
      } else {
        agentList = [agentName];
      }

      const systemPart = messages
        .filter((m) => m.role === 'system')
        .map((m) => m.content)
        .join('\n\n');
      const userPart = messages
        .filter((m) => m.role !== 'system')
        .map((m) => m.content)
        .join('\n\n');

      const combinedPrompt = [
        systemPart ? `[SYSTEM INSTRUCTIONS]\n${systemPart}` : '',
        `[INTERVIEW TASK]\n${userPart}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      let result = null;
      let parsed = null;
      for (const candidateAgent of agentList) {
        agentName = candidateAgent;
        result = await runOpenBotCli(
          ['run', candidateAgent, '-', '--wait', '--timeout', '2m', '--json'],
          combinedPrompt,
          125_000,
        );
        parsed = parseJsonSafe(result.stdout);
        if (result.ok) break;
        const errMsg = parsed?.error || result.stderr || '';
        // If this agent hit OpenBot's 30 req/hour local-scripts cap, failover to next agent
        if (/30 message|try again later|rate limit/i.test(errMsg)) {
          continue;
        }
        break;
      }

      if (!result || !result.ok) {
        sendJson(res, 502, {
          error: {
            message:
              parsed?.error ||
              result.stderr ||
              `OpenBot CLI exited with code ${result.code}. Pastikan OpenBot terbuka & Local scripts aktif untuk agent "${agentName}".`,
          },
        });
        return;
      }

      const replyText = extractReplyText(parsed, result.stdout);
      const completionId = `chatcmpl-openbot-${Date.now()}`;

      if (stream) {
        setCors(res);
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });

        // Stream smoothly in natural chunks for teleprompter cadence
        const chunkSize = 28;
        for (let i = 0; i < replyText.length; i += chunkSize) {
          const delta = replyText.slice(i, i + chunkSize);
          const frame = {
            id: completionId,
            object: 'chat.completion.chunk',
            created: Math.floor(Date.now() / 1000),
            model: `openbot:${agentName}`,
            choices: [{ index: 0, delta: { content: delta }, finish_reason: null }],
          };
          res.write(`data: ${JSON.stringify(frame)}\n\n`);
        }
        res.write(
          `data: ${JSON.stringify({
            id: completionId,
            object: 'chat.completion.chunk',
            created: Math.floor(Date.now() / 1000),
            model: `openbot:${agentName}`,
            choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          })}\n\n`,
        );
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }

      sendJson(res, 200, {
        id: completionId,
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model: `openbot:${agentName}`,
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: replyText },
            finish_reason: 'stop',
          },
        ],
      });
    } catch (err) {
      sendJson(res, 500, {
        error: { message: err instanceof Error ? err.message : String(err) },
      });
    }
    return;
  }

  sendJson(res, 404, { error: { message: 'Route not found' } });
});

server.listen(PORT, HOST, () => {
  console.log(`\n✓ Interview Island <-> OpenBot Bridge listening on http://${HOST}:${PORT}`);
  console.log(`  • Health: http://${HOST}:${PORT}/v1/health`);
  console.log(`  • Chat:   http://${HOST}:${PORT}/v1/chat/completions`);
  console.log(`  • CLI:    ${OPENBOT_CLI}\n`);
});
