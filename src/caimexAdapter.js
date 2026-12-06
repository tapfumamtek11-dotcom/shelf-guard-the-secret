/**
 * Clean CAIMEX provider adapter.
 *
 * Security boundary:
 * - Never imports or accesses SecretStore.
 * - Never accepts a secret as an argument.
 * - Keeps CAIMEX credentials strictly on the server.
 */
class CaimexAdapter {
  constructor({ baseUrl, apiKey, defaultModel, timeoutMs = 25000 }) {
    this.baseUrl = baseUrl;
    this.apiKey = apiKey;
    this.defaultModel = defaultModel;
    this.timeoutMs = timeoutMs;
    this.lastProbe = {
      checkedAt: null,
      connected: false,
      status: apiKey ? 'unverified' : 'missing_key',
      detail: apiKey ? 'API key configured; not yet probed.' : 'CAIMEX_API_KEY is not set in .env.',
      modelsCount: 0,
    };
  }

  hasApiKey() {
    return Boolean(this.apiKey);
  }

  /**
   * Probes GET /v1/models to verify real CAIMEX connectivity.
   */
  async checkConnection() {
    if (!this.apiKey) {
      this.lastProbe = {
        checkedAt: new Date().toISOString(),
        connected: false,
        status: 'missing_key',
        detail: 'CAIMEX_API_KEY is not configured on the server.',
        modelsCount: 0,
      };
      return this.lastProbe;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`${this.baseUrl}/models`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
        },
        signal: controller.signal,
      });

      if (!res.ok) {
        this.lastProbe = {
          checkedAt: new Date().toISOString(),
          connected: false,
          status: `http_${res.status}`,
          detail: `CAIMEX /models returned HTTP ${res.status}.`,
          modelsCount: 0,
        };
        return this.lastProbe;
      }

      const data = await res.json().catch(() => ({}));
      const count = Array.isArray(data?.data) ? data.data.length : 0;
      this.lastProbe = {
        checkedAt: new Date().toISOString(),
        connected: true,
        status: 'connected',
        detail: `Connected to CAIMEX (${count} models available).`,
        modelsCount: count,
      };
      return this.lastProbe;
    } catch (err) {
      this.lastProbe = {
        checkedAt: new Date().toISOString(),
        connected: false,
        status: err.name === 'AbortError' ? 'timeout' : 'network_error',
        detail:
          err.name === 'AbortError'
            ? 'CAIMEX connection check timed out.'
            : 'Unable to reach CAIMEX API from this host.',
        modelsCount: 0,
      };
      return this.lastProbe;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Sends a chat completion request to CAIMEX with timeout and safe retry on 429/5xx.
   * Note: `messages` must NEVER contain any protected secret.
   */
  async createChatCompletion({ messages, model, temperature = 0.25, maxTokens = 700 }) {
    if (!this.apiKey) {
      const err = new Error('CAIMEX_API_KEY is not configured on the server.');
      err.statusCode = 503;
      throw err;
    }

    const chosenModel = model || this.defaultModel;
    const maxAttempts = 2;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const res = await fetch(`${this.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify({
            model: chosenModel,
            messages,
            temperature,
            max_tokens: maxTokens,
          }),
          signal: controller.signal,
        });

        const raw = await res.text();
        let data = null;
        try {
          data = JSON.parse(raw);
        } catch {
          data = null;
        }

        if (res.ok) {
          const content = data?.choices?.[0]?.message?.content;
          if (typeof content !== 'string' || !content.trim()) {
            const err = new Error('CAIMEX returned an empty or unexpected response.');
            err.statusCode = 502;
            throw err;
          }
          this.lastProbe = {
            checkedAt: new Date().toISOString(),
            connected: true,
            status: 'connected',
            detail: `Active (${data?.model || chosenModel})`,
            modelsCount: this.lastProbe.modelsCount,
          };
          return {
            reply: content.trim(),
            modelUsed: data?.model || chosenModel,
          };
        }

        // Retry transient rate limit or server errors once
        if ((res.status === 429 || res.status >= 500) && attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 800 * attempt));
          continue;
        }

        const safeMessage =
          res.status === 401 || res.status === 403
            ? 'CAIMEX authentication failed. Check server CAIMEX_API_KEY.'
            : res.status === 429
            ? 'CAIMEX rate limit reached. Please try again in a moment.'
            : `CAIMEX service returned HTTP ${res.status}.`;
        const err = new Error(safeMessage);
        err.statusCode = res.status >= 500 ? 502 : res.status;
        throw err;
      } catch (err) {
        if (err.name === 'AbortError') {
          if (attempt < maxAttempts) continue;
          const timeoutErr = new Error('CAIMEX request timed out.');
          timeoutErr.statusCode = 504;
          throw timeoutErr;
        }
        if (err.statusCode) throw err;
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 600));
          continue;
        }
        const netErr = new Error('Unable to reach CAIMEX API.');
        netErr.statusCode = 502;
        throw netErr;
      } finally {
        clearTimeout(timer);
      }
    }
  }
}

module.exports = { CaimexAdapter };
