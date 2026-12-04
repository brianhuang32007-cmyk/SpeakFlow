// Dashboard page: draws the current state sent by the main process and
// sends the user's choices back. It holds no state of its own.
const api = window.speakflow;
const $ = (id) => document.getElementById(id);

let state = null;

// Color pairs for the Classic background (red, green, blue values).
const HUES = [
  { id: 'cyan-orange', name: 'Sunrise', colors: 'Cyan and orange', a: '20, 196, 224', b: '255, 132, 62' },
  { id: 'green-violet', name: 'Aurora', colors: 'Green and violet', a: '52, 211, 153', b: '139, 92, 246' },
  { id: 'indigo-pink', name: 'Twilight', colors: 'Indigo and pink', a: '99, 102, 241', b: '244, 114, 182' },
  { id: 'gold-red', name: 'Ember', colors: 'Gold and red', a: '250, 204, 21', b: '239, 68, 68' },
  { id: 'blue-teal', name: 'Ocean', colors: 'Blue and teal', a: '56, 189, 248', b: '45, 212, 191' },
  { id: 'rose-amber', name: 'Blossom', colors: 'Rose and amber', a: '251, 113, 133', b: '251, 191, 36' },
];
let recordingKey = false;  // Set was clicked: waiting for a key, or for Save
let pendingKey = null;     // the key or keys pressed while setting, not saved yet
let pressed = [];          // ids of the keys in the combination being pressed
const held = new Set();    // keys physically down right now
let lastDownAt = 0;
let keyRequest = 0;
let keyError = false;
let aiPick = null;         // which AI the Connect card is showing: claude or gpt

const COPY_ICON =
  '<svg viewBox="0 0 24 24"><rect x="8.5" y="8.5" width="11" height="11" rx="2.5" />' +
  '<path d="M15.5 8.5V6A1.5 1.5 0 0 0 14 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" /></svg>';

// ----------------------------------------------------------------- render

function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 1400);
}

function copy(text) {
  api.dash.copy(text);
  toast('Copied');
}

