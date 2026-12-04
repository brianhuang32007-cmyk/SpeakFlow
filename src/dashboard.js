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
let localTranscript = '';
let recordingKey = false;  // waiting for the user to press a new shortcut key
let keyError = false;

const COPY_ICON =
  '<svg viewBox="0 0 24 24"><rect x="8.5" y="8.5" width="11" height="11" rx="2.5" />' +
  '<path d="M15.5 8.5V6A1.5 1.5 0 0 0 14 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" /></svg>';

// ------------------------------------------------------------------ gauge

const TICKS = 41;
const ticks = [];
(function buildGauge() {
  const svg = $('gaugeSvg');
  const cx = 130, cy = 140, inner = 96, outer = 122;
  for (let i = 0; i < TICKS; i++) {
    const angle = Math.PI + (i / (TICKS - 1)) * Math.PI;
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', (cx + Math.cos(angle) * inner).toFixed(1));
    line.setAttribute('y1', (cy + Math.sin(angle) * inner).toFixed(1));
    line.setAttribute('x2', (cx + Math.cos(angle) * outer).toFixed(1));
    line.setAttribute('y2', (cy + Math.sin(angle) * outer).toFixed(1));
    svg.appendChild(line);
    ticks.push(line);
  }
})();

let shownLevel = 0;
function setLevel(level) {
  // Rise fast, fall slowly, so the gauge reads like a meter and not a flicker.
  shownLevel = level > shownLevel ? level : shownLevel * 0.82;
  const lit = Math.round(shownLevel * TICKS);
  ticks.forEach((t, i) => {
    t.classList.toggle('lit', i < lit);
    t.classList.toggle('hot', i < lit && i >= TICKS * 0.72);
  });
}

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
  const engine = $('engineChip');
  engine.hidden = !ready;
  engine.textContent = s.model.device === 'webgpu' ? 'Running on your GPU' : 'Running on your CPU';

  // Hero
  const said = localTranscript || s.lastTranscript;
  let lead = 'Speak anywhere';
  let line = `Hold ${hotkey.label}, then talk`;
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

  // Toolbar
  $('copyLast').disabled = !said;
  $('accessBtn').hidden = !s.needsAccess;
  $('loginToggle').checked = s.settings.launchAtLogin;
  $('loginToggle').disabled = !s.packaged;
  $('loginPill').classList.toggle('disabled', !s.packaged);

  // Shortcut. Three one-click keys, plus "Other" to record any modifier or
  // function key by pressing it.
  const words = hotkey.label.split(' ');
  const sided = words[0] === 'Left' || words[0] === 'Right';
  $('keySide').textContent = recordingKey ? '' : sided ? words[0].toLowerCase() : '';
  $('keyName').textContent = recordingKey ? 'press a key' : sided ? words.slice(1).join(' ').toLowerCase() : hotkey.label;
  document.querySelector('.keycap').classList.toggle('recording', recordingKey);
  $('keyNote').textContent = !recordingKey
    ? 'Hold it, speak, let go. The text lands where your cursor is.'
    : keyError
      ? 'That key would also type. Use Option, Command, Control, Shift or a function key.'
      : 'Press the key you want to hold. Esc cancels.';
  const isPreset = s.hotkeys.some((h) => h.id === hotkey.id);
  const choices = s.hotkeys.map((h) => {
    const b = document.createElement('button');
    const on = !recordingKey && h.id === hotkey.id;
    b.className = 'seg' + (on ? ' on' : '');
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', on);
    b.textContent = h.label.split(' ').slice(1).join(' ');
    b.title = 'Hold ' + h.label;
    b.onclick = () => { stopRecordingKey(); api.dash.set({ hotkey: h.id }); };
    return b;
  });
  const other = document.createElement('button');
  const otherOn = recordingKey || !isPreset;
  other.className = 'seg' + (otherOn ? ' on' : '');
  other.setAttribute('role', 'radio');
  other.setAttribute('aria-checked', otherOn);
  other.textContent = 'Other';
  other.title = 'Choose a different key by pressing it';
  other.onclick = () => (recordingKey ? stopRecordingKey() : startRecordingKey());
  $('hotkeyChoices').replaceChildren(...choices, other);

  // AI clean-up
  const provider = s.ai.provider;
  const tool = provider === 'gpt' ? { name: 'Codex', login: 'codex login' } : { name: 'Claude', login: 'claude auth login' };
  document.querySelectorAll('#aiChoices .seg').forEach((b) => {
    const on = b.dataset.ai === provider;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', on);
  });
  $('aiMeta').textContent = provider === 'off' ? 'Off' : provider === 'gpt' ? 'GPT' : 'Claude';
  const aiState = provider === 'off' ? 'off' : (s.ai.status && s.ai.status.state) || 'checking';
  $('aiStatus').className = 'ai-status ' + (aiState === 'ready' ? 'ready' : aiState === 'off' || aiState === 'checking' ? '' : 'warn');
  $('aiStatusText').textContent = {
    off: 'Off. Text is typed exactly as you said it.',
    checking: `Looking for the ${tool.name} command-line tool`,
    missing: `${tool.name} command-line tool is not installed. Text is typed as you said it.`,
    'signed-out': `${tool.name} is installed but not signed in. Run "${tool.login}" in Terminal.`,
    ready: s.ai.failed
      ? `${tool.name} is installed and signed in. The last clean-up failed, so the original text was used.`
      : `${tool.name} is installed and signed in.`,
  }[aiState];
  $('aiFine').textContent = provider === 'off'
    ? 'Uses the Claude or Codex command-line tool already on this computer and your existing plan. No API key.'
    : `Your transcript text is sent to ${provider === 'gpt' ? 'OpenAI' : 'Anthropic'} through that tool. Audio never leaves this computer.`;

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

  // Speak
  const mic = $('micBtn');
  mic.classList.toggle('live', s.dictation === 'recording');
  mic.disabled = !ready || s.dictation === 'transcribing';
  mic.setAttribute('aria-label', s.dictation === 'recording' ? 'Stop dictating' : 'Start dictating');
  $('speakState').textContent =
    s.dictation === 'recording' ? 'Listening. Click to finish'
    : s.dictation === 'transcribing' ? 'Transcribing'
    : ready ? 'Click and speak' : s.statusShort;
  $('speakMeta').textContent = model.name;
  $('floatToggle').checked = !!s.settings.floatingButton;
  if (s.dictation !== 'recording') { shownLevel = 0; setLevel(0); }

  // Words
  $('wordsToday').textContent = s.stats.today.toLocaleString();
  $('statTotal').textContent = s.stats.total.toLocaleString();
  $('statCount').textContent = s.stats.count.toLocaleString();
  const saved = s.stats.minutesSaved;
  $('statSaved').textContent = saved >= 90 ? (saved / 60).toFixed(1) + ' hr' : Math.round(saved) + ' min';
  const max = Math.max(1, ...s.stats.week.map((d) => d.words));
  $('weekBars').replaceChildren(...s.stats.week.map((d, i) => {
    const col = document.createElement('div');
    col.className = 'bar' + (i === s.stats.week.length - 1 ? ' today' : '');
    col.title = `${d.words.toLocaleString()} words`;
    const bar = document.createElement('i');
    bar.style.height = Math.max(6, Math.round((d.words / max) * 100)) + '%';
    const label = document.createElement('span');
    label.textContent = d.label;
    col.append(bar, label);
    return col;
  }));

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

