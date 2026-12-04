// SpeakFlow main process.
// Owns the tray menu, the global hold-to-talk key, the small "listening"
// overlay, and pasting the finished text into whatever app is focused.
const {
  app, BrowserWindow, Tray, Menu, ipcMain, clipboard, nativeImage,
  protocol, screen, session, shell, systemPreferences,
} = require('electron');
const fs = require('fs');
const path = require('path');

const isMac = process.platform === 'darwin';
const ROOT = app.getAppPath();
const selftestIndex = process.argv.indexOf('--selftest');
const SELFTEST = selftestIndex !== -1;
// Dev tool: `electron . --shot out.png [--demo] [--scene N | --classic]` saves a picture of the
// dashboard and exits, for checking design changes.
const shotIndex = process.argv.indexOf('--shot');
const SHOT = shotIndex !== -1;
const DEMO = process.argv.includes('--demo');

// ------------------------------------------------------------------ options

// Speech models, downloaded once from Hugging Face and cached on disk.
const MODELS = [
  {
    id: 'base.en',
    name: 'Base',
    note: 'Fastest, 200 MB',
    label: 'Base, English only (fastest, about 200 MB)',
    repo: 'onnx-community/whisper-base.en',
    dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
    multilingual: false,
  },
  {
    id: 'small.en',
    name: 'Small',
    note: 'Sharper, 600 MB',
    label: 'Small, English only (more accurate, about 600 MB)',
    repo: 'onnx-community/whisper-small.en',
    dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
    multilingual: false,
  },
  {
    id: 'large-v3-turbo',
    name: 'Large',
    note: '99 languages, 850 MB',
    label: 'Large v3 Turbo, 99 languages (best, about 850 MB)',
    repo: 'onnx-community/whisper-large-v3-turbo',
    dtype: { encoder_model: 'fp16', decoder_model_merged: 'q4' },
    multilingual: true,
  },
];

// Keys you can hold to talk. Codes come from uiohook.
const HOTKEYS = [
  { id: 'AltRight', code: 3640, label: isMac ? 'Right Option' : 'Right Alt' },
  { id: 'MetaRight', code: 3676, label: isMac ? 'Right Command' : 'Right Windows key' },
  { id: 'CtrlRight', code: 3613, label: 'Right Control' },
];

const LANGUAGES = [
  ['auto', 'Auto-detect'], ['en', 'English'], ['es', 'Spanish'], ['zh', 'Chinese'],
  ['fr', 'French'], ['de', 'German'], ['ja', 'Japanese'], ['ko', 'Korean'],
  ['hi', 'Hindi'], ['pt', 'Portuguese'],
];

const DEFAULTS = { hotkey: 'AltRight', model: 'base.en', language: 'auto', launchAtLogin: false, background: 'video', classicHue: 'cyan-orange' };

// ----------------------------------------------------------------- settings

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = { ...DEFAULTS };

function loadSettings() {
  try {
    settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) };
  } catch {
    settings = { ...DEFAULTS };
  }
  if (!MODELS.some((m) => m.id === settings.model)) settings.model = DEFAULTS.model;
  if (!HOTKEYS.some((h) => h.id === settings.hotkey)) settings.hotkey = DEFAULTS.hotkey;
}

function saveSettings(patch) {
  Object.assign(settings, patch);
  try {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
    fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  } catch (err) {
    console.error('Could not save settings:', err.message);
  }
  refreshTray();
}

const currentModel = () => MODELS.find((m) => m.id === settings.model);
const currentHotkey = () => HOTKEYS.find((h) => h.id === settings.hotkey);

// ------------------------------------------------------------------ history

// Transcripts and word counts. Stored on this computer only, never audio.
const historyFile = () => path.join(app.getPath('userData'), 'history.json');
let history = { items: [], days: {}, totals: { words: 0, count: 0, seconds: 0 } };

const dayKey = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

function loadHistory() {
  try {
    const saved = JSON.parse(fs.readFileSync(historyFile(), 'utf8'));
    history = {
      items: Array.isArray(saved.items) ? saved.items : [],
      days: saved.days || {},
      totals: { words: 0, count: 0, seconds: 0, ...saved.totals },
    };
  } catch {}
}

function saveHistory() {
  if (DEMO) return;
  try {
    fs.mkdirSync(path.dirname(historyFile()), { recursive: true });
    fs.writeFileSync(historyFile(), JSON.stringify(history));
  } catch (err) {
    console.error('Could not save history:', err.message);
  }
}

