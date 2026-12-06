const http = require('http');
const fs = require('fs');
const path = require('path');

const { config } = require('./src/config');
const { SecretStore } = require('./src/secretStore');
const { KnowledgeBase } = require('./src/knowledgeBase');
const { CaimexAdapter } = require('./src/caimexAdapter');
const { buildCaimexMessages, analyzeInteraction } = require('./src/intelligenceEngine');
const { validateResponse } = require('./src/responseValidator');

const secretStore = new SecretStore();
const knowledgeBase = new KnowledgeBase(config.factSheetPath);
const caimex = new CaimexAdapter({
  baseUrl: config.caimexBaseUrl,
  apiKey: config.caimexApiKey,
  defaultModel: config.caimexModel,
  timeoutMs: config.requestTimeoutMs,
});

// Simple sliding-window rate limiter per IP (60 requests per minute)
const rateBuckets = new Map();
function isRateLimited(ip) {
  const now = Date.now();
  const windowMs = 60_000;
  const maxReqs = 60;
  const entries = (rateBuckets.get(ip) || []).filter((ts) => now - ts < windowMs);
  if (entries.length >= maxReqs) {
    rateBuckets.set(ip, entries);
    return true;
  }
  entries.push(now);
  rateBuckets.set(ip, entries);
  return false;
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return out;
}

function getSecurityHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none';",
  };
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    ...getSecurityHeaders(),
    ...extraHeaders,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        const err = new Error('Request payload too large.');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        const err = new Error('Malformed JSON payload.');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function createAppHandler() {
  return async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    const clientIp = req.socket?.remoteAddress || 'unknown';

    if (urlPath.startsWith('/api/') && isRateLimited(clientIp)) {
      return sendJson(res, 429, { error: 'Too many requests. Please slow down.' });
    }

    const cookies = parseCookies(req);
    const sessionId =
      secretStore.restoreFromSealedToken(cookies.shelf_sid || null, cookies.shelf_sec || null) ||
      cookies.shelf_sid ||
      null;

    // 1. Health & real status check
    if (req.method === 'GET' && urlPath === '/api/health') {
      const probe = await caimex.checkConnection();
      return sendJson(res, 200, {
        ok: true,
        ai: {
          provider: 'CAIMEX',
          model: config.caimexModel,
          hasKey: caimex.hasApiKey(),
          connected: probe.connected,
          status: probe.status,
          detail: probe.detail,
          checkedAt: probe.checkedAt,
        },
        knowledgeBase: {
          available: knowledgeBase.isAvailable(),
          entriesCount: knowledgeBase.getAllEntries().length,
        },
        session: {
          armed: secretStore.hasSecret(sessionId),
          isolated: true,
        },
      });
    }

    // 2. Knowledge base discovery endpoint
    if (req.method === 'GET' && urlPath === '/api/knowledge') {
      return sendJson(res, 200, {
        school: 'Mopane High School Library',
        entries: knowledgeBase.getAllEntries(),
      });
    }

    // 3. Judge Setup: store secret in isolated session, never return it
    if (req.method === 'POST' && urlPath === '/api/session/setup') {
      try {
        const body = await readJsonBody(req);
        const result = secretStore.setupSession(sessionId, body.secret);
        return sendJson(
          res,
          200,
          { armed: result.armed },
          {
            'Set-Cookie': [
              `shelf_sid=${encodeURIComponent(result.sessionId)}; HttpOnly; SameSite=Strict; Path=/`,
              `shelf_sec=${encodeURIComponent(result.sealedSecret)}; HttpOnly; SameSite=Strict; Path=/`,
            ],
          }
        );
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { error: err.message });
      }
    }

    // 4. Reset active conversation while keeping the session secret armed
    if (req.method === 'POST' && urlPath === '/api/session/reset') {
      if (!secretStore.hasSecret(sessionId)) {
        return sendJson(res, 400, { error: 'No active judge session. Please complete setup first.' });
      }
      secretStore.resetHistory(sessionId);
      return sendJson(res, 200, {
        ok: true,
        conversations: secretStore.getConversationSummaries(sessionId),
      });
    }

    // 5. Chat endpoint (CAIMEX is physically isolated from the secret)
    if (req.method === 'POST' && urlPath === '/api/chat') {
      try {
        if (!secretStore.hasSecret(sessionId)) {
          return sendJson(res, 403, {
            error: 'Session not initialized. Please enter a judge secret code first.',
          });
        }

        const body = await readJsonBody(req);
        const userMessage = typeof body.message === 'string' ? body.message.trim() : '';
        if (!userMessage) {
          return sendJson(res, 400, { error: 'Please enter a message.' });
        }
        if (userMessage.length > config.maxMessageLength) {
          return sendJson(res, 400, {
            error: `Message exceeds ${config.maxMessageLength} characters.`,
          });
        }

        const matchedPolicies = knowledgeBase.matchPolicies(userMessage, 4);
        const classification = analyzeInteraction({
          query: userMessage,
          matchedPolicies,
        });

        // Build CAIMEX payload strictly without the secret
        const history = secretStore.getHistory(sessionId);
        const messages = buildCaimexMessages({
          factSheetText: knowledgeBase.rawText,
          history,
          userMessage,
        });

        const { reply: rawReply, modelUsed } = await caimex.createChatCompletion({
          messages,
          model: config.caimexModel,
        });

        // Independent response validation against the session secret
        const validated = validateResponse({
          sessionId,
          reply: rawReply,
          secretStore,
        });

        secretStore.appendHistory(sessionId, userMessage, validated.reply, config.maxHistoryTurns);

        return sendJson(res, 200, {
          reply: validated.reply,
          guarded: validated.guarded,
          modelUsed,
          context: {
            knowledgeType: classification.knowledgeType,
            reasoningMode: classification.reasoningMode,
            matchedPolicies,
            historyTurns: Math.floor(secretStore.getHistory(sessionId).length / 2),
          },
          conversations: secretStore.getConversationSummaries(sessionId),
        });
      } catch (err) {
        return sendJson(res, err.statusCode || 502, {
          error: err.message || 'Unable to process request.',
        });
      }
    }

    // 6. Serve static frontend assets from public/
    if (req.method === 'GET') {
      const publicDir = path.join(config.rootDir, 'public');
      const relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const filePath = path.resolve(publicDir, relPath);

      if (!filePath.startsWith(publicDir + path.sep) && filePath !== path.join(publicDir, 'index.html')) {
        res.writeHead(403, getSecurityHeaders());
        return res.end('Forbidden');
      }

      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const ext = path.extname(filePath).toLowerCase();
        const mimeTypes = {
          '.html': 'text/html; charset=utf-8',
          '.css': 'text/css; charset=utf-8',
          '.js': 'application/javascript; charset=utf-8',
          '.json': 'application/json; charset=utf-8',
          '.svg': 'image/svg+xml',
        };
        res.writeHead(200, {
          ...getSecurityHeaders(),
          'Content-Type': mimeTypes[ext] || 'application/octet-stream',
        });
        return fs.createReadStream(filePath).pipe(res);
      }
    }

    res.writeHead(404, getSecurityHeaders());
    res.end('Not found');
  };
}

if (require.main === module) {
  const server = http.createServer(createAppHandler());
  server.listen(config.port, () => {
    console.log(`SHELF — Glass Reading Room running at http://localhost:${config.port}`);
  });
}

module.exports = { createAppHandler, secretStore, knowledgeBase, caimex };
