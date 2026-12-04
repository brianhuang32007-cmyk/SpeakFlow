// Hidden page that does the two heavy jobs:
//   1. record the microphone at 16 kHz mono (what Whisper expects)
//   2. run Whisper locally, on the GPU through WebGPU when available
// Nothing here talks to a server except the one-time model download.
import { pipeline, env } from '/node_modules/@huggingface/transformers/dist/transformers.js';

const api = window.speakflow;
const SAMPLE_RATE = 16000;

env.allowLocalModels = false;
// Load the ONNX runtime files that ship with the app instead of a CDN.
env.backends.onnx.wasm.wasmPaths = new URL('/node_modules/onnxruntime-web/dist/', location.href).href;

let transcriber = null;
let loadedModel = null;
let loadingPromise = null;
let multilingual = false;

async function hasWebGPU() {
  try {
    return !!(navigator.gpu && (await navigator.gpu.requestAdapter()));
  } catch {
    return false;
  }
}

async function loadModel(model) {
  if (loadedModel === model.id && transcriber) return;
  if (loadingPromise) await loadingPromise.catch(() => {});
  if (loadedModel === model.id && transcriber) return;

  loadingPromise = (async () => {
    if (transcriber) {
      try { await transcriber.dispose(); } catch {}
      transcriber = null;
      loadedModel = null;
    }
    const gpu = await hasWebGPU();
    const files = new Map();
    let lastPercent = -1;
    api.sendStatus({ state: 'loading', model: model.id, percent: 0 });

    transcriber = await pipeline('automatic-speech-recognition', model.repo, {
      device: gpu ? 'webgpu' : 'wasm',
      dtype: gpu ? model.dtype : 'q8',
      progress_callback: (p) => {
        if (p.status !== 'progress' || !p.total) return;
        files.set(p.file, [p.loaded, p.total]);
        let loaded = 0, total = 0;
        for (const [l, t] of files.values()) { loaded += l; total += t; }
        const percent = Math.floor((loaded / total) * 100);
        if (percent !== lastPercent) {
          lastPercent = percent;
          api.sendStatus({ state: 'loading', model: model.id, percent });
        }
      },
    });
    multilingual = model.multilingual;
    loadedModel = model.id;

    // First run compiles GPU shaders; do it now so the first dictation is fast.
    api.sendStatus({ state: 'warming', model: model.id });
    await transcriber(new Float32Array(SAMPLE_RATE), options('en'));
    api.sendStatus({ state: 'ready', model: model.id, device: gpu ? 'webgpu' : 'wasm' });
  })();

  try {
    await loadingPromise;
  } catch (err) {
    transcriber = null;
    loadedModel = null;
    api.sendStatus({ state: 'error', model: model.id, message: String(err && err.message || err) });
  } finally {
    loadingPromise = null;
  }
}

function options(language) {
  const opts = { chunk_length_s: 30, stride_length_s: 5 };
  if (multilingual) {
    opts.task = 'transcribe';
    if (language && language !== 'auto') opts.language = language;
  }
  return opts;
}

// ---------------------------------------------------------------- recording

let stream = null;
let audioCtx = null;
let chunks = [];
let recording = false;
let peak = 0;

async function startRecording() {
  if (recording) return;
  recording = true;
  chunks = [];
  peak = 0;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true },
    });
    if (!recording) return releaseMic(); // key released before the mic opened
    audioCtx = new AudioContext({ sampleRate: SAMPLE_RATE });
    await audioCtx.audioWorklet.addModule('./recorder-worklet.js');
    if (!recording) return releaseMic();
    const source = audioCtx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(audioCtx, 'speakflow-recorder');
    let lastLevelAt = 0;
    node.port.onmessage = (e) => {
      if (!recording) return;
      const data = e.data;
      chunks.push(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = Math.abs(data[i]);
        sum += v * v;
        if (v > peak) peak = v;
      }
      const now = performance.now();
      if (now - lastLevelAt > 50) {
        lastLevelAt = now;
        api.sendLevel(Math.min(1, Math.sqrt(sum / data.length) * 6));
      }
    };
    source.connect(node);
  } catch (err) {
    recording = false;
    releaseMic();
    api.sendResult({ error: 'Microphone unavailable: ' + (err && err.message || err) });
  }
}

function releaseMic() {
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  if (audioCtx) audioCtx.close().catch(() => {});
  audioCtx = null;
}

function takeRecording() {
  recording = false;
  releaseMic();
  const length = chunks.reduce((n, c) => n + c.length, 0);
  const samples = new Float32Array(length);
  let offset = 0;
  for (const c of chunks) { samples.set(c, offset); offset += c.length; }
  chunks = [];
  return samples;
}

// ------------------------------------------------------------ transcription

function clean(text) {
  return text
    .replace(/\[[^\]]*\]/g, ' ')            // [BLANK_AUDIO], [MUSIC] ...
    .replace(/\((silence|music|blank audio|inaudible)\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function transcribe(samples, language) {
  if (!transcriber) throw new Error('The speech model is still loading.');
  const started = performance.now();
  const out = await transcriber(samples, options(language));
  const text = clean(Array.isArray(out) ? out.map((o) => o.text).join(' ') : out.text);
  return { text, ms: Math.round(performance.now() - started), seconds: samples.length / SAMPLE_RATE };
}

// ----------------------------------------------------------------- commands

api.onCommand(async (cmd) => {
  try {
    if (cmd.type === 'load') {
      await loadModel(cmd.model);
    } else if (cmd.type === 'start') {
      await startRecording();
    } else if (cmd.type === 'cancel') {
      takeRecording();
    } else if (cmd.type === 'stop') {
      const samples = takeRecording();
      // Too short or silent: Whisper invents text for silence, so skip it.
      if (samples.length < SAMPLE_RATE * 0.3 || peak < 0.01) {
        return api.sendResult({ text: '', skipped: true });
      }
      api.sendResult(await transcribe(samples, cmd.language));
    } else if (cmd.type === 'transcribe') {
      // Used by the self-test: samples come from a file instead of the mic.
      api.sendResult(await transcribe(new Float32Array(cmd.samples), cmd.language));
    }
  } catch (err) {
    api.sendResult({ error: String(err && err.message || err) });
  }
});

api.sendStatus({ state: 'booted' });