function addHistory(text, seconds, at = Date.now()) {
  const words = text.split(/\s+/).filter(Boolean).length;
  history.items.unshift({ text, at, seconds, words });
  history.items.length = Math.min(history.items.length, 300);
  const key = dayKey(new Date(at));
  history.days[key] = (history.days[key] || 0) + words;
  history.totals.words += words;
  history.totals.count += 1;
  history.totals.seconds += seconds || 0;
}

function stats() {
  const week = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    week.push({ label: d.toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 2), words: history.days[dayKey(d)] || 0 });
  }
  const { words, count, seconds } = history.totals;
  return {
    today: week[6].words,
    week,
    total: words,
    count,
    // Compared with typing the same words at 40 words a minute.
    minutesSaved: Math.max(0, words / 40 - seconds / 60),
  };
}

function demoHistory() {
  const lines = [
    'Can you move our sync to Thursday at three? I have a midterm review that morning.',
    'Draft a short thank you note to the recruiter and mention the systems project.',
    'Remind me to pick up the lab notebook before section tomorrow.',
    'The quarterly numbers look strong, but churn in the starter plan needs a closer look.',
    'Add a retry with backoff around the upload call and log the request id on failure.',
    'Sounds good, see you at the library around seven.',
    'Outline for the essay: context, the two competing readings, then my argument.',
  ];
  const perDay = [3, 6, 2, 8, 5, 9, 4];
  for (let back = 6; back >= 0; back--) {
    for (let n = 0; n < perDay[6 - back] * 4; n++) {
      const at = Date.now() - back * 86400000 - n * 1500000;
      addHistory(lines[(n + back) % lines.length], 6, at);
    }
  }
  history.items.sort((a, b) => b.at - a.at);
}

// ------------------------------------------------------- app:// file server

// Pages are served from app:// rather than file:// so the model cache,
// WebGPU and module imports all behave like they do on a normal website.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
};

// Videos the user adds themselves live here and join the background rotation.
const userBackgroundsDir = () => path.join(app.getPath('userData'), 'backgrounds');
const USER_BG_PREFIX = '/user-backgrounds/';

function userBackgrounds() {
  try {
    return fs.readdirSync(userBackgroundsDir())
      .filter((f) => /\.(webm|mp4)$/i.test(f) && !f.startsWith('.'))
      .sort()
      .map((f) => ({
        name: f.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '),
        src: 'app://speakflow' + USER_BG_PREFIX + encodeURIComponent(f),
      }));
  } catch {
    return [];
  }
}

const mediaCache = new Map();

