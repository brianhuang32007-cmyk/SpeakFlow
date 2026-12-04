// Runs the native floating button on macOS (scripts/macos-pill.swift).
//
// The floating button must never bring SpeakFlow to the front when clicked.
// A window owned by the Electron app cannot promise that: macOS activates the
// app on a click even when the window is a non-focusable panel. So on macOS
// the button is drawn by a small separate helper whose panel cannot activate
// anything. This file starts that helper and passes messages to and from it.
const { app } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const readline = require('readline');

let child = null;
let onEvent = () => {};

// Programs cannot be run from inside the packed app archive, so the helper
// lives in the unpacked folder next to it.
function binaryPath() {
  return path.join(app.getAppPath().replace('app.asar', 'app.asar.unpacked'), 'assets', 'bin', 'macos-pill');
}

const available = () => process.platform === 'darwin' && fs.existsSync(binaryPath());
const running = () => !!child;

function start(handler) {
  onEvent = handler;
  if (child || !available()) return running();
  try {
    child = spawn(binaryPath(), [], { stdio: ['pipe', 'pipe', 'ignore'] });
  } catch {
    child = null;
    return false;
  }
  const mine = child;
  readline.createInterface({ input: mine.stdout }).on('line', (line) => {
    try { onEvent(JSON.parse(line)); } catch {}
  });
  mine.stdin.on('error', () => {});
  mine.on('error', () => { if (child === mine) child = null; });
  mine.on('exit', () => {
    if (child !== mine) return;
    child = null;
    onEvent({ event: 'exit' });
  });
  return true;
}

function send(message) {
  if (child && child.stdin.writable) child.stdin.write(JSON.stringify(message) + '\n');
}

function stop() {
  if (!child) return;
  const mine = child;
  child = null; // so its exit is not reported as a crash
  try { mine.stdin.write('{"cmd":"quit"}\n'); mine.stdin.end(); } catch {}
  setTimeout(() => { try { mine.kill(); } catch {} }, 500);
}

module.exports = { available, running, start, send, stop };