function formatTime(at) {
  const d = new Date(at);
  const today = new Date().toDateString() === d.toDateString();
  return today
    ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function render() {
  const s = state;
  const hotkey = s.hotkey;
  const model = s.models.find((m) => m.id === s.settings.model);
  const ready = s.model.state === 'ready';
  const busy = s.dictation !== 'idle';

  // Status chips
  const chip = $('statusChip');
  chip.className = 'chip ' + (busy ? 'live' : !ready || s.needsAccess ? 'warn' : 'ready');
  $('statusText').textContent = s.statusShort;

  // Hero
  const said = s.lastTranscript;
  let lead = 'Speak anywhere';
  const toggle = s.settings.mode === 'toggle';
  let line = toggle ? `Press ${hotkey.label} to start and stop` : `Hold ${hotkey.label}, then talk`;
  let isSaid = false;
  if (s.dictation === 'recording') { lead = 'Listening'; line = 'Go ahead, I am listening'; }
  else if (s.dictation === 'transcribing') { lead = 'Transcribing'; line = 'Turning that into text'; }
  else if (!ready) { lead = s.statusShort; line = s.model.state === 'error' ? 'Check your connection, then pick the model again' : 'This happens once'; }
  else if (s.needsAccess) { lead = 'One permission to go'; line = 'Allow SpeakFlow under Accessibility'; }
  else if (said) { lead = 'You said'; line = said; isSaid = true; }
  $('heroLead').textContent = lead;
  $('heroText').textContent = line;
  $('heroLine').classList.toggle('said', isSaid);
  $('heroLine').classList.toggle('long', line.length > 90);

  // Background choice
  const classic = s.settings.background === 'classic';
  document.body.classList.toggle('bg-classic', classic);
  window.speakflowScenes.setMode(classic ? 'classic' : 'video');
  $('sceneBtn').hidden = classic;
  const hue = HUES.find((h) => h.id === s.settings.classicHue) || HUES[0];
  document.body.style.setProperty('--hue-a', hue.a);
  document.body.style.setProperty('--hue-b', hue.b);
  $('hueChoice').hidden = !classic;
  $('hueChoice').replaceChildren(...HUES.map((h) => {
    const b = document.createElement('button');
    b.className = 'seg' + (h.id === hue.id ? ' on' : '');
    b.textContent = h.name;
    b.title = h.colors;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', h.id === hue.id);
    b.onclick = () => api.dash.set({ classicHue: h.id });
    return b;
  }));
  document.querySelectorAll('#bgChoice .seg').forEach((b) => {
    const on = (b.dataset.bg === 'classic') === classic;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', on);
  });

  // Options
  $('accessBtn').hidden = !s.needsAccess;
  $('floatToggle').checked = !!s.settings.floatingButton;
  $('loginToggle').checked = s.settings.launchAtLogin;
  $('loginToggle').disabled = !s.packaged;
  $('loginPill').classList.toggle('disabled', !s.packaged);

  // Shortcut. Click Set, press one key or several together, then Save.
  const shown = recordingKey ? pendingKey : hotkey;
  const caps = [];
  (shown ? shown.keys : ['']).forEach((label, i) => {
    if (i) {
      const plus = document.createElement('span');
      plus.className = 'plus';
      plus.textContent = '+';
      caps.push(plus);
    }
    const words = label.split(' ');
    const sided = words[0] === 'Left' || words[0] === 'Right';
    const cap = document.createElement('div');
    cap.className = 'keycap' + (label ? '' : ' empty');
    const top = document.createElement('span');
    top.textContent = sided ? words[0].toLowerCase() : '';
    const name = document.createElement('b');
    name.textContent = !label ? 'press keys' : sided ? words.slice(1).join(' ').toLowerCase() : label;
    cap.append(top, name);
    caps.push(cap);
  });
  $('keycaps').replaceChildren(...caps);
  $('keycaps').classList.toggle('recording', recordingKey);
  $('keyMeta').textContent = toggle ? 'Press to start and stop' : 'Hold to talk';
  $('keyNote').textContent = !recordingKey
    ? (toggle
      ? 'Press it once and speak. Press it again and the text lands where your cursor is.'
      : 'Hold it, speak, let go. The text lands where your cursor is.')
    : keyError
      ? 'Add Option, Command, Control, Shift or a function key. A letter on its own would type.'
      : pendingKey
        ? `Save to use ${pendingKey.label}, or press something else.`
        : 'Press one key, or up to three together.';
  $('keySet').hidden = recordingKey;
  $('keySave').hidden = !recordingKey;
  $('keyCancel').hidden = !recordingKey;
  $('keySave').disabled = !pendingKey;
  document.querySelectorAll('#modeChoice .seg').forEach((b) => {
    const on = (b.dataset.mode === 'toggle') === toggle;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', on);
  });

  // Connect AI. Pick Claude or GPT, then one button connects it. Claude goes
  // through the Claude Code tool on this computer; GPT signs in with ChatGPT.
  const connected = s.ai.connected !== 'off' ? s.ai.connected : null;
  if (!aiPick) aiPick = connected || 'claude';
  const pick = aiPick;
  const info = s.ai.status[pick] || {};
  const st = info.state || 'idle';
  const isConnected = connected === pick && (st === 'ready' || st === 'idle' || st === 'checking');
  const working = st === 'checking' && !isConnected;
  const waiting = st === 'waiting';
  const messages = pick === 'gpt' ? {
    connected: `Connected to ChatGPT${s.ai.account ? ' as ' + s.ai.account : ''}, on your own plan. No API key.`,
    idle: 'Sign in with your ChatGPT account in your browser. Uses your ChatGPT plan. No API key.',
    checking: 'Connecting to ChatGPT',
    waiting: 'Finish signing in to ChatGPT in the browser window that opened.',
    denied: 'Sign-in was cancelled. Click Connect to try again.',
    'no-plan': 'You signed in, but did not allow SpeakFlow to use your ChatGPT plan. Click Connect and allow it.',
    'port-busy': 'Another app is using the sign-in port. Quit other AI tools, then click Connect.',
    timeout: 'Sign-in timed out. Click Connect to try again.',
    'signed-out': connected === 'gpt'
      ? 'Your ChatGPT sign-in has ended. Click Connect to sign in again.'
      : 'Sign in with your ChatGPT account in your browser. Uses your ChatGPT plan. No API key.',
    failed: 'ChatGPT did not answer. Check your internet connection and click Connect again.',
  } : {
    connected: 'Connected to Claude through your own account. No API key.',
    idle: 'Uses the Claude Code command-line tool on this computer and your existing plan. No API key.',
    checking: 'Connecting to Claude',
    missing: 'The Claude Code command-line tool is not installed on this computer. Install it, then click Connect.',
    'signed-out': info.loginOpened
      ? 'Finish signing in to Claude in the Terminal window that opened, then click Connect again.'
      : 'Sign in first: run "claude auth login" in a terminal, then click Connect.',
    failed: 'Claude did not answer. Check your internet connection and click Connect again.',
  };
  document.querySelectorAll('#aiChoices .seg').forEach((b) => {
    const on = b.dataset.ai === pick;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', on);
  });
  $('aiMeta').textContent = connected ? `Connected to ${connected === 'gpt' ? 'ChatGPT' : 'Claude'}` : 'Not connected';
  const plain = isConnected || working || waiting || st === 'idle' || (st === 'signed-out' && pick === 'gpt' && connected !== 'gpt');
  $('aiStatus').className = 'ai-status ' + (isConnected ? 'ready' : plain ? '' : 'warn');
  $('aiStatusText').textContent = isConnected ? messages.connected : messages[st] || messages.idle;
  const button = $('aiConnect');
  button.textContent = isConnected ? 'Disconnect' : working ? 'Connecting' : waiting ? 'Open again' : 'Connect';
  button.disabled = working;
  button.classList.toggle('connected', isConnected);
  // Model
  $('modelChoices').replaceChildren(...s.models.map((m) => {
    const b = document.createElement('button');
    b.className = 'option' + (m.id === model.id ? ' on' : '');
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', m.id === model.id);
    const radio = document.createElement('i');
    radio.className = 'radio';
    const name = document.createElement('b');
    name.textContent = m.name;
    const note = document.createElement('span');
    note.textContent = m.note;
    b.append(radio, name, note);
    b.onclick = () => api.dash.set({ model: m.id });
    return b;
  }));
  const loading = s.model.state === 'loading';
  $('modelProgress').hidden = !loading;
  $('modelProgress').firstElementChild.style.width = (s.model.percent || 0) + '%';
  $('modelMeta').textContent = loading ? `Downloading ${s.model.percent || 0}%` : 'On device';

  const lang = $('language');
  if (!lang.options.length) {
    for (const [code, label] of s.languages) lang.add(new Option(label, code));
  }
  lang.disabled = !model.multilingual;
  lang.value = model.multilingual ? s.settings.language : 'en';

  // History
  $('historyEmpty').hidden = s.history.length > 0;
  $('clearHistory').hidden = s.history.length === 0;
  $('historyList').hidden = s.history.length === 0;
  $('historyList').replaceChildren(...s.history.map((item) => {
    const li = document.createElement('li');
    const time = document.createElement('time');
    time.textContent = formatTime(item.at);
    const p = document.createElement('p');
    p.textContent = item.text;
    p.title = item.text;
    const b = document.createElement('button');
    b.innerHTML = COPY_ICON;
    b.setAttribute('aria-label', 'Copy this transcript');
    b.onclick = () => copy(item.text);
    li.append(time, p, b);
    return li;
  }));
}

// ----------------------------------------------------------------- events

// Setting a new shortcut: click Set, press a key, then Save. The main process
// accepts modifier and function keys only. Nothing changes until Save.
function startRecordingKey() {
  recordingKey = true;
  pendingKey = null;
  pressed = [];
  held.clear();
  keyError = false;
  api.dash.capture(true);
  render();
}
function stopRecordingKey() {
  if (!recordingKey) return;
  recordingKey = false;
  pendingKey = null;
  pressed = [];
  held.clear();
  keyError = false;
  api.dash.capture(false);
  render();
}
window.addEventListener('keydown', async (e) => {
  if (!recordingKey || e.repeat) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.code === 'Escape') return stopRecordingKey();
  // Keys pressed while others are still down join the combination. A press
  // after everything was released (or after a pause) starts a new one.
  const now = Date.now();
  if (!held.size || now - lastDownAt > 1500) { pressed = []; held.clear(); }
  lastDownAt = now;
  held.add(e.code);
  if (!pressed.includes(e.code)) pressed.push(e.code);
  const request = ++keyRequest;
  const info = await api.dash.keyInfo(pressed.join('+'));
  if (!recordingKey || request !== keyRequest) return; // a newer key press superseded this one
  if (info) { pendingKey = info; keyError = false; }
  else { pendingKey = null; keyError = true; }
  render();
}, true);
window.addEventListener('keyup', (e) => { held.delete(e.code); }, true);
window.addEventListener('blur', stopRecordingKey);
document.querySelectorAll('#modeChoice .seg').forEach((b) => {
  b.onclick = () => api.dash.set({ mode: b.dataset.mode });
});
$('keySet').onclick = startRecordingKey;
$('keyCancel').onclick = stopRecordingKey;
$('keySave').onclick = async () => {
  if (!pendingKey) return;
  const saved = await api.dash.setKey(pendingKey.id);
  if (saved) toast('Shortcut saved');
  stopRecordingKey();
};

document.querySelectorAll('#aiChoices .seg').forEach((b) => {
  b.onclick = () => { aiPick = b.dataset.ai; render(); };
});
$('aiConnect').onclick = () => {
  if (state.ai.connected === aiPick) api.dash.set({ ai: 'off' });
  else api.dash.connectAi(aiPick);
};
$('floatToggle').onchange = (e) => api.dash.set({ floatingButton: e.target.checked });
$('sceneBtn').onclick = () => window.speakflowScenes.next();
document.querySelectorAll('#bgChoice .seg').forEach((b) => {
  b.onclick = () => api.dash.set({ background: b.dataset.bg });
});
$('sceneName').textContent = window.speakflowScenes.name();
window.addEventListener('scenechange', (e) => { $('sceneName').textContent = e.detail; });
$('accessBtn').onclick = () => api.dash.openAccessibility();
$('loginToggle').onchange = (e) => api.dash.set({ launchAtLogin: e.target.checked });
$('language').onchange = (e) => api.dash.set({ language: e.target.value });
$('clearHistory').onclick = () => { api.dash.clearHistory(); toast('History cleared'); };

api.dash.onState((next) => { state = next; render(); });
api.dash.getState().then((s) => { state = s; render(); });