function serveAppFiles() {
  protocol.handle('app', async (request) => {
    const rel = decodeURIComponent(new URL(request.url).pathname);
    let file = path.normalize(path.join(ROOT, rel));
    if (rel.startsWith(USER_BG_PREFIX)) {
      file = path.join(userBackgroundsDir(), path.basename(rel));
    } else if (!file.startsWith(ROOT + path.sep)) {
      return new Response('Forbidden', { status: 403 });
    }
    try {
      const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
      // A player asks for a video in many small ranges. Keep videos in memory
      // so each request does not re-read the whole file, which causes stutter.
      let data = mediaCache.get(file);
      if (!data) {
        data = await fs.promises.readFile(file);
        if (type.startsWith('video/')) mediaCache.set(file, data);
      }
      // Video players ask for byte ranges so they can seek and replay.
      const range = /bytes=(\d*)-(\d*)/.exec(request.headers.get('range') || '');
      if (range && (range[1] || range[2])) {
        const start = range[1] ? Number(range[1]) : Math.max(0, data.length - Number(range[2]));
        const end = range[1] && range[2] ? Math.min(Number(range[2]), data.length - 1) : data.length - 1;
        if (start > end || start >= data.length) return new Response('', { status: 416 });
        return new Response(data.subarray(start, end + 1), {
          status: 206,
          headers: {
            'content-type': type,
            'accept-ranges': 'bytes',
            'content-range': `bytes ${start}-${end}/${data.length}`,
          },
        });
      }
      return new Response(data, { headers: { 'content-type': type, 'accept-ranges': 'bytes' } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

// ------------------------------------------------------------------ windows

let worker = null;   // hidden: microphone + Whisper
let overlay = null;  // the small pill at the bottom of the screen
let tray = null;

const webPreferences = () => ({
  preload: path.join(__dirname, 'preload.js'),
  contextIsolation: true,
  nodeIntegration: false,
  backgroundThrottling: false,
});

function createWorker() {
  worker = new BrowserWindow({ show: false, width: 400, height: 300, webPreferences: webPreferences() });
  worker.loadURL('app://speakflow/src/worker.html');
  worker.webContents.on('console-message', (event) => {
    if (!app.isPackaged && event.level !== 'warning') console.log('[worker]', event.message);
  });
  worker.webContents.on('render-process-gone', () => {
    modelStatus = { state: 'error', message: 'Speech engine stopped. Restarting.' };
    refreshTray();
    worker.destroy();
    createWorker();
  });
}

function createOverlay() {
  overlay = new BrowserWindow({
    width: 320,
    height: 64,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: webPreferences(),
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setIgnoreMouseEvents(true);
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlay.loadURL('app://speakflow/src/overlay.html');
}

let hideTimer = null;

function showOverlay(mode, text, hideAfterMs) {
  if (!overlay || overlay.isDestroyed()) return;
  clearTimeout(hideTimer);
  // Put the pill on whichever screen the mouse is on.
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const { x, y, width, height } = display.workArea;
  const [w, h] = overlay.getSize();
  overlay.setPosition(Math.round(x + (width - w) / 2), Math.round(y + height - h - 24));
  overlay.showInactive();
  overlay.webContents.send('overlay:update', { mode, text });
  if (hideAfterMs) hideTimer = setTimeout(hideOverlay, hideAfterMs);
}

function hideOverlay() {
  if (!overlay || overlay.isDestroyed()) return;
  clearTimeout(hideTimer);
  overlay.webContents.send('overlay:update', { mode: '' });
  hideTimer = setTimeout(() => overlay.hide(), 160);
}

// ---------------------------------------------------------------- dashboard

let dashboard = null;

const sceneArgGiven = () => process.argv.includes('--scene');

function openDashboard() {
  if (dashboard && !dashboard.isDestroyed()) {
    dashboard.show();
    return dashboard.focus();
  }
  dashboard = new BrowserWindow({
    width: 1200,
    height: 860,
    minWidth: 980,
    minHeight: 640,
    show: false,
    title: 'SpeakFlow',
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 20, y: 18 },
    backgroundColor: '#070e18',
    webPreferences: webPreferences(),
  });
  dashboard.setMenuBarVisibility(false);
  const sceneArg = process.argv.indexOf('--scene');
  dashboard.loadURL('app://speakflow/src/dashboard.html' + (sceneArg !== -1 ? '?scene=' + Number(process.argv[sceneArg + 1]) : ''));
  if (!SHOT) dashboard.once('ready-to-show', () => dashboard.show());
  if (isMac && app.dock && !SHOT) app.dock.show();
  dashboard.on('closed', () => {
    dashboard = null;
    if (isMac && app.dock) app.dock.hide();
  });
}

function statusShort() {
  if (state === 'recording') return 'Listening';
  if (state === 'transcribing') return 'Transcribing';
  if (modelStatus.state !== 'ready') return modelStatusText();
  if (!hookRunning) return 'Needs Accessibility';
  return 'Ready';
}

function dashboardState() {
  return {
    settings,
    models: MODELS.map(({ id, name, note, multilingual }) => ({ id, name, note, multilingual })),
    hotkeys: HOTKEYS.map(({ id, label }) => ({ id, label })),
    languages: LANGUAGES,
    model: modelStatus,
    dictation: state,
    statusShort: statusShort(),
    needsAccess: modelStatus.state === 'ready' && !hookRunning,
    packaged: app.isPackaged,
    lastTranscript,
    stats: stats(),
    history: history.items.slice(0, 40).map(({ text, at }) => ({ text, at })),
  };
}

function sendToDashboard(channel, payload) {
  if (dashboard && !dashboard.isDestroyed()) dashboard.webContents.send(channel, payload);
}

function applySettings(patch) {
  const clean = {};
  if (HOTKEYS.some((h) => h.id === patch.hotkey)) clean.hotkey = patch.hotkey;
  if (LANGUAGES.some(([code]) => code === patch.language)) clean.language = patch.language;
  if (patch.background === 'video' || patch.background === 'classic') clean.background = patch.background;
  if (typeof patch.classicHue === 'string' && /^[a-z-]{1,30}$/.test(patch.classicHue)) clean.classicHue = patch.classicHue;
  if (typeof patch.launchAtLogin === 'boolean' && app.isPackaged) {
    app.setLoginItemSettings({ openAtLogin: patch.launchAtLogin });
    clean.launchAtLogin = patch.launchAtLogin;
  }
  const model = MODELS.find((m) => m.id === patch.model);
  if (model && model.id !== settings.model) {
    clean.model = model.id;
    if (worker) worker.webContents.send('worker:command', { type: 'load', model });
  }
  saveSettings(clean);
}

// --------------------------------------------------------------- dictation

let state = 'idle';            // idle | recording | transcribing
let recordingStartedAt = 0;
let modelStatus = { state: 'starting' };
let lastTranscript = '';
let hookRunning = false;
let dictationSource = 'hotkey'; // hotkey: paste into the focused app. dashboard: show in the window.

function modelStatusText() {
  switch (modelStatus.state) {
    case 'loading': return `Downloading speech model ${modelStatus.percent || 0}%`;
    case 'warming': return 'Preparing speech model';
    case 'ready': return 'Ready';
    case 'error': return 'Speech model failed to load';
    default: return 'Starting';
  }
}

function startDictation(source = 'hotkey') {
  if (state !== 'idle') return;
  if (modelStatus.state !== 'ready') {
    showOverlay(modelStatus.state === 'error' ? 'error' : 'busy', modelStatusText(), 1800);
    return;
  }
  state = 'recording';
  dictationSource = source;
  recordingStartedAt = Date.now();
  worker.webContents.send('worker:command', { type: 'start' });
  showOverlay('recording', 'Listening');
  refreshTray();
}

function stopDictation() {
  if (state !== 'recording') return;
  // A quick tap is almost always an accident, not a dictation.
  if (Date.now() - recordingStartedAt < 300) return cancelDictation();
  state = 'transcribing';
  worker.webContents.send('worker:command', { type: 'stop', language: settings.language });
  showOverlay('busy', 'Transcribing');
  refreshTray();
}

function cancelDictation() {
  if (state !== 'recording') return;
  state = 'idle';
  worker.webContents.send('worker:command', { type: 'cancel' });
  hideOverlay();
  refreshTray();
}

function pasteText(text) {
  const { uIOhook, UiohookKey } = require('uiohook-napi');
  // Remember what was on the clipboard so dictating does not wipe it.
  const saved = {
    text: clipboard.readText(),
    html: clipboard.readHTML(),
    image: clipboard.readImage(),
  };
  clipboard.writeText(text + ' ');
  setTimeout(() => {
    uIOhook.keyTap(UiohookKey.V, [isMac ? UiohookKey.Meta : UiohookKey.Ctrl]);
  }, 60);
  setTimeout(() => {
    if (!saved.image.isEmpty()) clipboard.writeImage(saved.image);
    else if (saved.text || saved.html) clipboard.write({ text: saved.text, html: saved.html });
    else clipboard.clear();
  }, 800);
}

function handleResult(result) {
  if (SELFTEST) {
    console.log('SELFTEST_RESULT ' + JSON.stringify(result));
    return app.exit(result.error ? 1 : 0);
  }
  if (state !== 'transcribing') return;
  state = 'idle';
  refreshTray();
  if (result.error) return showOverlay('error', result.error.slice(0, 60), 2500);
  if (!result.text) return showOverlay('error', 'Did not catch that', 1200);
  lastTranscript = result.text;
  addHistory(result.text, result.seconds);
  saveHistory();
  hideOverlay();
  if (dictationSource === 'dashboard') sendToDashboard('dash:transcript', result.text);
  else pasteText(result.text);
  refreshTray();
}

// ----------------------------------------------------------- global hotkey

function startHook() {
  if (hookRunning) return;
  const { uIOhook } = require('uiohook-napi');
  uIOhook.on('keydown', (e) => {
    const hotkey = currentHotkey().code;
    if (e.keycode === hotkey) startDictation();
    // Any other key while holding means a normal shortcut, not dictation.
    else if (state === 'recording') cancelDictation();
  });
  uIOhook.on('keyup', (e) => {
    if (e.keycode === currentHotkey().code) stopDictation();
  });
  try {
    uIOhook.start();
    hookRunning = true;
  } catch (err) {
    console.error('Could not start the keyboard listener:', err.message);
  }
  refreshTray();
}

// macOS only lets an app watch keys and paste once the user allows it
// under Privacy & Security > Accessibility.
function accessibilityGranted(prompt = false) {
  return !isMac || systemPreferences.isTrustedAccessibilityClient(prompt);
}

function waitForAccessibility() {
  if (accessibilityGranted(true)) return startHook();
  const timer = setInterval(() => {
    if (accessibilityGranted()) {
      clearInterval(timer);
      startHook();
    }
  }, 2000);
}

// --------------------------------------------------------------------- tray

function trayIcon() {
  const name = isMac ? 'trayTemplate.png' : 'tray-light.png';
  const image = nativeImage.createFromPath(path.join(ROOT, 'assets', name));
  if (isMac) image.setTemplateImage(true);
  return isMac ? image : image.resize({ width: 16, height: 16 });
}

function refreshTray() {
  sendToDashboard('dash:state', dashboardState());
  if (!tray) return;
  const hotkey = currentHotkey();
  let status = modelStatusText();
  if (modelStatus.state === 'ready') {
    if (!hookRunning) status = 'Waiting for Accessibility permission';
    else if (state === 'recording') status = 'Listening';
    else if (state === 'transcribing') status = 'Transcribing';
    else status = `Ready. Hold ${hotkey.label} and speak`;
  }
  tray.setToolTip('SpeakFlow: ' + status);

  const template = [
    { label: status, enabled: false },
    { label: 'Open SpeakFlow', click: openDashboard },
    {
      label: 'Add background videos',
      click: () => {
        fs.mkdirSync(userBackgroundsDir(), { recursive: true });
        shell.openPath(userBackgroundsDir());
      },
    },
    { type: 'separator' },
    {
      label: 'Hold to talk',
      submenu: HOTKEYS.map((h) => ({
        label: h.label,
        type: 'radio',
        checked: h.id === settings.hotkey,
        click: () => saveSettings({ hotkey: h.id }),
      })),
    },
    {
      label: 'Speech model',
      submenu: MODELS.map((m) => ({
        label: m.label,
        type: 'radio',
        checked: m.id === settings.model,
        click: () => applySettings({ model: m.id }),
      })),
    },
    {
      label: 'Language',
      enabled: currentModel().multilingual,
      submenu: LANGUAGES.map(([code, label]) => ({
        label,
        type: 'radio',
        checked: code === settings.language,
        click: () => saveSettings({ language: code }),
      })),
    },
    { type: 'separator' },
    {
      label: 'Copy last transcript',
      enabled: !!lastTranscript,
      click: () => clipboard.writeText(lastTranscript),
    },
    {
      label: 'Launch at login',
      type: 'checkbox',
      checked: settings.launchAtLogin,
      enabled: app.isPackaged,
      click: (item) => applySettings({ launchAtLogin: item.checked }),
    },
  ];
  if (isMac && !hookRunning) {
    template.push({
      label: 'Open Accessibility settings',
      click: () => shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'),
    });
  }
  template.push({ type: 'separator' }, { label: 'Quit SpeakFlow', click: () => app.quit() });
  tray.setContextMenu(Menu.buildFromTemplate(template));
}

// ---------------------------------------------------------------- self-test

// `npm run selftest -- path/to/file.wav` transcribes a 16 kHz mono 16-bit WAV
// and prints the result. It checks the speech engine without needing a
// microphone, the hotkey, or any permissions.
function readWav(file) {
  const buf = fs.readFileSync(file);
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Not a WAV file');
  }
  let pos = 12, fmt = null, data = null;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    if (id === 'fmt ') {
      fmt = {
        format: buf.readUInt16LE(pos + 8),
        channels: buf.readUInt16LE(pos + 10),
        rate: buf.readUInt32LE(pos + 12),
        bits: buf.readUInt16LE(pos + 22),
      };
    } else if (id === 'data') {
      data = buf.subarray(pos + 8, Math.min(pos + 8 + size, buf.length));
    }
    pos += 8 + size + (size % 2);
  }
  if (!fmt || !data) throw new Error('WAV file is missing audio data');
  if (fmt.format !== 1 || fmt.bits !== 16 || fmt.rate !== 16000) {
    throw new Error('Self-test needs 16 kHz, 16-bit PCM WAV');
  }
  const frames = Math.floor(data.length / 2 / fmt.channels);
  const samples = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < fmt.channels; c++) sum += data.readInt16LE((i * fmt.channels + c) * 2);
    samples[i] = sum / fmt.channels / 32768;
  }
  return samples;
}

// ---------------------------------------------------------------------- ipc

ipcMain.handle('settings:get', () => settings);

ipcMain.on('worker:status', (_e, status) => {
  if (status.state === 'booted') {
    return worker.webContents.send('worker:command', { type: 'load', model: currentModel() });
  }
  modelStatus = status;
  if (SELFTEST) {
    if (status.state === 'loading' && status.percent % 20 === 0) console.log(`downloading ${status.percent}%`);
    if (status.state === 'error') {
      console.log('SELFTEST_RESULT ' + JSON.stringify({ error: status.message }));
      return app.exit(1);
    }
    if (status.state === 'ready') {
      console.log('model ready on', status.device);
      const samples = readWav(process.argv[selftestIndex + 1]);
      worker.webContents.send('worker:command', { type: 'transcribe', samples, language: 'en' });
    }
    return;
  }
  if (status.state === 'error') console.error('Model error:', status.message);
  refreshTray();
});

ipcMain.on('worker:level', (_e, level) => {
  if (state !== 'recording') return;
  if (overlay && !overlay.isDestroyed()) overlay.webContents.send('overlay:update', { level });
  sendToDashboard('dash:level', level);
});

ipcMain.handle('dash:state', () => dashboardState());
ipcMain.on('dash:set', (_e, patch) => applySettings(patch || {}));
ipcMain.on('dash:toggle', () => {
  if (state === 'idle') startDictation('dashboard');
  else if (state === 'recording') stopDictation();
});
ipcMain.handle('dash:backgrounds', () => userBackgrounds());
ipcMain.on('dash:copy', (_e, text) => clipboard.writeText(String(text || '')));
ipcMain.on('dash:clear-history', () => {
  history.items = [];
  lastTranscript = '';
  saveHistory();
  refreshTray();
});
ipcMain.on('dash:open-accessibility', () => {
  accessibilityGranted(true);
  shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
});

ipcMain.on('worker:result', (_e, result) => handleResult(result));

// --------------------------------------------------------------------- boot

if (!SELFTEST && !SHOT && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(async () => {
    loadSettings();
    serveAppFiles();

    if (SHOT) {
      if (DEMO) demoHistory();
      else loadHistory();
      modelStatus = { state: 'ready', device: 'webgpu' };
      hookRunning = true;
      if (DEMO) lastTranscript = '';
      if (process.argv.includes('--classic')) settings.background = 'classic';
      if (process.argv.includes('--hue')) settings.classicHue = process.argv[process.argv.indexOf('--hue') + 1];
      else if (sceneArgGiven()) settings.background = 'video';
      openDashboard();
      dashboard.webContents.once('did-finish-load', () => {
        setTimeout(async () => {
          const image = await dashboard.webContents.capturePage();
          fs.writeFileSync(process.argv[shotIndex + 1], image.toPNG());
          app.exit(0);
        }, 6500);
      });
      return;
    }
    loadHistory();

    if (SELFTEST) {
      const modelArg = process.argv.indexOf('--model');
      if (modelArg !== -1) settings.model = process.argv[modelArg + 1];
      if (!currentModel()) {
        console.log('Unknown model. Choose one of: ' + MODELS.map((m) => m.id).join(', '));
        return app.exit(1);
      }
      return createWorker();
    }

    if (isMac && app.dock) app.dock.hide();
    // Only our own pages may use the microphone.
    session.defaultSession.setPermissionRequestHandler((wc, permission, done) => {
      done(permission === 'media' && wc.getURL().startsWith('app://speakflow/'));
    });
    if (isMac) await systemPreferences.askForMediaAccess('microphone');

    tray = new Tray(trayIcon());
    createWorker();
    createOverlay();
    refreshTray();
    waitForAccessibility();
    tray.on('double-click', openDashboard);
    openDashboard();
  });

  app.on('second-instance', openDashboard);
  app.on('activate', () => { if (!SELFTEST && !SHOT) openDashboard(); });
  // Tray apps keep running with no visible windows.
  app.on('window-all-closed', () => {});
  app.on('will-quit', () => {
    if (hookRunning) {
      try { require('uiohook-napi').uIOhook.stop(); } catch {}
    }
  });
}
