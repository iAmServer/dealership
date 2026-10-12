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
      rateLimited: "You're sending messages too quickly. Please wait a moment.",
      expired: 'This chat has expired. Send a message to start a new one.',
      unavailable: "Chat isn't available right now.",
      you: 'You',
      assistant: 'Assistant',
      staff: 'Team member',
      callUs: 'Call us',
      contactUs: 'Contact us',
      choose: 'How would you like to reach us?',
      callNumber: 'Call {number}',
      closeChoices: 'Close',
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
      unavailable: "Le clavardage n'est pas disponible pour le moment.",
      you: 'Vous',
      assistant: 'Assistant',
      staff: "Membre de l'équipe",
      callUs: 'Appelez-nous',
      contactUs: 'Contactez-nous',
      choose: 'Comment souhaitez-vous nous joindre?',
      callNumber: 'Appeler le {number}',
      closeChoices: 'Fermer',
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
  /** From the dealership's settings (GET /chat/widget-config); chat-only until it loads. */
  let config = { mode: 'CHAT', callNumber: null, color: '#b4142d', position: 'RIGHT' };
  const t = (key, values) =>
    STRINGS[locale][key].replace(/\{(\w+)\}/g, (_match, name) => (values || {})[name] || '');
  /** +15065550100 → (506) 555-0100. */
  const displayNumber = (number) => number.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3');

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
    ':host{all:initial;--brand:#b4142d}' +
    '*{box-sizing:border-box;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}' +
    '.launcher{position:fixed;right:20px;bottom:20px;z-index:2147483000;border:0;border-radius:999px;padding:12px 18px;background:var(--brand);color:#fff;font-size:15px;font-weight:600;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.25)}' +
    '.panel{position:fixed;right:20px;bottom:20px;z-index:2147483001;width:min(380px,calc(100vw - 24px));height:min(560px,calc(100vh - 40px));display:flex;flex-direction:column;background:#fff;color:#1a1a1a;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.3);overflow:hidden}' +
    '.panel[hidden],.launcher[hidden]{display:none}' +
    'header{display:flex;align-items:center;gap:8px;padding:12px 14px;background:var(--brand);color:#fff}' +
    'header h2{flex:1;margin:0;font-size:16px}' +
    'header button,header a{background:transparent;border:1px solid rgba(255,255,255,.6);color:#fff;border-radius:6px;padding:4px 8px;cursor:pointer;font-size:13px;text-decoration:none}' +
    'header a[hidden]{display:none}' +
    '.choices{position:fixed;right:20px;bottom:76px;z-index:2147483001;display:flex;flex-direction:column;gap:8px;padding:12px;background:#fff;color:#1a1a1a;border-radius:12px;box-shadow:0 6px 20px rgba(0,0,0,.25);min-width:220px}' +
    '.choices[hidden]{display:none}' +
    '.choices p{margin:0 0 4px;font-size:14px;font-weight:600}' +
    '.choices button,.choices a{display:block;text-align:center;border:0;border-radius:8px;padding:10px 12px;font-size:14px;font-weight:600;cursor:pointer;text-decoration:none;background:var(--brand);color:#fff}' +
    '.choices a{background:#fff;color:var(--brand);border:2px solid var(--brand)}' +
    ':host(.left) .launcher,:host(.left) .panel,:host(.left) .choices{right:auto;left:20px}' +
    '@media (prefers-color-scheme:dark){.choices{background:#1d1d20;color:#f2f2f2}.choices a{background:#1d1d20}}' +
    '.log{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px;background:#f6f6f7}' +
    '.msg{max-width:85%;padding:8px 12px;border-radius:12px;line-height:1.4;font-size:14px;white-space:pre-wrap;word-wrap:break-word}' +
    '.msg.user{align-self:flex-end;background:var(--brand);color:#fff}' +
    '.msg.assistant,.msg.staff{align-self:flex-start;background:#fff;border:1px solid #e3e3e6}' +
    '.who{display:block;font-size:11px;opacity:.7;margin-bottom:2px}' +
    '.status{min-height:20px;padding:2px 14px;font-size:12px;color:#555}' +
    '.msg table{border-collapse:collapse;margin:4px 0;font-size:13px;white-space:normal}' +
    '.msg th,.msg td{border:1px solid #d5d5da;padding:3px 6px;text-align:left}' +
    '.msg ul{margin:4px 0;padding-left:18px;white-space:normal}' +
    'form{display:flex;gap:8px;padding:10px;border-top:1px solid #e3e3e6}' +
    'input{flex:1;font-size:14px;padding:9px 10px;border:1px solid #c9c9ce;border-radius:8px}' +
    'form button{background:var(--brand);color:#fff;border:0;border-radius:8px;padding:0 14px;font-weight:600;cursor:pointer}' +
    'form button:disabled{opacity:.5;cursor:not-allowed}' +
    '@media (prefers-color-scheme:dark){.panel{background:#1d1d20;color:#f2f2f2}.log{background:#141416}.msg.assistant,.msg.staff{background:#26262a;border-color:#3a3a40}input{background:#26262a;color:#f2f2f2;border-color:#3a3a40}form{border-color:#3a3a40}.status{color:#aaa}}' +
    '</style>' +
    '<button class="launcher" type="button"></button>' +
    '<div class="choices" role="dialog" hidden><p></p><button class="choose-chat" type="button"></button><a class="choose-call"></a></div>' +
    '<section class="panel" role="dialog" hidden>' +
    '<header><h2></h2><a class="call" hidden></a><button class="lang" type="button"></button><button class="close" type="button">✕</button></header>' +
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
  const choices = $('.choices');
  const callLink = $('.call');
  const chooseCall = $('.choose-call');

  const LAUNCHER_LABEL = { CHAT: 'open', CALL: 'callUs', ASK: 'contactUs' };

  function renderLabels() {
    launcher.textContent = t(LAUNCHER_LABEL[config.mode]);
    $('.choices p').textContent = t('choose');
    choices.setAttribute('aria-label', t('contactUs'));
    $('.choose-chat').textContent = t('open');
    if (config.callNumber) {
      const label = t('callNumber', { number: displayNumber(config.callNumber) });
      chooseCall.textContent = label;
      callLink.textContent = t('callUs');
      callLink.setAttribute('aria-label', label);
    }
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
    if (kind === 'user') body.textContent = text;
    else renderRich(body, text);
    bubble.append(who, body);
    log.append(bubble);
    log.scrollTop = log.scrollHeight;
    return body;
  }

  /**
   * Simple Markdown for replies: **bold**, "- " lists and | tables |, as DOM nodes
   * (never HTML from the model). Anything else stays plain text with its line breaks.
   */
  function renderRich(target, text) {
    target.textContent = '';
    const lines = String(text).split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*\|.*\|\s*$/.test(line)) {
        const rows = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
        i--;
        target.append(table(rows));
      } else if (/^\s*[-*•]\s+/.test(line)) {
        const list = document.createElement('ul');
        while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
          const item = document.createElement('li');
          inline(item, lines[i++].replace(/^\s*[-*•]\s+/, ''));
          list.append(item);
        }
        i--;
        target.append(list);
      } else {
        inline(target, line);
        if (i < lines.length - 1) target.append('\n');
      }
    }
  }
  function inline(target, text) {
    text.split(/(\*\*[^*]+\*\*)/).forEach((part) => {
      if (/^\*\*[^*]+\*\*$/.test(part)) {
        const strong = document.createElement('strong');
        strong.textContent = part.slice(2, -2);
        target.append(strong);
      } else if (part) target.append(part);
    });
  }
  function table(rows) {
    const cells = (row) =>
      row
        .trim()
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((c) => c.trim());
    const body = rows.filter((row) => !/^\s*\|?[\s:|-]+\|?\s*$/.test(row)).map(cells);
    const element = document.createElement('table');
    body.forEach((row, index) => {
      const tr = document.createElement('tr');
      row.forEach((cell) => {
        const td = document.createElement(index === 0 ? 'th' : 'td');
        inline(td, cell);
        tr.append(td);
      });
      element.append(tr);
    });
    return element;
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
    // The streamed text arrived raw; show it formatted now that it is complete.
    if (streaming) renderRich(streaming, streaming.textContent);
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

  /** The dealership's look and what it offers. Chat stays the default if this fails. */
  async function loadConfig() {
    try {
      const response = await fetch(API + '/chat/widget-config?key=' + encodeURIComponent(KEY));
      if (!response.ok) return;
      config = Object.assign(config, await response.json());
    } catch (_error) {
      return;
    }
    if (/^#[0-9a-f]{6}$/i.test(config.color)) host.style.setProperty('--brand', config.color);
    host.classList.toggle('left', config.position === 'LEFT');
    if (config.callNumber) {
      const href = 'tel:' + config.callNumber;
      callLink.href = chooseCall.href = href;
      callLink.hidden = false;
    }
    renderLabels();
  }

  function openChat() {
    choices.hidden = true;
    launcher.hidden = true;
    panel.hidden = false;
    input.focus();
    if (session) connect().catch(() => undefined);
  }

  // ---- Events -----------------------------------------------------------------
  launcher.addEventListener('click', () => {
    if (config.mode === 'CALL' && config.callNumber) {
      window.location.href = 'tel:' + config.callNumber;
      return;
    }
    if (config.mode === 'ASK' && config.callNumber) {
      choices.hidden = !choices.hidden;
      if (!choices.hidden) $('.choose-chat').focus();
      return;
    }
    openChat();
  });
  $('.choose-chat').addEventListener('click', openChat);
  choices.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      choices.hidden = true;
      launcher.focus();
    }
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
  loadConfig();
})();
