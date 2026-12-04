// Animated dashboard background: five nature-and-sound scenes that cycle.
// Everything is drawn as thin, sharp line art on one canvas, so it stays
// crisp behind the type. While you dictate, the scenes move with your voice.
(function () {
  const canvas = document.getElementById('scene');
  const ctx = canvas.getContext('2d');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const SCENE_MS = 16000;  // how long each scene stays
  const FADE_MS = 1400;    // crossfade between scenes
  const HORIZON = 270;     // ground line, just above the cards

  const BLUE = '#5fb4dc';
  const DEEP = '#2f7fb4';
  const GREEN = '#63c7a2';
  const CORAL = '#ff8a5c';
  const PINK = '#f3a6bf';
  const SAND = '#e3c59a';

  let width = 0, height = 0;
  let level = 0;       // smoothed voice level, 0 to 1
  let targetLevel = 0;

  // Repeatable "random" numbers so each scene looks the same every time.
  const rnd = (i) => {
    const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  // Shapes stay low in the middle so the headline is never crowded.
  const valley = (x) => 0.45 + 0.55 * Math.min(1, Math.abs(x - width / 2) / (width * 0.36));

  function line(color, alpha, lineWidth = 1.5) {
    ctx.strokeStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = lineWidth;
  }

  function ground(color) {
    line(color, 0.5, 1);
    ctx.beginPath();
    ctx.moveTo(100, HORIZON + 0.5);
    ctx.lineTo(width, HORIZON + 0.5);
    ctx.stroke();
  }

  // 1. Shoreline: rolling waves drawn like a sound waveform, under a ringing sun.
  function shoreline(t, fade) {
    const sunX = width * 0.74, sunY = 146;
    line(SAND, 0.8 * fade);
    ctx.beginPath();
    ctx.arc(sunX, sunY, 30, 0, Math.PI * 2);
    ctx.stroke();
    for (let k = 0; k < 3; k++) {
      const p = (t * 0.22 + k / 3) % 1;
      line(SAND, 0.5 * (1 - p) * fade, 1);
      ctx.beginPath();
      ctx.arc(sunX, sunY, 30 + p * 70 * (1 + level), 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let i = 0; i < 7; i++) {
      const y0 = 178 + i * 21;
      const amp = (5 + i * 2.6) * (1 + level * 1.6);
      line(i % 2 ? DEEP : BLUE, (0.3 + i * 0.09) * fade, 1 + i * 0.12);
      ctx.beginPath();
      for (let x = 0; x <= width; x += 6) {
        const swell = 0.55 + 0.45 * Math.sin(x * 0.0042 - t * 0.5 + i * 1.3);
        const y = y0
          + Math.sin(x * (0.014 + i * 0.0016) - t * (1.1 + i * 0.13) + i) * amp * swell
          + Math.sin(x * 0.041 + t * 1.7 + i * 2) * amp * 0.18;
        x ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
  }

  // 2. Pine forest: treetops rise and fall like the bars of an equalizer.
  function pine(x, h, sway, color, alpha) {
    line(color, alpha);
    ctx.beginPath();
    ctx.moveTo(x, HORIZON);
    ctx.lineTo(x + sway * 0.3, HORIZON - h * 0.3);
    for (let j = 0; j < 3; j++) {
      const top = HORIZON - h + j * h * 0.22;
      const half = h * (0.13 + j * 0.065);
      const apexX = x + sway * (1 - j * 0.3);
      ctx.moveTo(x - half, top + h * 0.34);
      ctx.lineTo(apexX, top);
      ctx.lineTo(x + half, top + h * 0.34);
      ctx.closePath();
    }
    ctx.stroke();
  }

  function forest(t, fade) {
    ground(GREEN);
    for (let layer = 0; layer < 2; layer++) {
      const gap = layer ? 44 : 31;
      for (let i = 0, x = 112 + layer * 15; x < width + 20; i++, x += gap) {
        const beat = 0.8 + 0.2 * Math.sin(t * (1.4 + rnd(i) * 1.2) + i * 0.9) + level * 0.5 * rnd(i + 9);
        const h = (layer ? 70 + rnd(i + 40) * 95 : 45 + rnd(i) * 60) * valley(x) * beat;
        const sway = Math.sin(t * 0.9 + i * 0.5) * (3 + level * 6);
        pine(x, h, sway, layer ? GREEN : DEEP, (layer ? 0.75 : 0.55) * fade);
      }
    }
  }

  // 3. Wildflowers: stems sway and each bloom sends out rings of sound.
  function flowers(t, fade) {
    ground(GREEN);
    const count = Math.max(6, Math.floor((width - 120) / 92));
    for (let i = 0; i < count; i++) {
      const x = 130 + ((width - 170) * (i + 0.5 * rnd(i + 3))) / count;
      const h = (60 + rnd(i) * 95) * valley(x);
      const sway = Math.sin(t * 0.8 + i * 1.7) * (7 + level * 10);
      const headX = x + sway, headY = HORIZON - h;
      const petal = 9 + rnd(i + 20) * 7 + level * 4;
      const color = i % 3 === 1 ? PINK : CORAL;

      line(GREEN, 0.7 * fade);
      ctx.beginPath();
      ctx.moveTo(x, HORIZON);
      ctx.quadraticCurveTo(x, HORIZON - h * 0.5, headX, headY);
      ctx.moveTo(x + sway * 0.25, HORIZON - h * 0.42);
      ctx.quadraticCurveTo(x + 14, HORIZON - h * 0.52, x + 20 + sway * 0.3, HORIZON - h * 0.44);
      ctx.stroke();

      const petals = 5 + (i % 3);
      const spin = t * 0.25 * (i % 2 ? 1 : -1) + i;
      line(color, 0.9 * fade);
      for (let k = 0; k < petals; k++) {
        const a = spin + (k * Math.PI * 2) / petals;
        ctx.beginPath();
        ctx.ellipse(headX + Math.cos(a) * petal * 0.85, headY + Math.sin(a) * petal * 0.85, petal * 0.8, petal * 0.36, a, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.9 * fade;
      ctx.fillStyle = SAND;
      ctx.beginPath();
      ctx.arc(headX, headY, 2.6, 0, Math.PI * 2);
      ctx.fill();

      for (let k = 0; k < 2; k++) {
        const p = (t * 0.3 + rnd(i + 60) + k / 2) % 1;
        line(color, 0.45 * (1 - p) * fade, 1);
        ctx.beginPath();
        ctx.arc(headX, headY, petal * 1.9 + p * 34 * (1 + level), 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  // 4. Seashells: spirals draw themselves in, with the sound of the sea
  //    rippling out of each opening.
  function shell(cx, cy, size, rot, t, local, fade) {
    const b = 0.18, end = Math.PI * 5;
    const drawn = end * Math.min(1, local / 4.5);
    const radius = (theta) => size * Math.exp(b * (theta - end));
    const point = (theta, r) => [cx + Math.cos(theta + rot) * r, cy + Math.sin(theta + rot) * r];

    line(SAND, 0.9 * fade);
    ctx.beginPath();
    for (let theta = 0; theta <= drawn; theta += 0.06) {
      const [x, y] = point(theta, radius(theta));
      theta ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.stroke();

    line(SAND, 0.45 * fade, 1);
    ctx.beginPath();
    for (let theta = Math.PI * 2; theta <= drawn; theta += Math.PI / 5) {
      const r = radius(theta);
      const [x1, y1] = point(theta, r);
      const [x2, y2] = point(theta, r * Math.exp(-b * Math.PI * 2));
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();

    if (drawn < end) return;
    const [ox, oy] = point(end, size);
    const facing = end + rot;
    for (let k = 0; k < 3; k++) {
      const p = (t * 0.35 + k / 3) % 1;
      line(BLUE, 0.7 * (1 - p) * fade, 1.2);
      ctx.beginPath();
      ctx.arc(ox, oy, 10 + p * size * 0.9 * (1 + level), facing - 0.7, facing + 0.7);
      ctx.stroke();
    }
  }

  function seashells(t, fade, local) {
    line(SAND, 0.5 * fade, 1);
    ctx.setLineDash([2, 9]);
    ctx.beginPath();
    ctx.moveTo(100, HORIZON + 0.5);
    ctx.lineTo(width, HORIZON + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);
    shell(width * 0.2, 196, 62, Math.sin(t * 0.2) * 0.12 + 0.4, t, local, fade);
    shell(width * 0.83, 178, 80, Math.sin(t * 0.17 + 2) * 0.12 + 2.6, t, local - 0.8, fade);
    shell(width * 0.66, 226, 34, Math.sin(t * 0.25 + 4) * 0.15 + 1.2, t, local - 1.6, fade);
  }

  // 5. Rain on water: each drop lands and spreads into rings.
  function rain(t, fade) {
    const drops = 28;
    for (let i = 0; i < drops; i++) {
      const period = 3.2 + rnd(i) * 2.4;
      const clock = t / period + rnd(i + 7);
      const cycle = Math.floor(clock);
      const p = clock - cycle;
      const depth = rnd(i * 13 + cycle * 3);         // 0 far away, 1 close
      const x = 110 + rnd(i * 5 + cycle) * (width - 130);
      const y = 150 + depth * 150;
      const reach = (28 + depth * 62) * (1 + level * 0.9);

      if (p < 0.12) {
        const fall = p / 0.12;
        line(BLUE, 0.7 * fade, 1);
        ctx.beginPath();
        ctx.moveTo(x, y - 90 + fall * 78);
        ctx.lineTo(x, y - 90 + fall * 78 + 12);
        ctx.stroke();
        continue;
      }
      const spread = (p - 0.12) / 0.88;
      for (let k = 0; k < 3; k++) {
        const ring = spread - k * 0.16;
        if (ring <= 0) continue;
        line(k === 0 ? BLUE : DEEP, (1 - spread) * (0.6 + depth * 0.4) * fade, 1 + depth * 0.5);
        ctx.beginPath();
        ctx.ellipse(x, y, ring * reach, ring * reach * 0.3, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  const SCENES = [
    { name: 'Shoreline', draw: shoreline },
    { name: 'Pine forest', draw: forest },
    { name: 'Wildflowers', draw: flowers },
    { name: 'Seashells', draw: seashells },
    { name: 'Rain on water', draw: rain },
  ];

  let current = Number(new URLSearchParams(location.search).get('scene')) || 0;
  current = ((current % SCENES.length) + SCENES.length) % SCENES.length;
  let previous = -1;
  let sceneStart = performance.now();
  let lastFrame = 0;

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function show(index, now = performance.now()) {
    previous = current;
    current = ((index % SCENES.length) + SCENES.length) % SCENES.length;
    sceneStart = now;
    announce();
  }

  function announce() {
    window.dispatchEvent(new CustomEvent('scenechange', { detail: SCENES[current].name }));
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden || now - lastFrame < 30) return; // about 30 frames a second
    lastFrame = now;
    level += (targetLevel - level) * 0.25;

    const still = reduceMotion.matches;
    const elapsed = now - sceneStart;
    if (!still && elapsed > SCENE_MS) return show(current + 1, now);

    // With reduced motion each scene is a still picture that still changes.
    const t = still ? 4 : now / 1000;
    const local = still ? 99 : elapsed / 1000;
    const fadeIn = still ? 1 : Math.min(1, elapsed / FADE_MS);

    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (previous >= 0 && fadeIn < 1) SCENES[previous].draw(t, 1 - fadeIn, 99);
    SCENES[current].draw(t, fadeIn, local);
    ctx.globalAlpha = 1;
  }

  window.addEventListener('resize', resize);
  resize();
  requestAnimationFrame(frame);
  if (reduceMotion.matches) setInterval(() => show(current + 1), SCENE_MS);

  window.speakflowScenes = {
    next: () => show(current + 1),
    name: () => SCENES[current].name,
    setLevel: (value) => { targetLevel = Math.max(0, Math.min(1, value || 0)); },
  };
  announce();
})();