// Recording a new shortcut key: the next key pressed in this window is sent
// to the main process, which accepts modifier and function keys only.
function startRecordingKey() {
  recordingKey = true;
  keyError = false;
  api.dash.capture(true);
  render();
}
function stopRecordingKey() {
  if (!recordingKey) return;
  recordingKey = false;
  keyError = false;
  api.dash.capture(false);
  render();
}
window.addEventListener('keydown', async (e) => {
  if (!recordingKey || e.repeat) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.code === 'Escape') return stopRecordingKey();
  const accepted = await api.dash.setKey(e.code);
  if (accepted) { recordingKey = false; keyError = false; }
  else keyError = true;
  render();
}, true);
window.addEventListener('blur', stopRecordingKey);

document.querySelectorAll('#aiChoices .seg').forEach((b) => {
  b.onclick = () => api.dash.set({ ai: b.dataset.ai });
});
$('floatToggle').onchange = (e) => api.dash.set({ floatingButton: e.target.checked });
$('micBtn').onclick = () => api.dash.toggle();
$('sceneBtn').onclick = () => window.speakflowScenes.next();
document.querySelectorAll('#bgChoice .seg').forEach((b) => {
  b.onclick = () => api.dash.set({ background: b.dataset.bg });
});
$('sceneName').textContent = window.speakflowScenes.name();
window.addEventListener('scenechange', (e) => { $('sceneName').textContent = e.detail; });
$('copyLast').onclick = () => copy(localTranscript || state.lastTranscript);
$('accessBtn').onclick = () => api.dash.openAccessibility();
$('loginToggle').onchange = (e) => api.dash.set({ launchAtLogin: e.target.checked });
$('language').onchange = (e) => api.dash.set({ language: e.target.value });
$('clearHistory').onclick = () => { localTranscript = ''; api.dash.clearHistory(); toast('History cleared'); };

document.querySelectorAll('.rail .orb').forEach((orb) => {
  orb.onclick = () => {
    document.querySelectorAll('.rail .orb').forEach((o) => o.classList.toggle('active', o === orb));
    const target = $(orb.dataset.target);
    target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    if (target.classList.contains('card')) {
      target.classList.remove('flash');
      void target.offsetWidth;
      target.classList.add('flash');
    }
  };
});

api.dash.onState((next) => { state = next; render(); });
api.dash.onLevel((level) => setLevel(level));
api.dash.onTranscript((text) => { localTranscript = text; if (state) render(); });
api.dash.getState().then((s) => { state = s; render(); });
