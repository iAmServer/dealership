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
  /** The web app serving this script: its fonts and the demo vehicle photos live there too. */
  const ORIGIN = new URL(script.src).origin;
  /** Ink controls (Mint in dark mode), per docs/DESIGN.md. A dealership's colour replaces both. */
  const DEFAULT_COLOR = '#151515';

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
      conditionNEW: 'New',
      conditionUSED: 'Used',
      conditionCERTIFIED: 'Certified pre-owned',
      photos: 'Photos',
      photo: 'Photo {n} of {total}',
      enlarge: 'Enlarge',
      previousPhoto: 'Previous photo',
      nextPhoto: 'Next photo',
      zoomIn: 'Zoom in',
      zoomOut: 'Zoom out',
      closePhotos: 'Close photos',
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
      conditionNEW: 'Neuf',
      conditionUSED: 'D’occasion',
      conditionCERTIFIED: 'Certifié',
      photos: 'Photos',
      photo: 'Photo {n} sur {total}',
      enlarge: 'Agrandir',
      previousPhoto: 'Photo précédente',
      nextPhoto: 'Photo suivante',
      zoomIn: 'Zoom avant',
      zoomOut: 'Zoom arrière',
      closePhotos: 'Fermer les photos',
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
  let config = { mode: 'CHAT', color: DEFAULT_COLOR, position: 'RIGHT', dealershipName: '' };
  const t = (key, values) =>
    String(STRINGS[locale][key]).replace(/\{(\w+)\}/g, (_m, name) => values[name]);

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
  // The look follows docs/DESIGN.md ("treasury ledger on graph paper"): Paper and Ice Panel
  // surfaces, Ink type and controls, mono labels, 2px controls and 8px cards. A dealership
  // sets only its colour (--accent: the launcher, buttons and the visitor's messages) and
  // the side of the page.
  const ICON = {
    chat: '<path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z" stroke-linejoin="round"/>',
    close: '<path d="M4 4l8 8M12 4l-8 8" stroke-linecap="round"/>',
    prev: '<path d="M10 3L5 8l5 5" stroke-linecap="round" stroke-linejoin="round"/>',
    next: '<path d="M6 3l5 5-5 5" stroke-linecap="round" stroke-linejoin="round"/>',
    plus: '<path d="M8 3v10M3 8h10" stroke-linecap="round"/>',
    minus: '<path d="M3 8h10" stroke-linecap="round"/>',
  };
  const icon = (name) =>
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">' +
    ICON[name] +
    '</svg>';

  /** @font-face can't be declared inside a shadow root, so the faces go on the page (once). */
  function loadFonts() {
    if (document.querySelector('style[data-dealership-chat-fonts]')) return;
    const face = (family, file, weight) =>
      '@font-face{font-family:"' +
      family +
      '";src:url("' +
      ORIGIN +
      '/widget/fonts/' +
      file +
      '") format("woff2");font-weight:' +
      weight +
      ';font-display:swap}';
    const style = document.createElement('style');
    style.setAttribute('data-dealership-chat-fonts', '');
    style.textContent =
      face('Dealership Chat Sans', 'inter-latin-wght-normal.woff2', '100 900') +
      face('Dealership Chat Display', 'manrope-latin-wght-normal.woff2', '200 800') +
      face('Dealership Chat Mono', 'ibm-plex-mono-latin-500-normal.woff2', '500');
    document.head.append(style);
  }

  const STYLE = [
    ':host{all:initial;--paper:#fff;--bg:#fff;--grid:rgb(21 21 21/.035);--panel:#f0f8f9;--fg:#151515;--body:#424242;--muted:#706f6f;--label:#7b5953;--rule:#dcdcdc;--edge:#cbcac8;--mark:#29735c;--negative:#a3352a;--accent:#151515;--accent-fg:#fff;--outline:#151515;--shadow:0 20px 25px -5px rgb(0 0 0/.04),0 8px 10px -6px rgb(0 0 0/.04);--sans:"Dealership Chat Sans",Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;--display:"Dealership Chat Display",Manrope,ui-sans-serif,system-ui,sans-serif;--mono:"Dealership Chat Mono","IBM Plex Mono",ui-monospace,SFMono-Regular,Menlo,monospace}',
    // Dark mode: the Forest Ledger surface, Mint as the one pale action (as on the dashboard).
    '@media (prefers-color-scheme:dark){:host{--paper:#102b25;--bg:#0c221d;--grid:rgb(255 255 255/.035);--panel:#15362f;--fg:#f2f4f3;--body:rgb(255 255 255/.8);--muted:rgb(255 255 255/.6);--label:#d2b5ae;--rule:rgb(255 255 255/.12);--edge:rgb(255 255 255/.2);--mark:#bae0cf;--negative:#f0a197;--accent:#bae0cf;--accent-fg:#151515;--outline:rgb(255 255 255/.6);--shadow:0 20px 25px -5px rgb(0 0 0/.3),0 8px 10px -6px rgb(0 0 0/.3)}}',
    '*{box-sizing:border-box;font-family:var(--sans);font-feature-settings:"cv10" 1,"ss07" 1,"ss08" 1;-webkit-font-smoothing:antialiased}',
    'button{font:inherit;cursor:pointer;margin:0}',
    'svg{display:block;width:16px;height:16px;flex:none}',
    '[hidden]{display:none!important}',
    ':focus-visible{outline:2px solid var(--mark);outline-offset:2px}',
    '.launcher{position:fixed;right:20px;bottom:20px;z-index:2147483000;display:inline-flex;align-items:center;gap:8px;padding:10px 16px;border:1px solid var(--accent);border-radius:2px;background:var(--accent);color:var(--accent-fg);font-size:14px;font-weight:600;line-height:1.5;box-shadow:var(--shadow)}',
    '.panel{position:fixed;right:20px;bottom:20px;z-index:2147483001;width:min(400px,calc(100vw - 24px));height:min(640px,calc(100vh - 40px));display:flex;flex-direction:column;background:var(--paper);color:var(--fg);border:1px solid var(--rule);border-radius:8px;box-shadow:var(--shadow);overflow:hidden}',
    'header{display:flex;align-items:center;gap:8px;padding:12px 12px 12px 16px;border-bottom:1px solid var(--rule);background:var(--paper)}',
    '.mark{flex:none;width:10px;height:10px;border-radius:1px;background:var(--mark)}',
    '.heading{flex:1;min-width:0}',
    '.eyebrow{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-family:var(--mono);font-size:12px;font-weight:500;line-height:1.2;color:var(--label)}',
    'h2{margin:2px 0 0;font-family:var(--display);font-size:18px;font-weight:450;line-height:1.3;color:var(--fg)}',
    '.tool{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-width:32px;min-height:32px;padding:4px 8px;border:0;border-radius:4px;background:transparent;color:var(--fg);box-shadow:inset 0 0 0 1px var(--outline);font-size:13px;font-weight:600;line-height:1.5}',
    '.tool:hover{background:var(--panel)}',
    '.tool:disabled{opacity:.4;cursor:default}',
    '.log{flex:1;overflow-y:auto;overscroll-behavior:contain;padding:16px;display:flex;flex-direction:column;gap:12px;background-color:var(--bg);background-image:linear-gradient(var(--grid) 1px,transparent 1px),linear-gradient(90deg,var(--grid) 1px,transparent 1px);background-size:32px 32px}',
    '.msg{max-width:88%;padding:10px 14px;border-radius:8px;font-size:15px;font-weight:400;line-height:1.5;color:var(--fg);white-space:pre-wrap;overflow-wrap:anywhere}',
    '.msg.user{align-self:flex-end;background:var(--accent);color:var(--accent-fg)}',
    '.msg.assistant,.msg.staff{align-self:flex-start;background:var(--panel)}',
    '.who{display:block;margin-bottom:4px;font-family:var(--mono);font-size:12px;font-weight:500;line-height:1.2;color:var(--label)}',
    '.msg.user .who{color:inherit;opacity:.75}',
    '.msg strong{font-weight:600}',
    '.msg table{border-collapse:collapse;margin:6px 0;font-size:13px;white-space:normal}',
    '.msg th,.msg td{border:1px solid var(--rule);padding:4px 8px;text-align:left}',
    '.msg th{font-family:var(--mono);font-size:12px;font-weight:500;color:var(--label)}',
    '.msg ul{margin:4px 0;padding-left:18px;white-space:normal}',
    '.status{display:flex;align-items:center;gap:8px;min-height:28px;padding:4px 16px;border-top:1px solid var(--rule);background:var(--paper);font-family:var(--mono);font-size:12px;font-weight:500;line-height:1.2;color:var(--muted)}',
    '.status.busy::before{content:"";flex:none;width:6px;height:6px;border-radius:50%;background:var(--mark);animation:pulse .8s ease-in-out infinite alternate}',
    '@keyframes pulse{to{opacity:.2}}',
    '@media (prefers-reduced-motion:reduce){.status.busy::before{animation:none}}',
    'form{display:flex;gap:8px;padding:12px;background:var(--paper)}',
    // 16px keeps phones from zooming into the field.
    'input{flex:1;min-width:0;padding:8px 12px;border:1px solid var(--edge);border-radius:0;background:var(--paper);color:var(--fg);font-size:16px;line-height:1.5}',
    'input::placeholder{color:var(--muted)}',
    'input:focus{border-color:var(--fg)}',
    '.send{padding:8px 16px;border:1px solid var(--accent);border-radius:2px;background:var(--accent);color:var(--accent-fg);font-size:14px;font-weight:600;line-height:1.5}',
    '.send:disabled{opacity:.5;cursor:not-allowed}',
    '.callbar{display:flex;align-items:center;gap:8px;padding:10px 12px;border-top:1px solid var(--rule);background:var(--paper)}',
    '.level{flex:none;width:12px;height:12px;border-radius:50%;background:var(--mark);transition:transform 80ms linear}',
    '.callstate{flex:1;font-family:var(--mono);font-size:12px;font-weight:500;color:var(--body)}',
    '.callbar .hangup{border-radius:2px;background:var(--negative);color:var(--paper);box-shadow:none}',
    '.choices{position:fixed;right:20px;bottom:80px;z-index:2147483001;display:flex;flex-direction:column;gap:8px;min-width:240px;padding:16px;border:1px solid var(--rule);border-radius:8px;background:var(--paper);color:var(--fg);box-shadow:var(--shadow)}',
    '.choices p{margin:0 0 4px;font-family:var(--display);font-size:16px;font-weight:450;line-height:1.3}',
    '.choices button{padding:8px 16px;border:1px solid var(--accent);border-radius:2px;font-size:14px;font-weight:600;line-height:1.5}',
    '.choose-chat{background:var(--accent);color:var(--accent-fg)}',
    '.choose-call{background:transparent;color:var(--fg);border-color:var(--outline)!important}',
    ':host(.left) .launcher,:host(.left) .panel,:host(.left) .choices{right:auto;left:20px}',
    // Vehicle cards under a reply: photos in a carousel, then the facts.
    '.vehicles{align-self:flex-start;display:grid;gap:8px;width:88%}',
    '.car{overflow:hidden;border:1px solid var(--rule);border-radius:8px;background:var(--paper)}',
    '.photos{position:relative;aspect-ratio:8/5;background:var(--panel)}',
    '.track{display:flex;height:100%;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none}',
    '.track::-webkit-scrollbar{display:none}',
    '.track button{flex:0 0 100%;height:100%;padding:0;border:0;background:transparent;scroll-snap-align:center;cursor:zoom-in}',
    '.track img{display:block;width:100%;height:100%;object-fit:cover}',
    '.nav{position:absolute;top:50%;display:grid;place-items:center;width:32px;height:32px;padding:0;transform:translateY(-50%);border:1px solid rgb(21 21 21/.2);border-radius:16777200px;background:#151515;color:#fff}',
    '.nav svg{width:14px;height:14px}',
    '.nav:disabled{opacity:0;pointer-events:none}',
    '.prev{left:8px}.next{right:8px}',
    '.count{position:absolute;right:8px;bottom:8px;padding:2px 6px;border-radius:2px;background:rgb(255 255 255/.9);color:#151515;font-family:var(--mono);font-size:12px;font-weight:500;line-height:1.2}',
    '.car-body{display:grid;gap:2px;padding:12px 14px}',
    '.car-title{margin:0;font-family:var(--display);font-size:16px;font-weight:450;line-height:1.3;color:var(--fg)}',
    '.car-meta{font-family:var(--mono);font-size:12px;font-weight:500;line-height:1.4;color:var(--label)}',
    '.car-price{font-size:15px;font-weight:600;color:var(--fg)}',
    // The enlarged photos, over the whole page: pinch, double-tap, the wheel or +/− to zoom.
    '.lightbox{position:fixed;inset:0;z-index:2147483002;display:flex;flex-direction:column;background:rgb(12 34 29/.96);color:#fff}',
    '.lightbox-bar{display:flex;align-items:center;gap:8px;padding:12px 16px;padding-top:max(12px,env(safe-area-inset-top))}',
    '.lightbox-title{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-family:var(--display);font-size:16px;font-weight:450}',
    '.lightbox-count{font-family:var(--mono);font-size:12px;font-weight:500;color:rgb(255 255 255/.7)}',
    '.lightbox .tool{color:#fff;box-shadow:inset 0 0 0 1px rgb(255 255 255/.6)}',
    '.lightbox .tool:hover{background:rgb(255 255 255/.1)}',
    '.stage{position:relative;flex:1;display:grid;place-items:center;overflow:hidden;padding:0 0 max(16px,env(safe-area-inset-bottom));touch-action:none;user-select:none}',
    '.stage.zoomed{cursor:grab}',
    '.stage img{max-width:100%;max-height:100%;object-fit:contain;-webkit-user-drag:none}',
    '.lightbox .nav{background:#fff;color:#151515}',
    '.lightbox .prev{left:16px}.lightbox .next{right:16px}',
    // Phones: the chat takes the whole screen.
    '@media (max-width:640px){' +
      '.panel,:host(.left) .panel{inset:0;width:100%;height:100%;height:100dvh;border:0;border-radius:0;box-shadow:none}' +
      'header{padding-top:max(12px,env(safe-area-inset-top))}' +
      'form{padding-bottom:max(12px,env(safe-area-inset-bottom))}' +
      '.launcher{right:16px;bottom:16px}:host(.left) .launcher{left:16px}' +
      '.choices,:host(.left) .choices{left:16px;right:16px;bottom:76px;min-width:0}' +
      '.msg{max-width:92%}.vehicles{width:100%}' +
      '}',
  ].join('');

  const host = document.createElement('div');
  host.setAttribute('data-dealership-chat', '');
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML =
    '<style>' +
    STYLE +
    '</style>' +
    '<button class="launcher" type="button">' +
    icon('chat') +
    '<span class="launcher-label"></span></button>' +
    '<div class="choices" role="dialog" hidden><p></p><button class="choose-chat" type="button"></button><button class="choose-call" type="button"></button></div>' +
    '<section class="panel" role="dialog" hidden>' +
    '<header><span class="mark" aria-hidden="true"></span><div class="heading"><span class="eyebrow" hidden></span><h2></h2></div><button class="tool call" type="button" hidden></button><button class="tool lang" type="button"></button><button class="tool close" type="button">' +
    icon('close') +
    '</button></header>' +
    '<div class="log" role="log" aria-live="polite"></div>' +
    '<div class="callbar" hidden><span class="level" aria-hidden="true"></span><span class="callstate" aria-live="polite"></span><button class="tool interrupt" type="button" hidden></button><button class="tool mute" type="button" aria-pressed="false"></button><button class="tool hangup" type="button"></button></div>' +
    '<div class="status" aria-live="polite"></div>' +
    '<form><input name="message" autocomplete="off" maxlength="2000" required><button class="send" type="submit"></button></form>' +
    '</section>' +
    '<div class="lightbox" role="dialog" aria-modal="true" hidden>' +
    '<div class="lightbox-bar"><span class="lightbox-title"></span><span class="lightbox-count"></span><button class="tool zoom-out" type="button">' +
    icon('minus') +
    '</button><button class="tool zoom-in" type="button">' +
    icon('plus') +
    '</button><button class="tool lightbox-close" type="button">' +
    icon('close') +
    '</button></div>' +
    '<div class="stage"><img alt=""><button class="nav prev" type="button">' +
    icon('prev') +
    '</button><button class="nav next" type="button">' +
    icon('next') +
    '</button></div></div>';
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
    $('.launcher-label').textContent = t(LAUNCHER_LABEL[config.mode]);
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
    $('.lightbox').setAttribute('aria-label', t('photos'));
    $('.zoom-in').setAttribute('aria-label', t('zoomIn'));
    $('.zoom-out').setAttribute('aria-label', t('zoomOut'));
    $('.lightbox-close').setAttribute('aria-label', t('closePhotos'));
    $('.stage .prev').setAttribute('aria-label', t('previousPhoto'));
    $('.stage .next').setAttribute('aria-label', t('nextPhoto'));
  }

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  /** A message, once: a replayed or streamed one is updated in place (and gets its vehicles). */
  function addMessage(role, text, id, vehicles) {
    const kind = role === 'USER' ? 'user' : role === 'HUMAN_AGENT' ? 'staff' : 'assistant';
    let bubble = id && log.querySelector('[data-id="' + id + '"]');
    if (!bubble) {
      bubble = el('div', 'msg ' + kind);
      if (id) bubble.dataset.id = id;
      const body = el('span', 'text');
      if (kind === 'user') body.textContent = text;
      else renderRich(body, text);
      bubble.append(el('span', 'who', t(kind === 'user' ? 'you' : kind)), body);
      log.append(bubble);
    }
    const next = bubble.nextElementSibling;
    if (vehicles && vehicles.length && !(next && next.classList.contains('vehicles')))
      bubble.after(vehicleCards(vehicles));
    log.scrollTop = log.scrollHeight;
    return bubble.querySelector('.text');
  }

  // ---- Vehicles -------------------------------------------------------------------
  /** Photo URLs from the API: a path is on the web app; only http(s) is shown. */
  function photoUrl(src) {
    try {
      const url = new URL(src, ORIGIN);
      return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
    } catch (_error) {
      return null;
    }
  }
  const vehicleName = (v) => [v.year, v.make, v.model, v.trim].filter(Boolean).join(' ');
  const formatNumber = (value, options) => new Intl.NumberFormat(locale, options).format(value);

  function vehicleCards(vehicles) {
    const list = el('div', 'vehicles');
    vehicles.forEach((vehicle) => list.append(vehicleCard(vehicle)));
    return list;
  }

  function vehicleCard(vehicle) {
    const name = vehicleName(vehicle);
    const photos = (vehicle.images || []).map(photoUrl).filter(Boolean);
    const card = el('article', 'car');
    card.setAttribute('aria-label', name);
    if (photos.length) card.append(carousel(photos, name));
    const body = el('div', 'car-body');
    const meta = [t('condition' + vehicle.condition)];
    if (vehicle.mileage !== undefined && vehicle.mileage !== null)
      meta.push(formatNumber(vehicle.mileage) + ' km');
    body.append(el('h3', 'car-title', name), el('span', 'car-meta', meta.join(' · ')));
    if (vehicle.price !== undefined && vehicle.price !== null)
      body.append(
        el(
          'span',
          'car-price',
          formatNumber(vehicle.price, {
            style: 'currency',
            currency: 'CAD',
            maximumFractionDigits: 0,
          }),
        ),
      );
    card.append(body);
    return card;
  }

  /** Swipe or use the arrows; a photo opens larger. */
  function carousel(photos, name) {
    const box = el('div', 'photos');
    const track = el('div', 'track');
    photos.forEach((src, index) => {
      const open = el('button');
      open.type = 'button';
      const label = name + ', ' + t('photo', { n: index + 1, total: photos.length });
      open.setAttribute('aria-label', t('enlarge') + ': ' + label);
      const image = el('img');
      image.src = src;
      image.alt = '';
      image.loading = 'lazy';
      image.decoding = 'async';
      open.append(image);
      open.addEventListener('click', () => openPhotos(photos, index, name, open));
      track.append(open);
    });
    box.append(track);
    if (photos.length < 2) return box;
    const prev = navButton('prev', 'previousPhoto');
    const next = navButton('next', 'nextPhoto');
    const count = el('span', 'count');
    count.setAttribute('aria-hidden', 'true');
    const current = () =>
      track.clientWidth ? Math.round(track.scrollLeft / track.clientWidth) : 0;
    const go = (index) => track.scrollTo({ left: index * track.clientWidth, behavior: 'smooth' });
    const update = () => {
      const index = current();
      prev.disabled = index === 0;
      next.disabled = index === photos.length - 1;
      count.textContent = index + 1 + ' / ' + photos.length;
    };
    prev.addEventListener('click', () => go(current() - 1));
    next.addEventListener('click', () => go(current() + 1));
    track.addEventListener('scroll', update, { passive: true });
    box.append(prev, next, count);
    update();
    return box;
  }

  function navButton(direction, label) {
    const button = el('button', 'nav ' + direction);
    button.type = 'button';
    button.innerHTML = icon(direction);
    button.setAttribute('aria-label', t(label));
    return button;
  }

  // The lightbox: one photo at a time, zoomed around the pointer and panned while zoomed.
  const MAX_ZOOM = 4;
  const lightbox = $('.lightbox');
  const stage = $('.stage');
  const photo = $('.stage img');
  const viewer = { photos: [], index: 0, name: '', opener: null, scale: 1, x: 0, y: 0 };
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  function openPhotos(photos, index, name, opener) {
    Object.assign(viewer, { photos, name, opener });
    $('.lightbox-title').textContent = name;
    $('.stage .prev').hidden = $('.stage .next').hidden = photos.length < 2;
    lightbox.hidden = false;
    showPhoto(index);
    $('.lightbox-close').focus();
  }

  function closePhotos() {
    lightbox.hidden = true;
    photo.removeAttribute('src');
    if (viewer.opener) viewer.opener.focus();
  }

  function showPhoto(index) {
    const total = viewer.photos.length;
    viewer.index = clamp(index, 0, total - 1);
    photo.src = viewer.photos[viewer.index];
    photo.alt = viewer.name + ', ' + t('photo', { n: viewer.index + 1, total });
    $('.lightbox-count').textContent = viewer.index + 1 + ' / ' + total;
    $('.stage .prev').disabled = viewer.index === 0;
    $('.stage .next').disabled = viewer.index === total - 1;
    zoom(1);
  }

  /** The point on the stage, from its centre (where the photo's centre sits unzoomed). */
  function fromCentre(clientX, clientY) {
    const box = stage.getBoundingClientRect();
    return { x: clientX - box.left - box.width / 2, y: clientY - box.top - box.height / 2 };
  }

  /** Zooms keeping `at` (from the centre) under the pointer. */
  function zoom(scale, at) {
    const next = clamp(scale, 1, MAX_ZOOM);
    const point = at || { x: 0, y: 0 };
    viewer.x = point.x - ((point.x - viewer.x) * next) / viewer.scale;
    viewer.y = point.y - ((point.y - viewer.y) * next) / viewer.scale;
    viewer.scale = next;
    pan(viewer.x, viewer.y);
  }

  function pan(x, y) {
    const maxX = ((viewer.scale - 1) * photo.offsetWidth) / 2;
    const maxY = ((viewer.scale - 1) * photo.offsetHeight) / 2;
    viewer.x = clamp(x, -maxX, maxX);
    viewer.y = clamp(y, -maxY, maxY);
    photo.style.transform =
      'translate(' + viewer.x + 'px,' + viewer.y + 'px) scale(' + viewer.scale + ')';
    stage.classList.toggle('zoomed', viewer.scale > 1);
    $('.zoom-out').disabled = viewer.scale <= 1;
    $('.zoom-in').disabled = viewer.scale >= MAX_ZOOM;
  }

  // One finger or the mouse pans (or, unzoomed, swipes to the next photo); two pinch;
  // a double tap zooms in or back out.
  const pointers = new Map();
  let gesture = null;
  let lastTap = 0;
  const spread = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function startGesture() {
    const points = Array.from(pointers.values());
    if (points.length === 2)
      return { pinch: true, spread: spread(points[0], points[1]) || 1, scale: viewer.scale };
    if (points.length === 1)
      return { x: points[0].x, y: points[0].y, panX: viewer.x, panY: viewer.y, moved: false };
    return null;
  }
  stage.addEventListener('pointerdown', (event) => {
    if (event.target.closest('.nav')) return;
    stage.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    gesture = startGesture();
  });
  stage.addEventListener('pointermove', (event) => {
    if (!pointers.has(event.pointerId) || !gesture) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (gesture.pinch) {
      const [a, b] = Array.from(pointers.values());
      if (!b) return;
      const middle = fromCentre((a.x + b.x) / 2, (a.y + b.y) / 2);
      zoom((gesture.scale * spread(a, b)) / gesture.spread, middle);
      return;
    }
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (Math.abs(dx) + Math.abs(dy) > 6) gesture.moved = true;
    if (viewer.scale > 1) pan(gesture.panX + dx, gesture.panY + dy);
  });
  const endPointer = (event) => {
    if (!pointers.delete(event.pointerId)) return;
    if (gesture && !gesture.pinch && !pointers.size) {
      const dx = event.clientX - gesture.x;
      if (!gesture.moved) {
        const now = Date.now();
        if (now - lastTap < 300) {
          zoom(viewer.scale > 1 ? 1 : 2.5, fromCentre(event.clientX, event.clientY));
          lastTap = 0;
        } else lastTap = now;
      } else if (viewer.scale === 1 && Math.abs(dx) > 50)
        showPhoto(viewer.index + (dx < 0 ? 1 : -1));
    }
    gesture = startGesture();
  };
  stage.addEventListener('pointerup', endPointer);
  stage.addEventListener('pointercancel', endPointer);
  stage.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      zoom(
        viewer.scale * Math.exp(-event.deltaY * 0.002),
        fromCentre(event.clientX, event.clientY),
      );
    },
    { passive: false },
  );
  $('.zoom-in').addEventListener('click', () => zoom(viewer.scale * 1.5));
  $('.zoom-out').addEventListener('click', () => zoom(viewer.scale / 1.5));
  $('.stage .prev').addEventListener('click', () => showPhoto(viewer.index - 1));
  $('.stage .next').addEventListener('click', () => showPhoto(viewer.index + 1));
  $('.lightbox-close').addEventListener('click', closePhotos);
  lightbox.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      closePhotos();
    } else if (event.key === 'ArrowLeft') showPhoto(viewer.index - 1);
    else if (event.key === 'ArrowRight') showPhoto(viewer.index + 1);
    else if (event.key === '+' || event.key === '=') zoom(viewer.scale * 1.5);
    else if (event.key === '-') zoom(viewer.scale / 1.5);
    else if (event.key === 'Tab') {
      // Focus stays in the lightbox while it is open.
      const controls = Array.from(
        lightbox.querySelectorAll('button:not([disabled]):not([hidden])'),
      );
      const at = controls.indexOf(root.activeElement);
      const next = (at + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
      event.preventDefault();
      controls[next].focus();
    }
  });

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

  function setStatus(key) {
    status.textContent = key ? t(key) : '';
    status.classList.toggle('busy', key === 'thinking' || key === 'tool');
  }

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
          message.data.messages.forEach((m) => addMessage(m.role, m.content, m.id, m.vehicles));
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
      if (data.message)
        addMessage('ASSISTANT', data.message.content, data.message.id, data.message.vehicles);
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
    if (body.reply) addMessage('ASSISTANT', body.reply.content, body.reply.id, body.reply.vehicles);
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
    if (/^#[0-9a-f]{6}$/i.test(config.color) && config.color.toLowerCase() !== DEFAULT_COLOR) {
      host.style.setProperty('--accent', config.color);
      host.style.setProperty('--accent-fg', readableOn(config.color));
    }
    host.classList.toggle('left', config.position === 'LEFT');
    $('.eyebrow').textContent = config.dealershipName || '';
    $('.eyebrow').hidden = !config.dealershipName;
    callButton.hidden = config.mode === 'CHAT';
    renderLabels();
  }

  /** Ink or Paper text, whichever reads better on the dealership's colour. */
  function readableOn(hex) {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#151515' : '#ffffff';
  }

  // On a phone the chat is full screen: the page behind it doesn't scroll.
  const phone = window.matchMedia('(max-width: 640px)');
  let pageOverflow = null;
  function lockPage(locked) {
    const style = document.documentElement.style;
    if (locked && phone.matches && pageOverflow === null) {
      pageOverflow = style.overflow;
      style.overflow = 'hidden';
    } else if (!locked && pageOverflow !== null) {
      style.overflow = pageOverflow;
      pageOverflow = null;
    }
  }

  function openChat() {
    choices.hidden = true;
    launcher.hidden = true;
    panel.hidden = false;
    lockPage(true);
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
      if (data.message)
        addMessage(data.message.role, data.message.content, data.message.id, data.message.vehicles);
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
    lockPage(false);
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
  loadFonts();
  document.body.append(host);
  loadConfig();
})();
