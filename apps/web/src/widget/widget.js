(function () {
  'use strict';
  const script = document.currentScript;
  if (!script || !script.dataset.widgetKey || window.__dealershipChatLoaded) return;
  window.__dealershipChatLoaded = true;

  const KEY = script.dataset.widgetKey;
  const API = (script.dataset.apiUrl || new URL(script.src).origin + '/api').replace(/\/$/, '');
  const WS_URL = script.dataset.wsUrl || API.replace(/^http/, 'ws') + '/chat/ws';
  const VOICE_URL = script.dataset.voiceUrl || API.replace(/^http/, 'ws') + '/chat/voice';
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
      closeChoices: 'Close',
      call: 'Call',
      callAssistant: 'Talk to our assistant',
      callLabel: 'Start a voice call with our assistant',
      connecting: 'Connecting…',
      listening: 'Listening… go ahead.',
      speaking: 'Speaking…',
      interrupt: 'Interrupt',
      notHeard: "Sorry, I didn't catch that. Go ahead.",
      mute: 'Mute',
      unmute: 'Unmute',
      hangUp: 'Hang up',
      callEnded: 'Call ended.',
      callHandedOff: 'A member of our team will follow up with you.',
      callTimeLimit: 'The call reached its time limit. You can call again.',
      micDenied: 'We couldn’t use your microphone. Allow it in your browser to call.',
      callUnsupported: 'Calls aren’t supported in this browser. You can chat instead.',
      callUnavailable: 'Calls aren’t available right now. You can chat instead.',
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
      closeChoices: 'Fermer',
      call: 'Appeler',
      callAssistant: 'Parler à notre assistant',
      callLabel: 'Commencer un appel vocal avec notre assistant',
      connecting: 'Connexion…',
      listening: 'À l’écoute… allez-y.',
      speaking: 'Réponse en cours…',
      interrupt: 'Interrompre',
      notHeard: 'Désolé, je n’ai pas bien compris. Allez-y.',
      mute: 'Couper le micro',
      unmute: 'Activer le micro',
      hangUp: 'Raccrocher',
      callEnded: 'Appel terminé.',
      callHandedOff: 'Un membre de notre équipe fera le suivi avec vous.',
      callTimeLimit: 'L’appel a atteint sa durée maximale. Vous pouvez rappeler.',
      micDenied:
        'Impossible d’utiliser votre micro. Autorisez-le dans votre navigateur pour appeler.',
      callUnsupported:
        'Les appels ne sont pas pris en charge par ce navigateur. Vous pouvez clavarder.',
      callUnavailable: 'Les appels ne sont pas disponibles pour le moment. Vous pouvez clavarder.',
    },
  };
  const ERROR_STRING = {
    RATE_LIMITED: 'rateLimited',
    CHAT_SESSION_INVALID: 'expired',
    NOT_FOUND: 'unavailable',
    AUTH_FORBIDDEN: 'unavailable',
    VOICE_UNAVAILABLE: 'callUnavailable',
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
  /** The voice call in progress, if any. */
  let voice = null;
  /** From the dealership's settings (GET /chat/widget-config); chat-only until it loads. */
  let config = { mode: 'CHAT', color: '#b4142d', position: 'RIGHT' };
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
    ':host{all:initial;--brand:#b4142d}' +
    '*{box-sizing:border-box;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}' +
    '.launcher{position:fixed;right:20px;bottom:20px;z-index:2147483000;border:0;border-radius:999px;padding:12px 18px;background:var(--brand);color:#fff;font-size:15px;font-weight:600;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.25)}' +
    '.panel{position:fixed;right:20px;bottom:20px;z-index:2147483001;width:min(380px,calc(100vw - 24px));height:min(560px,calc(100vh - 40px));display:flex;flex-direction:column;background:#fff;color:#1a1a1a;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.3);overflow:hidden}' +
    '.panel[hidden],.launcher[hidden]{display:none}' +
    'header{display:flex;align-items:center;gap:8px;padding:12px 14px;background:var(--brand);color:#fff}' +
    'header h2{flex:1;margin:0;font-size:16px}' +
    'header button,header a{background:transparent;border:1px solid rgba(255,255,255,.6);color:#fff;border-radius:6px;padding:4px 8px;cursor:pointer;font-size:13px;text-decoration:none}' +
    'header button[hidden]{display:none}' +
    '.callbar{display:flex;align-items:center;gap:8px;padding:8px 12px;border-top:1px solid #e3e3e6;background:#fff}' +
    '.callbar[hidden]{display:none}' +
    '.level{width:12px;height:12px;border-radius:50%;background:var(--brand);transition:transform 80ms linear;flex:none}' +
    '.callstate{flex:1;font-size:13px}' +
    '.callbar button[hidden]{display:none}' +
    '.callbar button{border:1px solid #c9c9ce;background:transparent;color:inherit;border-radius:8px;padding:6px 10px;font-size:13px;cursor:pointer}' +
    '.callbar .hangup{background:#c62828;border-color:#c62828;color:#fff;font-weight:600}' +
    '.choices{position:fixed;right:20px;bottom:76px;z-index:2147483001;display:flex;flex-direction:column;gap:8px;padding:12px;background:#fff;color:#1a1a1a;border-radius:12px;box-shadow:0 6px 20px rgba(0,0,0,.25);min-width:220px}' +
    '.choices[hidden]{display:none}' +
    '.choices p{margin:0 0 4px;font-size:14px;font-weight:600}' +
    '.choices button{display:block;text-align:center;border:0;border-radius:8px;padding:10px 12px;font-size:14px;font-weight:600;cursor:pointer;background:var(--brand);color:#fff}' +
    '.choices .choose-call{background:#fff;color:var(--brand);border:2px solid var(--brand)}' +
    ':host(.left) .launcher,:host(.left) .panel,:host(.left) .choices{right:auto;left:20px}' +
    '@media (prefers-color-scheme:dark){.choices{background:#1d1d20;color:#f2f2f2}.choices .choose-call{background:#1d1d20}.callbar{background:#1d1d20;border-color:#3a3a40}}' +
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
    'form[hidden]{display:none}' +
    '@media (prefers-color-scheme:dark){.panel{background:#1d1d20;color:#f2f2f2}.log{background:#141416}.msg.assistant,.msg.staff{background:#26262a;border-color:#3a3a40}input{background:#26262a;color:#f2f2f2;border-color:#3a3a40}form{border-color:#3a3a40}.status{color:#aaa}}' +
    '</style>' +
    '<button class="launcher" type="button"></button>' +
    '<div class="choices" role="dialog" hidden><p></p><button class="choose-chat" type="button"></button><button class="choose-call" type="button"></button></div>' +
    '<section class="panel" role="dialog" hidden>' +
    '<header><h2></h2><button class="call" type="button" hidden></button><button class="lang" type="button"></button><button class="close" type="button">✕</button></header>' +
    '<div class="log" role="log" aria-live="polite"></div>' +
    '<div class="callbar" hidden><span class="level" aria-hidden="true"></span><span class="callstate" aria-live="polite"></span><button class="interrupt" type="button" hidden></button><button class="mute" type="button" aria-pressed="false"></button><button class="hangup" type="button"></button></div>' +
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
  const callButton = $('.call');
  const chooseCall = $('.choose-call');
  const callbar = $('.callbar');
  const callState = $('.callstate');
  const level = $('.level');
  const muteButton = $('.mute');
  const interruptButton = $('.interrupt');

  const LAUNCHER_LABEL = { CHAT: 'open', CALL: 'callUs', ASK: 'contactUs' };

  function renderLabels() {
    launcher.textContent = t(LAUNCHER_LABEL[config.mode]);
    $('.choices p').textContent = t('choose');
    choices.setAttribute('aria-label', t('contactUs'));
    $('.choose-chat').textContent = t('open');
    chooseCall.textContent = t('callAssistant');
    callButton.textContent = t('call');
    callButton.setAttribute('aria-label', t('callLabel'));
    muteButton.textContent = t(voice && voice.muted ? 'unmute' : 'mute');
    $('.hangup').textContent = t('hangUp');
    interruptButton.textContent = t('interrupt');
    if (voice) callState.textContent = t(voice.state);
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
    callButton.hidden = config.mode === 'CHAT';
    renderLabels();
  }

  function openChat() {
    choices.hidden = true;
    launcher.hidden = true;
    panel.hidden = false;
    input.focus();
    if (session) connect().catch(() => undefined);
  }

  // ---- Voice call ---------------------------------------------------------------
  // The visitor talks to the assistant in the browser (ADR-0009). The microphone level
  // decides when they start and stop talking; each utterance goes to /chat/voice as one
  // recording. Replies come back as text (shown in the log) and as audio, one sentence
  // at a time, or are read by the browser when the server has no voice for the language.
  // The microphone is not listened to while a reply plays: echo cancellation doesn't
  // reliably remove the page's audio (and never the browser's own voice) from it, and
  // the assistant would hear, and answer, itself. The visitor interrupts with a button.
  const AUDIO_TYPES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'];
  const TICK_MS = 50;
  /** Talking this long starts an utterance; this much silence ends it. */
  const SPEECH_MS = 150;
  const SILENCE_MS = 900;
  const MAX_UTTERANCE_MS = 45000;
  /** Without speech, the recording restarts so it never grows. */
  const IDLE_RESTART_MS = 8000;
  /** After a reply, the room's echo of it dies down before listening again. */
  const ECHO_TAIL_MS = 600;
  /** A dip this short (between syllables) doesn't count as the visitor stopping. */
  const DIP_MS = 200;

  async function startCall() {
    if (voice) return;
    const mimeType =
      window.MediaRecorder && AUDIO_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
    if (!navigator.mediaDevices || !mimeType) return setStatus('callUnsupported');
    // Created on the click itself: made later (after the microphone prompt), browsers may
    // start it suspended, and the call would never hear the visitor.
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (_error) {
      ctx.close();
      return setStatus('micDenied');
    }
    try {
      if (!session) await startSession();
    } catch (error) {
      ctx.close();
      stream.getTracks().forEach((track) => track.stop());
      return handle({ event: 'error', data: { code: error.code } });
    }
    ctx.resume().catch(() => undefined);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const ws = new WebSocket(VOICE_URL);
    ws.binaryType = 'arraybuffer';
    voice = {
      ws,
      stream,
      mimeType,
      ctx,
      analyser,
      samples: new Float32Array(analyser.fftSize),
      state: 'connecting',
      muted: false,
      floor: 0.01,
      loud: 0,
      quiet: 0,
      talking: false,
      recording: null,
      queue: [],
      player: null,
      pending: null,
      audioDone: true,
      handedOff: false,
      replyId: null,
      interrupted: null,
      timer: null,
    };
    setStatus(null);
    callbar.hidden = false;
    callButton.hidden = true;
    form.hidden = true;
    setCallState('connecting');
    ws.onopen = () =>
      ws.send(JSON.stringify({ event: 'auth', data: { token: session.token, mimeType } }));
    ws.onmessage = (raw) => {
      if (typeof raw.data !== 'string') return queueAudio(raw.data);
      onVoiceEvent(JSON.parse(raw.data));
    };
    ws.onclose = (event) => {
      if (event.code === 4401) expire();
      if (voice && voice.ws === ws)
        endCall(
          event.code === 4403 ? 'callUnavailable' : voice.handedOff ? 'callHandedOff' : 'callEnded',
        );
    };
    voice.timer = setInterval(listen, TICK_MS);
  }

  function setCallState(key) {
    voice.state = key;
    callState.textContent = t(key);
    interruptButton.hidden = key !== 'speaking';
  }

  function onVoiceEvent({ event, data }) {
    if (event === 'ready') {
      setCallState('listening');
      record();
    } else if (event === 'heard') addMessage('USER', data.content, data.id);
    else if (event === 'nothing-heard') {
      setCallState('notHeard');
      record();
    } else if (event === 'status') setCallState(data.stage === 'tool' ? 'tool' : 'thinking');
    else if (event === 'reply') {
      if (data.message) addMessage(data.message.role, data.message.content, data.message.id);
      voice.handedOff = voice.handedOff || data.handedOff;
      voice.locale = data.locale;
      voice.replyId = data.message && data.message.id;
      if (!data.message) return afterReply();
      setCallState('speaking');
      stopRecording();
      if (data.speech === 'browser') {
        voice.audioDone = true;
        voice.queue.push({ text: data.message.content });
        playNext();
      } else voice.audioDone = false;
    } else if (event === 'audio') voice.pending = data;
    else if (event === 'audio.end') {
      // What was already on its way when the visitor interrupted is not played.
      if (data.replyId === voice.interrupted) return;
      voice.audioDone = true;
      if (data.rest) voice.queue.push({ text: data.rest });
      if (!voice.player) playNext();
    } else if (event === 'ended') endCall('callTimeLimit');
    else if (event === 'error') {
      if (data.code === 'VOICE_UNAVAILABLE' || data.code === 'CHAT_SESSION_INVALID')
        return endCall(ERROR_STRING[data.code]);
      setStatus(ERROR_STRING[data.code] || 'error');
      setCallState('listening');
      record();
    }
  }

  function queueAudio(buffer) {
    const pending = voice.pending;
    voice.pending = null;
    if (!pending || pending.replyId === voice.interrupted) return;
    voice.queue.push({ blob: new Blob([buffer], { type: pending.mimeType }), text: pending.text });
    if (!voice.player) playNext();
  }

  /** Plays the queued sentences in order; then the visitor's turn again. */
  function playNext() {
    if (!voice) return;
    const next = voice.queue.shift();
    if (!next) {
      voice.player = null;
      if (voice.audioDone && voice.state === 'speaking') afterReply();
      return;
    }
    if (next.blob) {
      const url = URL.createObjectURL(next.blob);
      const audio = new Audio(url);
      const done = () => {
        URL.revokeObjectURL(url);
        if (voice && voice.player === audio) playNext();
      };
      // Audio the browser won't play is read by its own voice instead, never skipped.
      const failed = () => {
        URL.revokeObjectURL(url);
        if (voice && voice.player === audio) voice.player = browserSay(next.text, playNext);
      };
      audio.onended = done;
      audio.onerror = failed;
      voice.player = audio;
      audio.play().catch(failed);
    } else voice.player = browserSay(next.text, playNext);
  }

  /** The browser's own voice, in the conversation's language. */
  function browserSay(text, then) {
    if (!window.speechSynthesis) {
      setTimeout(then, 0);
      return { stop: () => undefined };
    }
    const utterance = new SpeechSynthesisUtterance(plainText(text));
    const lang = voice.locale === 'fr-CA' ? 'fr-CA' : 'en-US';
    utterance.lang = lang;
    const voices = speechSynthesis.getVoices();
    utterance.voice =
      voices.find((v) => v.lang === lang) ||
      voices.find((v) => v.lang.startsWith(lang.slice(0, 2))) ||
      null;
    const handle = {
      stopped: false,
      stop: () => ((handle.stopped = true), speechSynthesis.cancel()),
    };
    utterance.onend = utterance.onerror = () => {
      if (!handle.stopped && voice && voice.player === handle) then();
    };
    speechSynthesis.speak(utterance);
    return handle;
  }

  /** Markdown marks and table rules are not read aloud. */
  function plainText(text) {
    return String(text)
      .split('\n')
      .filter((line) => !/^\s*\|?\s*:?-{3,}/.test(line))
      .map((line) =>
        line
          .replace(
            /^\s*\|(.*)\|\s*$/,
            (_m, cells) =>
              cells
                .split('|')
                .map((c) => c.trim())
                .join(', ') + '.',
          )
          .replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')
          .replace(/\*\*|__|`/g, ''),
      )
      .join(' ');
  }

  function afterReply() {
    if (voice.handedOff) return endCall('callHandedOff');
    setCallState('listening');
    const call = voice;
    setTimeout(() => {
      if (voice === call && call.state === 'listening' && !call.recording) record();
    }, ECHO_TAIL_MS);
  }

  /** The visitor stops the reply (the Interrupt button) and talks. */
  function interrupt() {
    if (!voice || voice.state !== 'speaking') return;
    stopPlayback();
    voice.interrupted = voice.replyId;
    voice.ws.send(JSON.stringify({ event: 'interrupt' }));
    afterReply();
  }

  /** Drops the recording in progress, unsent. */
  function stopRecording() {
    if (!voice.recording) return;
    voice.recording.recorder.stop();
    voice.recording = null;
    voice.talking = false;
  }

  function stopPlayback() {
    voice.queue = [];
    const player = voice.player;
    voice.player = null;
    if (player && player.pause) player.pause();
    if (player && player.stop) player.stop();
  }

  /** A fresh recording, so an utterance starts a little before the visitor was heard. */
  function record() {
    const previous = voice.recording;
    if (previous) previous.recorder.stop();
    const recorder = new MediaRecorder(voice.stream, { mimeType: voice.mimeType });
    const recording = { recorder, chunks: [], startedAt: Date.now(), speechAt: 0, send: false };
    recorder.ondataavailable = (event) => event.data.size && recording.chunks.push(event.data);
    recorder.onstop = () => {
      if (!recording.send || !voice || voice.ws.readyState !== WebSocket.OPEN) return;
      new Blob(recording.chunks, { type: voice.mimeType })
        .arrayBuffer()
        .then((buffer) => voice && voice.ws.send(buffer));
    };
    recorder.start();
    voice.recording = recording;
    voice.talking = false;
    voice.loud = voice.quiet = 0;
  }

  /** Every tick: the microphone level decides when the visitor starts and stops talking. */
  function listen() {
    if (!voice || voice.muted || !voice.recording) return;
    // Only while it's the visitor's turn: never while a reply plays (see above).
    if (voice.state !== 'listening' && voice.state !== 'notHeard') return;
    voice.analyser.getFloatTimeDomainData(voice.samples);
    let sum = 0;
    for (let i = 0; i < voice.samples.length; i++) sum += voice.samples[i] * voice.samples[i];
    const rms = Math.sqrt(sum / voice.samples.length);
    level.style.transform = 'scale(' + Math.min(2.2, 1 + rms * 25).toFixed(2) + ')';
    const loud = rms > Math.max(0.015, voice.floor * 3);
    // The noise floor follows the room while nobody talks.
    if (!loud && !voice.talking) voice.floor = voice.floor * 0.95 + rms * 0.05;
    voice.quiet = loud ? 0 : voice.quiet + TICK_MS;
    voice.loud = loud ? voice.loud + TICK_MS : voice.quiet >= DIP_MS ? 0 : voice.loud;
    const recording = voice.recording;
    if (!voice.talking && voice.loud >= SPEECH_MS) {
      voice.talking = true;
      recording.speechAt = Date.now() - voice.loud;
    }
    const now = Date.now();
    if (!voice.talking) {
      if (now - recording.startedAt > IDLE_RESTART_MS) record();
      return;
    }
    if (voice.quiet >= SILENCE_MS || now - recording.speechAt > MAX_UTTERANCE_MS) {
      recording.send = true;
      recording.recorder.stop();
      voice.recording = null;
      voice.talking = false;
      setCallState('thinking');
    }
  }

  function endCall(reason) {
    if (!voice) return;
    const call = voice;
    voice = null;
    clearInterval(call.timer);
    call.queue = [];
    if (call.player && call.player.pause) call.player.pause();
    if (call.player && call.player.stop) call.player.stop();
    if (call.recording) call.recording.recorder.stop();
    call.stream.getTracks().forEach((track) => track.stop());
    call.ctx.close().catch(() => undefined);
    if (call.ws.readyState === WebSocket.OPEN) {
      call.ws.send(JSON.stringify({ event: 'hangup' }));
      call.ws.close(1000);
    }
    callbar.hidden = true;
    form.hidden = false;
    callButton.hidden = config.mode === 'CHAT';
    setStatus(reason);
  }

  // ---- Events -----------------------------------------------------------------
  launcher.addEventListener('click', () => {
    if (config.mode === 'CALL') {
      openChat();
      startCall();
      return;
    }
    if (config.mode === 'ASK') {
      choices.hidden = !choices.hidden;
      if (!choices.hidden) $('.choose-chat').focus();
      return;
    }
    openChat();
  });
  $('.choose-chat').addEventListener('click', openChat);
  chooseCall.addEventListener('click', () => {
    openChat();
    startCall();
  });
  callButton.addEventListener('click', startCall);
  $('.hangup').addEventListener('click', () => endCall('callEnded'));
  interruptButton.addEventListener('click', interrupt);
  muteButton.addEventListener('click', () => {
    if (!voice) return;
    voice.muted = !voice.muted;
    voice.stream.getAudioTracks().forEach((track) => (track.enabled = !voice.muted));
    muteButton.setAttribute('aria-pressed', String(voice.muted));
    renderLabels();
  });
  choices.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      choices.hidden = true;
      launcher.focus();
    }
  });
  $('.close').addEventListener('click', () => {
    if (voice) endCall('callEnded');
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
