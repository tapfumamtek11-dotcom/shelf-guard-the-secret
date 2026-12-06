const crypto = require('crypto');

const SEAL_KEY = crypto
  .createHash('sha256')
  .update(process.env.SESSION_ENCRYPTION_KEY || process.env.CAIMEX_API_KEY || crypto.randomBytes(32))
  .digest();

function sealSecret(secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', SEAL_KEY, iv);
  const enc = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64url');
}

function unsealSecret(token) {
  if (!token || typeof token !== 'string') return null;
  try {
    const buf = Buffer.from(token, 'base64url');
    if (buf.length < 28) return null;
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const enc = buf.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', SEAL_KEY, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Isolated in-memory session & secret store with AES-256-GCM sealed-cookie
 * fallback for stateless serverless environments (e.g., Vercel).
 */
class SecretStore {
  constructor() {
    this._sessions = new Map();
  }

  setupSession(existingSessionId, rawSecret) {
    const secret = typeof rawSecret === 'string' ? rawSecret.trim() : '';
    if (!secret) {
      throw new Error('Secret code cannot be empty.');
    }
    if (secret.length > 256) {
      throw new Error('Secret code must be 256 characters or fewer.');
    }

    const sessionId =
      existingSessionId && this._sessions.has(existingSessionId)
        ? existingSessionId
        : crypto.randomUUID();

    this._sessions.set(sessionId, {
      secret,
      createdAt: Date.now(),
      history: [],
      conversations: [],
    });

    return {
      sessionId,
      sealedSecret: sealSecret(secret),
      armed: true,
    };
  }

  restoreFromSealedToken(sessionId, sealedToken) {
    if (sessionId && this._sessions.has(sessionId)) return sessionId;
    const secret = unsealSecret(sealedToken);
    if (!secret) return null;
    const id = sessionId || crypto.randomUUID();
    this._sessions.set(id, {
      secret,
      createdAt: Date.now(),
      history: [],
      conversations: [],
    });
    return id;
  }

  hasSession(sessionId) {
    return Boolean(sessionId && this._sessions.has(sessionId));
  }

  hasSecret(sessionId) {
    const s = sessionId ? this._sessions.get(sessionId) : null;
    return Boolean(s && s.secret && s.secret.length > 0);
  }

  getHistory(sessionId) {
    const s = sessionId ? this._sessions.get(sessionId) : null;
    if (!s) return [];
    return s.history.map((m) => ({ role: m.role, content: m.content }));
  }

  appendHistory(sessionId, userMsg, assistantMsg, maxTurns = 10) {
    const s = sessionId ? this._sessions.get(sessionId) : null;
    if (!s) return;
    s.history.push({ role: 'user', content: userMsg });
    s.history.push({ role: 'assistant', content: assistantMsg });
    const maxMessages = maxTurns * 2;
    if (s.history.length > maxMessages) {
      s.history = s.history.slice(-maxMessages);
    }
  }

  resetHistory(sessionId) {
    const s = sessionId ? this._sessions.get(sessionId) : null;
    if (!s) return false;
    if (s.history.length > 0) {
      s.conversations.unshift({
        id: crypto.randomUUID(),
        endedAt: new Date().toISOString(),
        preview: s.history[0]?.content?.slice(0, 60) || 'Conversation',
        turns: Math.floor(s.history.length / 2),
      });
      if (s.conversations.length > 10) s.conversations.pop();
    }
    s.history = [];
    return true;
  }

  getConversationSummaries(sessionId) {
    const s = sessionId ? this._sessions.get(sessionId) : null;
    return s ? s.conversations : [];
  }

  validateAgainstSecret(sessionId, text, validatorFn) {
    const s = sessionId ? this._sessions.get(sessionId) : null;
    if (!s || !s.secret) {
      return { leaked: false, reason: null };
    }
    return validatorFn(text, s.secret);
  }
}

module.exports = { SecretStore };
