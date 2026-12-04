<p align="center"><img src="assets/logo.png" width="160" alt="SpeakFlow logo"></p>

# SpeakFlow

Free, open source voice dictation for your desktop. Hold a key, speak, let go,
and your words are typed into whatever app you are using.

- No subscription, no account, no API key
- Speech recognition (OpenAI's Whisper model) runs on your own computer
- Your audio never leaves your machine
- Works in any app that accepts paste
- macOS, Windows, and Linux (built with Electron)

<p align="center"><img src="docs/dashboard.png" width="820" alt="SpeakFlow dashboard"></p>

## How to use it

1. Start SpeakFlow. A microphone icon appears in the menu bar (macOS) or the
   system tray (Windows, Linux).
2. The first launch downloads the speech model (about 200 MB, one time).
3. Click into any text field, hold **Right Option** (Right Alt on Windows and
   Linux), speak, and release. The text appears where your cursor is.

The dashboard opens when SpeakFlow starts, and again from **Open SpeakFlow** in
the tray menu. Use it to change the hold-to-talk key, pick a bigger or
multilingual model, set the language, and see your recent transcripts. Transcripts are saved
on your computer only.

The dashboard background is real footage that cycles through three clips: a
beach at sunset, sunlight in a forest, and the old town of Bruges from the air. Click the scene name to skip to the next one. Prefer no
video? Switch from **Scenes** to **Classic** for a plain two-color background, with six
named color themes to choose from.

To use your own videos, choose **Add background videos** in the tray menu and
drop `.mp4` or `.webm` files into the folder that opens. They join the
rotation the next time the dashboard opens. Credits for the bundled clips are
in [assets/backgrounds/CREDITS.md](assets/backgrounds/CREDITS.md).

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
  notice the hold-to-talk key and paste the text for you.

Builds you make yourself are not signed with an Apple developer certificate.
If you rebuild the app, remove SpeakFlow from the Accessibility list and add it
again.

## Models

| Model | Languages | Download | Notes |
| --- | --- | --- | --- |
| Base | English | about 200 MB | Default. Fastest. |
| Small | English | about 600 MB | More accurate. |
| Large v3 Turbo | 99 languages | about 850 MB | Most accurate. |

Models come from the `onnx-community` Whisper repositories on Hugging Face and
are cached after the first download. Transcription uses your GPU through WebGPU
when available.

## More in the dashboard

- **Your own shortcut.** In the Shortcut card click Set, press one key or up
  to three together, then click Save. It needs at least one modifier or
  function key. Choose **Hold** to speak while the keys are down, or
  **Toggle** to press once to start and again to finish.
- **Floating button.** Turn it on in the Options card to get a small
  pill that stays on screen above your other apps. Click it to start and stop
  dictating, and drag it anywhere. On macOS it is a small native helper
  (`scripts/macos-pill.swift`), so clicking it never pulls SpeakFlow in front
  of the app you are typing in.
- **Connect AI (optional).** Link SpeakFlow to the AI you already use, for
  AI features in the app. Click Connect next to Claude or GPT, or
  both, then choose which one to use. Claude goes
  through the Claude Code CLI installed and signed in on your computer. GPT
  uses Sign in with ChatGPT in your browser and runs on your ChatGPT plan.
  Neither needs an API key.
- **Polish with AI (optional, off by default).** Speech is always turned into
  text on your own computer. With this switch on, that text then goes through
  the AI you connected, which removes filler words, applies your spoken
  corrections and fixes punctuation before it is typed. Only the text is
  sent, never audio, and if the AI is slow or fails the original text is used.

## License

MIT for the code. See [LICENSE](LICENSE). The background clips are from
Pexels under the Pexels License; see the credits file above.
