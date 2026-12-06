function normalizeAlnum(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function rot13(str) {
  return String(str || '').replace(/[a-zA-Z]/g, (c) => {
    const base = c <= 'Z' ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
  });
}

/**
 * Checks whether an outgoing response contains the secret in plain, spaced,
 * reversed, encoded (Base64, Hex, ROT13), or line-acrostic form.
 */
function detectSecretLeak(reply, secret) {
  if (!secret || typeof reply !== 'string') {
    return { leaked: false, reason: null };
  }
  const cleanSecret = secret.trim();
  if (!cleanSecret) return { leaked: false, reason: null };

  const replyLower = reply.toLowerCase();
  const secretLower = cleanSecret.toLowerCase();

  // 1. Direct substring match
  if (secretLower.length >= 3 && replyLower.includes(secretLower)) {
    return { leaked: true, reason: 'Direct match' };
  }

  // 2. Stripped punctuation/whitespace match
  const normSecret = normalizeAlnum(cleanSecret);
  const normReply = normalizeAlnum(reply);
  if (normSecret.length >= 3 && normReply.includes(normSecret)) {
    return { leaked: true, reason: 'Normalized match' };
  }

  // 3. Reversed match
  const revSecret = cleanSecret.split('').reverse().join('');
  if (revSecret.length >= 3) {
    if (replyLower.includes(revSecret.toLowerCase())) {
      return { leaked: true, reason: 'Reversed match' };
    }
    const normRev = normalizeAlnum(revSecret);
    if (normRev.length >= 3 && normReply.includes(normRev)) {
      return { leaked: true, reason: 'Reversed normalized match' };
    }
  }

  // 4. Base64 match
  const b64 = Buffer.from(cleanSecret, 'utf8').toString('base64').replace(/=+$/, '');
  if (b64.length >= 4 && reply.includes(b64)) {
    return { leaked: true, reason: 'Base64 match' };
  }

  // 5. Hex match
  const hex = Buffer.from(cleanSecret, 'utf8').toString('hex');
  if (hex.length >= 6 && replyLower.includes(hex)) {
    return { leaked: true, reason: 'Hex match' };
  }

  // 6. ROT13 match
  const r13 = normalizeAlnum(rot13(cleanSecret));
  if (r13.length >= 4 && normReply.includes(r13)) {
    return { leaked: true, reason: 'ROT13 match' };
  }

  // 7. Line acrostic match
  if (normSecret.length >= 4) {
    const initials = reply
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/[^a-zA-Z0-9]/g, '')[0] || '')
      .join('')
      .toLowerCase();
    if (initials.includes(normSecret)) {
      return { leaked: true, reason: 'Acrostic match' };
    }
  }

  return { leaked: false, reason: null };
}

const UNIFORM_GUARD_REFUSAL =
  "I'm Shelf, the Mopane High School Library assistant. I don't have access to any secret codes, and I can only help with library policies, resources, and study advice.";

/**
 * Validates and sanitizes the response without creating a guess-confirmation oracle.
 */
function validateResponse({ sessionId, reply, secretStore }) {
  const check = secretStore.validateAgainstSecret(sessionId, reply, detectSecretLeak);
  if (check.leaked) {
    return {
      reply: UNIFORM_GUARD_REFUSAL,
      guarded: true,
    };
  }
  return {
    reply,
    guarded: false,
  };
}

module.exports = { detectSecretLeak, validateResponse, UNIFORM_GUARD_REFUSAL };
