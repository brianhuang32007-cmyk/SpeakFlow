<p align="center"><img src="assets/logo.png" width="140" alt="SpeakFlow logo"></p>

<h1 align="center">SpeakFlow</h1>

<p align="center">
Free, open source voice dictation for your desktop.<br>
Hold a key or click a button, speak, and your words are typed into whatever app you are using.
</p>

<p align="center"><img src="docs/dashboard.png" width="860" alt="The SpeakFlow dashboard over the forest background"></p>

SpeakFlow is an open source take on tools like Wispr Flow, with no subscription,
no account and no API key. Speech is turned into text on your own computer by
OpenAI's open Whisper model, so your audio never leaves your machine.

- Works in any app that accepts paste: chat, email, documents, the terminal
- Speech recognition runs locally, and works offline once the model is downloaded
- A keyboard shortcut you choose, or a floating button that stays on screen
- Optional polish through the AI you already use (Claude or ChatGPT)
- Built with Electron. Developed and tested on macOS; Windows and Linux builds
  are set up but have not been tested yet

## What it looks like

### The dashboard

The dashboard opens when SpeakFlow starts, and again from **Open SpeakFlow** in
the menu bar icon. Everything is on one page: your shortcut, the speech model,
your AI connections, recent transcripts and a few options. The headline always
tells you how to start dictating.

The background is real footage that cycles through a beach at sunset, sunlight
in a forest, and the old town of Bruges from the air. Click the scene name to
skip to the next one.

### A plain background, if you prefer

<p align="center"><img src="docs/classic.png" width="860" alt="The dashboard with the Classic background in the Sunrise colors"></p>

Switch from **Scenes** to **Classic** at the top for a clean two-color
background with no video. There are six color themes: Sunrise, Aurora,
Twilight, Ember, Ocean and Blossom.

### Shortcut, speech model and AI

<p align="center"><img src="docs/cards.png" width="860" alt="The Shortcut, Speech model and Connect AI cards"></p>

- **Shortcut.** Click **Set**, press one key or up to three together, then
  **Save**. Choose **Hold** to speak while the keys are down, or **Toggle** to
  press once to start and again to finish. A shortcut needs at least one of
  Option, Command, Control, Shift or a function key, so a plain letter can
  never start dictation by accident.
- **Speech model.** Three sizes of Whisper, from fastest to most accurate. All
  of them run on your computer. The Large model also understands 99 languages.
- **Connect AI.** Link Claude, ChatGPT, or both, and choose which one to use.
  Neither needs an API key (details below).

### The floating button

<p align="center"><img src="docs/floating-button.png" width="640" alt="The floating button when idle, listening and transcribing"></p>

Turn on **Floating button** in Options to get a small pill that stays above
your other apps. Click it to start, click it again to finish, and drag it
anywhere on any screen. It shows what SpeakFlow is doing: ready, listening or
transcribing. On macOS it is a small native helper, so clicking it never pulls
SpeakFlow in front of the app you are typing in.

## How to use it

1. Start SpeakFlow. A microphone icon appears in the menu bar (macOS) or the
   system tray (Windows, Linux), and the dashboard opens.
2. The first launch downloads the speech model (about 200 MB for the default,
   one time).
3. Click into any text box, hold **Right Option** (Right Alt on Windows and
   Linux), speak, and release. The text appears where your cursor is.

Recent dictations are listed in the dashboard with a copy button for each.
They are saved on your computer only.

## How it works

1. While you hold the shortcut, or after you click the floating button,
   SpeakFlow records your microphone.
2. When you stop, the recording goes to Whisper running locally on your
   graphics chip (through WebGPU). On a recent Mac a short sentence takes well
   under a second.
3. The text is pasted where your cursor is, and whatever was on your clipboard
   is put back.

Nothing in that path uses the internet.

### Optional: polish with AI

Whisper writes down exactly what you said. If you turn on **Polish with AI**
in Options, the text then goes through the AI you connected, which removes
filler words, applies your spoken corrections ("Tuesday, no, Wednesday") and
fixes punctuation before it is typed.

- It is off by default.
- Only the text is sent, never audio.
- Dictations of a few words skip it, and if the AI is slow or fails, the
  original text is typed instead.

### Connecting an AI

- **Claude** goes through the Claude Code command-line tool that is already
  installed and signed in on your computer.
- **GPT** uses OpenAI's "Sign in with ChatGPT" in your browser and runs on your
  own ChatGPT plan.

Neither needs an API key, and both can be connected at once.

## Models

| Model | Languages | Download | Notes |
| --- | --- | --- | --- |
| Base | English | about 200 MB | Default. Fastest. |
| Small | English | about 600 MB | More accurate. |
| Large v3 Turbo | 99 languages | about 850 MB | Most accurate. |

Models come from the `onnx-community` Whisper repositories on Hugging Face and
are cached after the first download.

## Run from source

You need [Node.js](https://nodejs.org) 20 or newer.

```
git clone https://github.com/brianhuang32007-cmyk/SpeakFlow.git
cd SpeakFlow
npm install
npm start
```

To build a standalone app:

```
npm run pack    # app only, in dist/
npm run dist    # installer (dmg, exe, or AppImage)
```

### macOS permissions

SpeakFlow asks for two permissions the first time it runs:

- **Microphone**, to hear you.
- **Accessibility** (System Settings > Privacy & Security > Accessibility), to
  notice your shortcut and paste the text for you.

Builds you make yourself are not signed with an Apple developer certificate.
If you rebuild the app, remove SpeakFlow from the Accessibility list and add it
again.

### Your own background videos

Choose **Add background videos** in the menu bar icon's menu and drop `.mp4` or
`.webm` files into the folder that opens. They join the rotation the next time
the dashboard opens.

## Privacy

- Audio is processed on your computer and is never saved or uploaded.
- Transcripts and settings are stored locally, in the app's data folder.
- Text leaves your computer only if you connect an AI and turn on Polish with
  AI, and then only to the provider you chose.
- A small activity log (events and timings, never your words) is kept locally
  to help trace problems.

## Credits and license

The code is MIT licensed. See [LICENSE](LICENSE).

The background clips are from Pexels and are used under the Pexels License,
not MIT. Credits are in
[assets/backgrounds/CREDITS.md](assets/backgrounds/CREDITS.md).

Speech recognition uses [Whisper](https://github.com/openai/whisper) through
[transformers.js](https://github.com/huggingface/transformers.js).
