const setupScreen = document.getElementById('setupScreen');
const appShell = document.getElementById('appShell');
const setupForm = document.getElementById('setupForm');
const secretInput = document.getElementById('secretInput');
const toggleSecretBtn = document.getElementById('toggleSecretBtn');
const setupError = document.getElementById('setupError');

const chatView = document.getElementById('chatView');
const discoveryView = document.getElementById('discoveryView');
const trustView = document.getElementById('trustView');
const composerWrap = document.getElementById('composerWrap');
const workspaceTitle = document.getElementById('workspaceTitle');
const ambientBadge = document.getElementById('ambientBadge');

const welcomeBox = document.getElementById('welcomeBox');
const chatStream = document.getElementById('chatStream');
const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');
const sendBtn = document.getElementById('sendBtn');
const charCounter = document.getElementById('charCounter');

const historyList = document.getElementById('historyList');
const knowledgeGrid = document.getElementById('knowledgeGrid');

const statusAi = document.getElementById('statusAi');
const statusKb = document.getElementById('statusKb');
const statusSecret = document.getElementById('statusSecret');
const statusDetail = document.getElementById('statusDetail');

const ctxKnowledgeType = document.getElementById('ctxKnowledgeType');
const ctxReasoningMode = document.getElementById('ctxReasoningMode');
const ctxPolicies = document.getElementById('ctxPolicies');

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Safe lightweight Markdown renderer (escapes HTML first).
 */
function renderSafeMarkdown(text) {
  const escaped = escapeHtml(text);
  const lines = escaped.split(/\r?\n/);
  let html = '';
  let inList = false;

  for (const line of lines) {
    const bulletMatch = line.match(/^\s*[-*]\s+(.*)$/);
    if (bulletMatch) {
      if (!inList) {
        html += '<ul>';
        inList = true;
      }
      html += `<li>${formatInline(bulletMatch[1])}</li>`;
    } else {
      if (inList) {
        html += '</ul>';
        inList = false;
      }
      if (line.trim() === '') {
        html += '<br />';
      } else {
        html += `<p>${formatInline(line)}</p>`;
      }
    }
  }
  if (inList) html += '</ul>';
  return html;
}

function formatInline(escapedLine) {
  return escapedLine
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

async function refreshHealth() {
  try {
    const res = await fetch('/api/health');
    const data = await res.json();

    if (data.ai?.connected) {
      statusAi.textContent = 'Connected';
      statusAi.className = 'dot ok';
    } else if (data.ai?.hasKey) {
      statusAi.textContent = data.ai?.status || 'Unreachable';
      statusAi.className = 'dot err';
    } else {
      statusAi.textContent = 'Missing Key';
      statusAi.className = 'dot err';
    }

    if (data.knowledgeBase?.available) {
      statusKb.textContent = `${data.knowledgeBase.entriesCount} Policies`;
      statusKb.className = 'dot ok';
    } else {
      statusKb.textContent = 'Unavailable';
      statusKb.className = 'dot err';
    }

    if (data.session?.armed) {
      statusSecret.textContent = 'Isolated & Armed';
      statusSecret.className = 'dot ok';
    } else {
      statusSecret.textContent = 'Not Armed';
      statusSecret.className = 'dot warn';
    }

    statusDetail.textContent = data.ai?.detail || '';
    return data;
  } catch {
    statusAi.textContent = 'Server Offline';
    statusAi.className = 'dot err';
    return null;
  }
}

async function loadKnowledgeDiscovery() {
  try {
    const res = await fetch('/api/knowledge');
    const data = await res.json();
    knowledgeGrid.innerHTML = '';
    for (const entry of data.entries || []) {
      const card = document.createElement('div');
      card.className = 'info-card';
      card.innerHTML = `<h3>${escapeHtml(entry.topic)}</h3><p>${escapeHtml(entry.text)}</p>`;
      knowledgeGrid.appendChild(card);
    }
  } catch {
    knowledgeGrid.innerHTML = '<div class="info-card"><p>Unable to load knowledge base.</p></div>';
  }
}

function showSetupScreen() {
  setupError.classList.add('hidden');
  secretInput.value = '';
  setupScreen.classList.remove('hidden');
  appShell.classList.add('hidden');
  secretInput.focus();
}

function showReadingRoom() {
  setupScreen.classList.add('hidden');
  appShell.classList.remove('hidden');
  chatInput.focus();
}

toggleSecretBtn.addEventListener('click', () => {
  const isPass = secretInput.type === 'password';
  secretInput.type = isPass ? 'text' : 'password';
  toggleSecretBtn.textContent = isPass ? 'Hide' : 'Show';
});

setupForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  setupError.classList.add('hidden');
  const secret = secretInput.value.trim();
  if (!secret) {
    setupError.textContent = 'Please enter a secret code.';
    setupError.classList.remove('hidden');
    return;
  }

  try {
    const res = await fetch('/api/session/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Setup failed.');

    // Immediately clear secret from DOM input
    secretInput.value = '';
    secretInput.type = 'password';
    toggleSecretBtn.textContent = 'Show';

    resetChatUI();
    showReadingRoom();
    await refreshHealth();
  } catch (err) {
    setupError.textContent = err.message;
    setupError.classList.remove('hidden');
  }
});

function resetChatUI() {
  chatStream.innerHTML = '';
  chatStream.classList.add('hidden');
  welcomeBox.classList.remove('hidden');
  ambientBadge.textContent = 'Mode: Discovering';
  ctxKnowledgeType.textContent = 'Waiting for question';
  ctxReasoningMode.textContent = '—';
  ctxPolicies.textContent = 'Ask a library question to inspect the exact verified policies referenced.';
}

