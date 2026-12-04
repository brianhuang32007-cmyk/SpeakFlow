// Dashboard background: real nature footage that cycles, one clip after
// another with a soft crossfade. Three clips ship with the app; any videos the
// user adds to their backgrounds folder join the rotation.
(function () {
  const layers = [document.getElementById('bgA'), document.getElementById('bgB')];
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const FADE_LEAD = 1.3;     // seconds before a clip ends that the next one fades in
  const STILL_MS = 16000;    // with reduced motion, how long each still frame stays

  let clips = [
    { name: 'Beach at sunset', src: '../assets/backgrounds/beach.webm' },
    { name: 'Forest light', src: '../assets/backgrounds/forest.webm' },
    { name: 'Bruges at sunset', src: '../assets/backgrounds/town.webm' },
  ];

  let current = Number(new URLSearchParams(location.search).get('scene')) || 0;
  let front = 0;            // which of the two video layers is showing
  let switching = false;

  const wrap = (i) => ((i % clips.length) + clips.length) % clips.length;
  const announce = () =>
    window.dispatchEvent(new CustomEvent('scenechange', { detail: clips[current].name }));

  function show(index) {
    if (switching) return;
    switching = true;
    current = wrap(index);
    const next = layers[1 - front];
    const old = layers[front];

    const reveal = () => {
      next.removeEventListener('loadeddata', reveal);
      if (!reduceMotion.matches && !document.hidden && videoOn) next.play().catch(() => {});
      next.classList.add('on');
      old.classList.remove('on');
      front = 1 - front;
      switching = false;
      announce();
      setTimeout(() => { if (layers[1 - front] === old) old.pause(); }, 1600);
    };
    next.addEventListener('loadeddata', reveal);
    next.addEventListener('error', () => { switching = false; }, { once: true });
    next.src = clips[current].src;
    next.load();
  }

  for (const video of layers) {
    video.muted = true;
    video.playsInline = true;
    // Start the next clip just before this one runs out, so the two overlap.
    video.addEventListener('timeupdate', () => {
      if (video !== layers[front] || switching || !video.duration) return;
      if (video.duration - video.currentTime < FADE_LEAD) show(current + 1);
    });
    video.addEventListener('ended', () => { if (video === layers[front]) show(current + 1); });
  }

  // Do not decode video while the window is hidden.
  document.addEventListener('visibilitychange', () => {
    const video = layers[front];
    if (document.hidden) video.pause();
    else if (!reduceMotion.matches && videoOn) video.play().catch(() => {});
  });

  // Reduced motion: show a still frame from each clip instead of playing it.
  setInterval(() => { if (reduceMotion.matches && !document.hidden && videoOn) show(current + 1); }, STILL_MS);

  // Classic mode shows a plain background, so stop decoding video meanwhile.
  let videoOn = true;
  function setMode(mode) {
    const want = mode !== 'classic';
    if (want === videoOn) return;
    videoOn = want;
    if (!want) layers.forEach((v) => v.pause());
    else if (!reduceMotion.matches && !document.hidden) layers[front].play().catch(() => {});
  }

  window.speakflowScenes = {
    setMode,
    next: () => show(current + 1),
    name: () => clips[current].name,
  };

  current = wrap(current);
  front = 1;               // so the first clip loads into layer A
  show(current);

  // Add the user's own videos, if any, to the rotation.
  if (window.speakflow && window.speakflow.dash.backgrounds) {
    window.speakflow.dash.backgrounds().then((extra) => {
      if (Array.isArray(extra) && extra.length) clips = clips.concat(extra);
    });
  }
})();
