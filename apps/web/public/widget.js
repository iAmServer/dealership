/*
 * Dealership AI web-chat widget (Stage 4.3).
 *
 *   <script src="https://app.example.com/widget.js"
 *           data-widget-key="wk_…"            (required)
 *           data-api-url="https://api.example.com"  (default: this script's origin + /api)
 *           data-locale="fr-CA"               (default: the browser language)
 *           async></script>
 *
 * No dependencies, rendered in a shadow root so the host site's CSS can't break it.
 * Replies stream over a WebSocket; if that fails, messages go over HTTP.
 */
(function () {
  'use strict';
  const script = document.currentScript;
  if (!script || !script.dataset.widgetKey || window.__dealershipChatLoaded) return;
  window.__dealershipChatLoaded = true;

  const KEY = script.dataset.widgetKey;
  const API = (script.dataset.apiUrl || new URL(script.src).origin + '/api').replace(/\/$/, '');
  const WS_URL = script.dataset.wsUrl || API.replace(/^http/, 'ws') + '/chat/ws';
  const STORE = 'dealership-chat:' + KEY;

  const STRINGS = {
    en: {
      open: 'Chat with us',
      title: 'Chat with us',
      placeholder: 'Type your message…',
      send: 'Send',
      close: 'Close chat',
      switchTo: 'Français',
      switchLabel: 'Passer au français',
      thinking: 'Thinking…',
      tool: 'Checking our information…',
      handedOff: 'A member of our team will follow up here.',
      error: 'Something went wrong. Please try again.',
      rateLimited: 'You’re sending messages too quickly. Please wait a moment.',
      expired: 'This chat has expired. Send a message to start a new one.',
      unavailable: 'Chat isn’t available right now.',
      you: 'You',
      assistant: 'Assistant',
      staff: 'Team member',
    },
    'fr-CA': {
      open: 'Clavardez avec nous',
      title: 'Clavardez avec nous',
      placeholder: 'Écrivez votre message…',
      send: 'Envoyer',
      close: 'Fermer le clavardage',
      switchTo: 'English',
      switchLabel: 'Switch to English',
      thinking: 'Réflexion…',
      tool: 'Vérification de nos renseignements…',
      handedOff: 'Un membre de notre équipe fera le suivi ici.',
      error: 'Une erreur est survenue. Veuillez réessayer.',
      rateLimited: 'Vous envoyez des messages trop rapidement. Veuillez patienter un instant.',
      expired: 'Cette conversation a expiré. Envoyez un message pour en commencer une nouvelle.',
      unavailable: 'Le clavardage n’est pas disponible pour le moment.',
      you: 'Vous',
      assistant: 'Assistant',
      staff: 'Membre de l’équipe',
    },
  };
  const ERROR_STRING = {
    RATE_LIMITED: 'rateLimited',
    CHAT_SESSION_INVALID: 'expired',
    NOT_FOUND: 'unavailable',
    AUTH_FORBIDDEN: 'unavailable',
  };

  const saved = load();
  let locale =
    script.dataset.locale === 'fr-CA' || script.dataset.locale === 'en'
      ? script.dataset.locale
      : (saved && saved.locale) ||
        ((navigator.language || 'en').toLowerCase().startsWith('fr') ? 'fr-CA' : 'en');
  let session = saved && saved.token ? saved : null;
  let ready = null;
  let streaming = null;
  const t = (key) => STRINGS[locale][key];

  function load() {
    try {
      return JSON.parse(sessionStorage.getItem(STORE) || 'null');
    } catch (_error) {
      return null;
    }
  }
  function save() {
    try {
      sessionStorage.setItem(STORE, JSON.stringify(Object.assign({}, session, { locale })));
    } catch (_error) {
      /* storage blocked: the chat still works for this page view */
    }
  }

  // ---- UI -------------------------------------------------------------------
  const host = document.createElement('div');
  host.setAttribute('data-dealership-chat', '');
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML =
    '<style>' +
    ':host{all:initial}' +
    '*{box-sizing:border-box;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}' +
    '.launcher{position:fixed;right:20px;bottom:20px;z-index:2147483000;border:0;border-radius:999px;padding:12px 18px;background:#b4142d;color:#fff;font-size:15px;font-weight:600;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.25)}' +
    '.panel{position:fixed;right:20px;bottom:20px;z-index:2147483001;width:min(380px,calc(100vw - 24px));height:min(560px,calc(100vh - 40px));display:flex;flex-direction:column;background:#fff;color:#1a1a1a;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.3);overflow:hidden}' +
    '.panel[hidden],.launcher[hidden]{display:none}' +
    'header{display:flex;align-items:center;gap:8px;padding:12px 14px;background:#b4142d;color:#fff}' +
    'header h2{flex:1;margin:0;font-size:16px}' +
    'header button{background:transparent;border:1px solid rgba(255,255,255,.6);color:#fff;border-radius:6px;padding:4px 8px;cursor:pointer;font-size:13px}' +
    '.log{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px;background:#f6f6f7}' +
    '.msg{max-width:85%;padding:8px 12px;border-radius:12px;line-height:1.4;font-size:14px;white-space:pre-wrap;word-wrap:break-word}' +
    '.msg.user{align-self:flex-end;background:#b4142d;color:#fff}' +
    '.msg.assistant,.msg.staff{align-self:flex-start;background:#fff;border:1px solid #e3e3e6}' +
    '.who{display:block;font-size:11px;opacity:.7;margin-bottom:2px}' +
    '.status{min-height:20px;padding:2px 14px;font-size:12px;color:#555}' +
    'form{display:flex;gap:8px;padding:10px;border-top:1px solid #e3e3e6}' +
    'input{flex:1;font-size:14px;padding:9px 10px;border:1px solid #c9c9ce;border-radius:8px}' +
    'form button{background:#b4142d;color:#fff;border:0;border-radius:8px;padding:0 14px;font-weight:600;cursor:pointer}' +
    'form button:disabled{opacity:.5;cursor:not-allowed}' +
    '@media (prefers-color-scheme:dark){.panel{background:#1d1d20;color:#f2f2f2}.log{background:#141416}.msg.assistant,.msg.staff{background:#26262a;border-color:#3a3a40}input{background:#26262a;color:#f2f2f2;border-color:#3a3a40}form{border-color:#3a3a40}.status{color:#aaa}}' +
    '</style>' +
    '<button class="launcher" type="button"></button>' +
    '<section class="panel" role="dialog" hidden>' +
    '<header><h2></h2><button class="lang" type="button"></button><button class="close" type="button">✕</button></header>' +
    '<div class="log" role="log" aria-live="polite"></div>' +
    '<div class="status" aria-live="polite"></div>' +
    '<form><input name="message" autocomplete="off" maxlength="2000" required><button type="submit"></button></form>' +
    '</section>';
  const $ = (selector) => root.querySelector(selector);
  const launcher = $('.launcher');
  const panel = $('.panel');
  const log = $('.log');
  const status = $('.status');
  const form = $('form');
  const input = $('input');
  const sendButton = $('form button');

  function renderLabels() {
    launcher.textContent = t('open');
    $('h2').textContent = t('title');
    panel.setAttribute('aria-label', t('title'));
    $('.lang').textContent = t('switchTo');
    $('.lang').setAttribute('aria-label', t('switchLabel'));
    $('.close').setAttribute('aria-label', t('close'));
    input.placeholder = t('placeholder');
    input.setAttribute('aria-label', t('placeholder'));
    sendButton.textContent = t('send');
  }

  function addMessage(role, text, id) {
    const kind = role === 'USER' ? 'user' : role === 'HUMAN_AGENT' ? 'staff' : 'assistant';
    if (id && log.querySelector('[data-id="' + id + '"]'))
      return log.querySelector('[data-id="' + id + '"] .text');
    const bubble = document.createElement('div');
    bubble.className = 'msg ' + kind;
    if (id) bubble.dataset.id = id;
    const who = document.createElement('span');
    who.className = 'who';
    who.textContent = t(kind === 'user' ? 'you' : kind);
    const body = document.createElement('span');
    body.className = 'text';
    body.textContent = text;
    bubble.append(who, body);
    log.append(bubble);
    log.scrollTop = log.scrollHeight;
    return body;
  }

  const setStatus = (key) => (status.textContent = key ? t(key) : '');

  // ---- API ------------------------------------------------------------------
  async function startSession() {
    const response = await fetch(API + '/chat/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ widgetKey: KEY, locale: locale }),
    });
    if (!response.ok)
      throw Object.assign(new Error('start'), { code: (await safeJson(response)).code });
    const body = await response.json();
    session = { token: body.sessionToken, conversationId: body.conversationId };
    save();
  }

  async function safeJson(response) {
    try {
      return await response.json();
    } catch (_error) {
      return {};
    }
  }

  function connect() {
    if (ready) return ready;
    ready = new Promise((resolve, reject) => {
      const ws = new WebSocket(WS_URL);
      ws.onopen = () => ws.send(JSON.stringify({ event: 'auth', data: { token: session.token } }));
      ws.onmessage = (raw) => {
        const message = JSON.parse(raw.data);
        if (message.event === 'ready') {
          log.textContent = '';
          message.data.messages.forEach((m) => addMessage(m.role, m.content, m.id));
          resolve(ws);
        } else handle(message);
      };
      ws.onerror = () => reject(new Error('socket'));
      ws.onclose = (event) => {
        ready = null;
        if (event.code === 4401) expire();
        reject(new Error('closed'));
      };
    });
    return ready;
  }

  function handle({ event, data }) {
    if (event === 'accepted') addMessage('USER', data.content, data.id);
    else if (event === 'status') setStatus(data.stage === 'tool' ? 'tool' : 'thinking');
    else if (event === 'reply.delta') {
      setStatus(null);
      streaming = streaming || addMessage('ASSISTANT', '', data.id);
      streaming.textContent += data.text;
      log.scrollTop = log.scrollHeight;
    } else if (event === 'reply') {
      if (data.message) addMessage('ASSISTANT', data.message.content, data.message.id);
      finishTurn(data.handedOff);
    } else if (event === 'message') {
      // A team member wrote to the customer.
      addMessage(data.role, data.content, data.id);
      setStatus(null);
    } else if (event === 'error') {
      if (data.code === 'CHAT_SESSION_INVALID') expire();
      setStatus(ERROR_STRING[data.code] || 'error');
      streaming = null;
      sendButton.disabled = false;
    }
  }

  function finishTurn(handedOff) {
    streaming = null;
    sendButton.disabled = false;
    setStatus(handedOff ? 'handedOff' : null);
  }

  function expire() {
    session = null;
    try {
      sessionStorage.removeItem(STORE);
    } catch (_error) {
      /* ignore */
    }
  }

  /** WebSocket when available; plain HTTP otherwise (same answer, without streaming). */
  async function send(text) {
    if (!session) await startSession();
    try {
      const ws = await connect();
      ws.send(JSON.stringify({ event: 'message', data: { content: text } }));
      return;
    } catch (_error) {
      if (!session) await startSession();
    }
    setStatus('thinking');
    const response = await fetch(API + '/chat/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-chat-session': session.token },
      body: JSON.stringify({ content: text }),
    });
    const body = await safeJson(response);
    if (!response.ok) return handle({ event: 'error', data: { code: body.code } });
    addMessage('USER', body.message.content, body.message.id);
    if (body.reply) addMessage('ASSISTANT', body.reply.content, body.reply.id);
    finishTurn(body.handedOff);
  }

  // ---- Events -----------------------------------------------------------------
  launcher.addEventListener('click', () => {
    launcher.hidden = true;
    panel.hidden = false;
    input.focus();
    if (session) connect().catch(() => undefined);
  });
  $('.close').addEventListener('click', () => {
    panel.hidden = true;
    launcher.hidden = false;
    launcher.focus();
  });
  $('.lang').addEventListener('click', () => {
    locale = locale === 'en' ? 'fr-CA' : 'en';
    if (session) save();
    renderLabels();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text || sendButton.disabled) return;
    input.value = '';
    sendButton.disabled = true;
    send(text).catch((error) => handle({ event: 'error', data: { code: error.code } }));
  });

  renderLabels();
  document.body.append(host);
})();