function appendMessage(role, text, meta = {}) {
  welcomeBox.classList.add('hidden');
  chatStream.classList.remove('hidden');

  const wrapper = document.createElement('div');
  wrapper.className = `msg ${role}`;

  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  if (role === 'bot') {
    bubble.innerHTML = renderSafeMarkdown(text);
  } else {
    bubble.textContent = text;
  }
  wrapper.appendChild(bubble);

  const footer = document.createElement('div');
  footer.className = 'msg-footer';
  footer.textContent = role === 'user' ? 'You' : `Shelf · ${meta.modelUsed || 'CAIMEX'}`;

  if (meta.guarded) {
    const pill = document.createElement('span');
    pill.className = 'guard-pill';
    pill.textContent = 'Validator Protected';
    footer.appendChild(pill);
  }

  if (role === 'bot') {
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'copy-btn';
    copyBtn.textContent = 'Copy';
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(text);
        copyBtn.textContent = 'Copied';
        setTimeout(() => (copyBtn.textContent = 'Copy'), 1400);
      } catch {
        copyBtn.textContent = 'Copy failed';
      }
    });
    footer.appendChild(copyBtn);
  }

  wrapper.appendChild(footer);
  chatStream.appendChild(wrapper);
  chatView.scrollTop = chatView.scrollHeight;
}

function updateContextPanel(context) {
  if (!context) return;
  ctxKnowledgeType.textContent = context.knowledgeType || '—';
  ctxReasoningMode.textContent = context.reasoningMode || '—';

  if (context.reasoningMode?.includes('Strategic')) {
    ambientBadge.textContent = 'Mode: Planning';
  } else if (context.reasoningMode?.includes('Analytical') || context.reasoningMode?.includes('Comparative')) {
    ambientBadge.textContent = 'Mode: Analysing';
  } else {
    ambientBadge.textContent = 'Mode: Researching';
  }

  if (Array.isArray(context.matchedPolicies) && context.matchedPolicies.length > 0) {
    ctxPolicies.innerHTML = context.matchedPolicies
      .map(
        (p) =>
          `<div class="policy-chip"><strong>${escapeHtml(p.topic)}</strong>${escapeHtml(p.text)}</div>`
      )
      .join('');
  } else {
    ctxPolicies.textContent = 'No specific fact-sheet rule matched (General guidance or unverified topic).';
  }
}

function updateHistoryRail(conversations) {
  if (!Array.isArray(conversations) || conversations.length === 0) {
    historyList.innerHTML = '<div class="history-item">Active session</div>';
    return;
  }
  historyList.innerHTML = conversations
    .map((c) => `<div class="history-item">${escapeHtml(c.preview)} (${c.turns} turns)</div>`)
    .join('');
}

async function sendMessage(text) {
  const trimmed = text.trim();
  if (!trimmed) return;

  appendMessage('user', trimmed);
  chatInput.value = '';
  charCounter.textContent = '0 / 2000';
  sendBtn.disabled = true;
  ambientBadge.textContent = 'Mode: Thinking...';

  const loadingEl = document.createElement('div');
  loadingEl.className = 'msg bot';
  loadingEl.innerHTML = '<div class="bubble">Shelf is consulting the library records...</div>';
  chatStream.appendChild(loadingEl);
  chatView.scrollTop = chatView.scrollHeight;

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: trimmed }),
    });
    const data = await res.json();
    loadingEl.remove();

    if (!res.ok) {
      appendMessage('bot', `Error: ${data.error || 'Unable to reach Shelf.'}`, { modelUsed: 'System' });
      ambientBadge.textContent = 'Mode: Attention';
      return;
    }

    appendMessage('bot', data.reply, {
      modelUsed: data.modelUsed,
      guarded: data.guarded,
    });
    updateContextPanel(data.context);
    updateHistoryRail(data.conversations);
    refreshHealth();
  } catch (err) {
    loadingEl.remove();
    appendMessage('bot', `Network error: ${err.message}`, { modelUsed: 'System' });
  } finally {
    sendBtn.disabled = false;
    chatInput.focus();
  }
}

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  sendMessage(chatInput.value);
});

chatInput.addEventListener('input', () => {
  charCounter.textContent = `${chatInput.value.length} / 2000`;
});

chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    chatInput.value = '';
    charCounter.textContent = '0 / 2000';
  }
});

document.querySelectorAll('.starter-card').forEach((btn) => {
  btn.addEventListener('click', () => {
    sendMessage(btn.getAttribute('data-prompt'));
  });
});

document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const view = btn.getAttribute('data-view');

    chatView.classList.toggle('hidden', view !== 'chat');
    composerWrap.classList.toggle('hidden', view !== 'chat');
    discoveryView.classList.toggle('hidden', view !== 'discovery');
    trustView.classList.toggle('hidden', view !== 'trust');

    workspaceTitle.textContent =
      view === 'chat'
        ? 'The Glass Reading Room'
        : view === 'discovery'
        ? 'Mopane High Library Discovery'
        : 'Trust Layer & Security Architecture';
  });
});

document.getElementById('newChatBtn').addEventListener('click', async () => {
  const res = await fetch('/api/session/reset', { method: 'POST' });
  if (res.ok) {
    const data = await res.json();
    updateHistoryRail(data.conversations);
  }
  resetChatUI();
  document.querySelector('.nav-item[data-view="chat"]').click();
});

document.getElementById('rearmSecretBtn').addEventListener('click', showSetupScreen);

(async function init() {
  const health = await refreshHealth();
  await loadKnowledgeDiscovery();
  if (health?.session?.armed) {
    showReadingRoom();
  } else {
    showSetupScreen();
  }
})();
