/* ==== TXNyxen Dev Studio — sonido, temas y vida ==== */
(function () {
  'use strict';

  var root = document.documentElement;
  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  /* ---------- Ajustes guardados en el navegador ---------- */
  var store = {
    get: function (k, d) {
      try { var v = localStorage.getItem('txs:' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; }
    },
    set: function (k, v) { try { localStorage.setItem('txs:' + k, JSON.stringify(v)); } catch (e) {} }
  };
  var THEMES = ['neon', 'amethyst', 'emerald', 'gold', 'ice'];
  var settings = {
    theme: store.get('theme', 'neon'),
    music: store.get('music', true),
    sfx: store.get('sfx', true),
    vol: store.get('vol', 60),
    particles: store.get('particles', true)
  };
  if (THEMES.indexOf(settings.theme) < 0) settings.theme = 'neon';
  settings.vol = Math.max(0, Math.min(100, Number(settings.vol) || 0));
  settings.music = !!settings.music;
  settings.sfx = !!settings.sfx;
  settings.particles = !!settings.particles;

  /* ---------- Motor de sonido (Web Audio, sin archivos externos) ---------- */
  var actx = null, master = null, musicBus = null, sfxBus = null, delayNode = null;
  function ensureAudio() {
    if (actx) {
      if (actx.state === 'suspended') { try { actx.resume().catch(function () {}); } catch (e) {} }
      return actx;
    }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { actx = new AC(); } catch (e) { actx = null; return null; }

    master = actx.createGain();
    master.gain.value = (settings.vol / 100) * 0.85;
    master.connect(actx.destination);

    musicBus = actx.createGain();
    musicBus.gain.value = 0;
    musicBus.connect(master);

    sfxBus = actx.createGain();
    sfxBus.gain.value = 1;
    sfxBus.connect(master);

    delayNode = actx.createDelay(1.0);
    delayNode.delayTime.value = 0.32;
    var fb = actx.createGain(); fb.gain.value = 0.25;
    var wet = actx.createGain(); wet.gain.value = 0.22;
    delayNode.connect(fb); fb.connect(delayNode);
    delayNode.connect(wet); wet.connect(musicBus);

    if (actx.state === 'suspended') { try { actx.resume().catch(function () {}); } catch (e) {} }
    return actx;
  }

  function sfxTone(freq, dur, type, vol, when, slideTo) {
    if (!actx || !settings.sfx) return;
    var t = actx.currentTime + (when || 0);
    var o = actx.createOscillator(), g = actx.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.08, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(sfxBus);
    o.start(t); o.stop(t + dur + 0.04);
  }

  var sfx = {
    hover: function () { sfxTone(1150, 0.045, 'triangle', 0.06); },
    click: function () { sfxTone(640, 0.06, 'square', 0.1); sfxTone(960, 0.09, 'square', 0.08, 0.055); },
    coin: function () { sfxTone(988, 0.09, 'square', 0.1); sfxTone(1319, 0.32, 'square', 0.09, 0.08); },
    theme: function () { [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) { sfxTone(f, 0.14, 'triangle', 0.09, i * 0.06); }); },
    on: function () { sfxTone(523, 0.12, 'square', 0.08, 0, 1046); },
    off: function () { sfxTone(523, 0.12, 'square', 0.08, 0, 261); },
    intro: function () {
      sfxTone(196, 0.55, 'triangle', 0.07, 0, 98);
      [392, 523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) { sfxTone(f, 0.24, 'triangle', 0.09, 0.08 + i * 0.085); });
      sfxTone(1567.98, 0.55, 'sine', 0.06, 0.56);
      sfxTone(2093, 0.7, 'sine', 0.04, 0.68);
    }
  };

  /* ---------- Música chiptune generada en vivo ---------- */
  var STEP_DUR = 60 / 104 / 2; // una corchea a 104 BPM
  var ARP = [
    [69, 72, 76, 81, 76, 72, 69, 72], // La menor
    [65, 69, 72, 77, 72, 69, 72, 69], // Fa
    [72, 76, 79, 76, 72, 67, 72, 76], // Do
    [67, 71, 74, 79, 74, 71, 74, 71]  // Sol
  ];
  var BASS = [45, 41, 48, 43];
  var musicTimer = null, nextStepTime = 0, stepIdx = 0, hatBuf = null;

  function midiHz(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  function musicNote(freq, t, dur, type, vol, send) {
    var o = actx.createOscillator(), g = actx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(musicBus);
    if (send && delayNode) g.connect(delayNode);
    o.start(t); o.stop(t + dur + 0.05);
  }

  function hat(t, vol) {
    if (!hatBuf) {
      var len = Math.floor(actx.sampleRate * 0.05);
      hatBuf = actx.createBuffer(1, len, actx.sampleRate);
      var d = hatBuf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    var src = actx.createBufferSource(); src.buffer = hatBuf;
    var hp = actx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 6500;
    var g = actx.createGain(); g.gain.value = vol;
    src.connect(hp); hp.connect(g); g.connect(musicBus);
    src.start(t);
  }

  function scheduleStep(i, t) {
    var bar = Math.floor(i / 8), s = i % 8;
    if (!(bar === 2 && s === 5)) musicNote(midiHz(ARP[bar][s]), t, STEP_DUR * 1.7, 'triangle', 0.2, true);
    if (s === 0 || s === 4) musicNote(midiHz(BASS[bar] + 12), t, STEP_DUR * 1.8, 'sine', 0.26, false);
    if (s === 0) musicNote(midiHz(BASS[bar]), t, STEP_DUR * 3.4, 'triangle', 0.16, false);
    if (s % 2 === 1) hat(t, 0.05);
  }

  function startMusic() {
    if (!settings.music || !ensureAudio() || musicTimer) return;
    musicBus.gain.cancelScheduledValues(actx.currentTime);
    musicBus.gain.setTargetAtTime(0.6, actx.currentTime, 0.35);
    stepIdx = 0;
    nextStepTime = actx.currentTime + 0.1;
    musicTimer = setInterval(function () {
      if (!actx) return;
      while (nextStepTime < actx.currentTime + 0.22) {
        scheduleStep(stepIdx, nextStepTime);
        stepIdx = (stepIdx + 1) % 32;
        nextStepTime += STEP_DUR;
      }
    }, 45);
  }

  function stopMusic() {
    if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
    if (actx && musicBus) musicBus.gain.setTargetAtTime(0, actx.currentTime, 0.2);
  }

  function unlockAudio() {
    if (!ensureAudio()) return;
    if (settings.music) startMusic();
  }
  ['pointerdown', 'keydown'].forEach(function (ev) {
    window.addEventListener(ev, unlockAudio, { passive: true });
  });

  /* ---------- Intro estilo vídeo ---------- */
  var intro = $('intro');
  var introSkip = $('intro-skip');
  var replayIntroBtn = $('replay-intro');
  var introDone = false;
  var introPlayedSound = false;

  function playIntroSoundOnce() {
    if (introPlayedSound || !intro || introDone) return;
    if (!settings.sfx) { introPlayedSound = true; intro.classList.add('hint-off'); return; }
    ensureAudio();
    if (!actx) { introPlayedSound = true; return; }
    // Se programa aunque el contexto esté arrancando; sonará al reanudarse
    introPlayedSound = true;
    sfx.intro();
    intro.classList.add('hint-off');
  }

  function finishIntro() {
    if (!intro || introDone) return;
    introDone = true;
    try { sessionStorage.setItem('txs:introSeen', '1'); } catch (e) {}
    root.classList.remove('intro-lock');
    root.classList.remove('intro-pending');
    intro.classList.remove('run');
    intro.classList.add('out');
    var cleaned = false;
    var cleanup = function () {
      if (cleaned) return;
      cleaned = true;
      intro.style.display = 'none';
      intro.classList.remove('out');
    };
    intro.addEventListener('animationend', function (e) {
      if (e.target === intro) cleanup();
    });
    setTimeout(cleanup, 950);
  }

  function startIntro() {
    if (!intro) return;
    introDone = false;
    introPlayedSound = false;
    root.classList.add('intro-pending');
    root.classList.add('intro-lock');
    intro.style.display = '';
    intro.classList.remove('out', 'hint-off');
    // Reinicia la animación
    intro.classList.remove('run');
    void intro.offsetWidth;
    intro.classList.add('run');
    // Auto-cierre (como un vídeo corto)
    clearTimeout(startIntro._t);
    startIntro._t = setTimeout(finishIntro, 3900);
  }

  if (intro && root.classList.contains('intro-pending')) {
    root.classList.add('intro-lock');
    // Arranca la animación en el siguiente frame
    requestAnimationFrame(function () {
      intro.classList.add('run');
      startIntro._t = setTimeout(finishIntro, 3900);
    });
    // Primer toque/clic: activa sonido (unlockAudio ya corre) y reproduce el jingle de intro
    var introUnlock = function () { playIntroSoundOnce(); };
    window.addEventListener('pointerdown', introUnlock, { passive: true });
    window.addEventListener('keydown', introUnlock);
  }

  if (introSkip) {
    introSkip.addEventListener('click', function (e) {
      e.stopPropagation();
      ensureAudio();
      sfx.click();
      finishIntro();
    });
  }

  // Clic en cualquier parte de la intro: activa el sonido (el botón Saltar y el timer la cierran)
  if (intro) {
    intro.addEventListener('click', function (e) {
      if (e.target && e.target.closest && e.target.closest('#intro-skip')) return;
      playIntroSoundOnce();
    });
  }

  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && intro && !introDone && root.classList.contains('intro-lock')) finishIntro();
  });

  if (replayIntroBtn) {
    replayIntroBtn.addEventListener('click', function () {
      try { sessionStorage.removeItem('txs:introSeen'); } catch (e) {}
      window.scrollTo(0, 0);
      startIntro();
    });
  }
  /* ---------- Interfaz y ajustes ---------- */
  function $(id) { return document.getElementById(id); }
  var soundBtn = $('sound-btn'), soundLabel = $('sound-label');
  var optMusic = $('opt-music'), optSfx = $('opt-sfx'), optVol = $('opt-vol'), optParticles = $('opt-particles');

  function soundOn() { return settings.music || settings.sfx; }

  function updateUI() {
    if (soundBtn) {
      soundBtn.classList.toggle('off', !soundOn());
      soundBtn.setAttribute('aria-pressed', soundOn() ? 'true' : 'false');
    }
    if (soundLabel) soundLabel.textContent = soundOn() ? 'Sonido' : 'Sin sonido';
    if (optMusic) optMusic.checked = settings.music;
    if (optSfx) optSfx.checked = settings.sfx;
    if (optVol) optVol.value = settings.vol;
    if (optParticles) optParticles.checked = settings.particles;
    var sw = document.querySelectorAll('.swatch');
    Array.prototype.forEach.call(sw, function (b) {
      var on = b.getAttribute('data-theme') === settings.theme;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  if (soundBtn) {
    soundBtn.addEventListener('click', function () {
      if (soundOn()) {
        sfx.off();
        settings.music = false; settings.sfx = false;
        stopMusic();
      } else {
        settings.music = true; settings.sfx = true;
        ensureAudio();
        startMusic();
        sfx.on();
      }
      store.set('music', settings.music);
      store.set('sfx', settings.sfx);
      updateUI();
    });
  }
  if (optMusic) optMusic.addEventListener('change', function () {
    settings.music = optMusic.checked;
    store.set('music', settings.music);
    if (settings.music) { ensureAudio(); startMusic(); } else { stopMusic(); }
    updateUI();
  });
  if (optSfx) optSfx.addEventListener('change', function () {
    settings.sfx = optSfx.checked;
    store.set('sfx', settings.sfx);
    if (settings.sfx) { ensureAudio(); sfx.on(); }
    updateUI();
  });
  if (optVol) optVol.addEventListener('input', function () {
    settings.vol = Math.max(0, Math.min(100, Number(optVol.value) || 0));
    store.set('vol', settings.vol);
    if (actx && master) master.gain.setTargetAtTime((settings.vol / 100) * 0.85, actx.currentTime, 0.02);
  });
  if (optParticles) optParticles.addEventListener('change', function () {
    settings.particles = optParticles.checked;
    store.set('particles', settings.particles);
  });

  /* ---------- Temas de colores ---------- */
  function currentPalette() {
    var cs = getComputedStyle(root);
    var cols = [];
    ['--c1', '--c2', '--c3', '--c4'].forEach(function (v) {
      var c = cs.getPropertyValue(v).trim();
      if (c) cols.push(c);
    });
    return cols.length ? cols : ['#22d3ee', '#a855f7', '#f472b6', '#fbbf24'];
  }
  var palette = currentPalette();

  function applyTheme(id, silent) {
    if (THEMES.indexOf(id) < 0) id = 'neon';
    settings.theme = id;
    root.dataset.theme = id;
    store.set('theme', id);
    palette = currentPalette();
    updateUI();
    if (!silent) sfx.theme();
  }

  Array.prototype.forEach.call(document.querySelectorAll('.swatch'), function (b) {
    b.addEventListener('click', function () { applyTheme(b.getAttribute('data-theme'), false); });
  });

  /* ---------- Partículas de fondo (canvas) ---------- */
  var canvas = $('bg-canvas');
  var c2d = canvas && canvas.getContext ? canvas.getContext('2d') : null;
  var W = 0, H = 0, parts = [];
  function resize() {
    if (!canvas || !c2d) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    c2d.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function spawn(initial) {
    return {
      x: Math.random() * W,
      y: initial ? Math.random() * H : H + 12,
      s: Math.random() * 4 + 2,
      vy: -(Math.random() * 0.35 + 0.12),
      tw: Math.random() * Math.PI * 2,
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.03,
      ci: Math.floor(Math.random() * 4)
    };
  }
  function seedParts() {
    var n = reduceMotion ? 0 : Math.max(18, Math.min(64, Math.round((W * H) / 26000)));
    parts = [];
    for (var i = 0; i < n; i++) parts.push(spawn(true));
  }
  var lastT = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    if (!c2d) return;
    var dt = Math.min(48, now - (lastT || now));
    lastT = now;
    c2d.clearRect(0, 0, W, H);
    if (!settings.particles || reduceMotion) return;
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      p.y += p.vy * dt * 0.06;
      p.x += Math.sin(now / 1400 + p.tw) * 0.18;
      p.rot += p.vr;
      if (p.y < -16) { parts[i] = spawn(false); continue; }
      if (p.x < -16) p.x = W + 12; else if (p.x > W + 16) p.x = -12;
      var col = palette[p.ci % palette.length];
      c2d.save();
      c2d.translate(p.x, p.y);
      c2d.rotate(p.rot);
      c2d.globalAlpha = 0.28 + 0.3 * (0.5 + 0.5 * Math.sin(now / 650 + p.tw));
      c2d.fillStyle = col;
      c2d.shadowColor = col;
      c2d.shadowBlur = 12;
      c2d.fillRect(-p.s / 2, -p.s / 2, p.s, p.s);
      c2d.restore();
    }
  }
  if (canvas && c2d) {
    resize();
    seedParts();
    window.addEventListener('resize', function () { resize(); seedParts(); });
    requestAnimationFrame(frame);
  }

  /* ---------- Texto con efecto máquina de escribir ---------- */
  var typedEl = $('typed');
  var PHRASES = [
    'Archivos y herramientas para la comunidad.',
    'Gamer de corazón, creador por pasión.',
    'Minecraft, código y creatividad.',
    'Hecho a mano y compartido gratis.'
  ];
  if (typedEl) {
    if (reduceMotion) {
      typedEl.textContent = PHRASES[0];
    } else {
      var pi = 0, ci = 0, del = false;
      (function typeLoop() {
        var full = PHRASES[pi];
        ci += del ? -1 : 1;
        typedEl.textContent = full.slice(0, ci);
        var wait = del ? 28 : 55;
        if (!del && ci >= full.length) { del = true; wait = 1800; }
        else if (del && ci <= 0) { del = false; pi = (pi + 1) % PHRASES.length; wait = 350; }
        setTimeout(typeLoop, wait);
      })();
    }
  }

  /* ---------- Imagen principal: inclinación 3D y sorpresa ---------- */
  var heroArt = $('hero-art'), heroTilt = $('hero-tilt'), heroImg = $('hero-img'), bubble = $('bubble');
  var canHover = !!(window.matchMedia && window.matchMedia('(hover: hover)').matches);
  if (heroArt && heroTilt && canHover && !reduceMotion) {
    heroArt.addEventListener('pointermove', function (e) {
      var r = heroArt.getBoundingClientRect();
      var px = (e.clientX - r.left) / r.width - 0.5;
      var py = (e.clientY - r.top) / r.height - 0.5;
      heroTilt.style.transform = 'perspective(900px) rotateY(' + (px * 14).toFixed(2) + 'deg) rotateX(' + (-py * 12).toFixed(2) + 'deg) scale(1.02)';
    });
    heroArt.addEventListener('pointerleave', function () { heroTilt.style.transform = ''; });
  }

  function burst(x, y, n) {
    if (reduceMotion) return;
    for (var i = 0; i < n; i++) {
      (function (idx) {
        var col = palette[idx % palette.length];
        var d = document.createElement('span');
        d.className = 'spark';
        d.style.left = x + 'px';
        d.style.top = y + 'px';
        d.style.background = col;
        d.style.boxShadow = '0 0 10px ' + col;
        document.body.appendChild(d);
        var ang = Math.random() * Math.PI * 2;
        var dist = 60 + Math.random() * 140;
        var dx = Math.cos(ang) * dist;
        var dy = Math.sin(ang) * dist - 40;
        var rot = Math.random() * 360 - 180;
        var anim = d.animate([
          { transform: 'translate(-50%,-50%) scale(1) rotate(0deg)', opacity: 0.95 },
          { transform: 'translate(calc(-50% + ' + dx.toFixed(1) + 'px), calc(-50% + ' + dy.toFixed(1) + 'px)) scale(.35) rotate(' + rot.toFixed(0) + 'deg)', opacity: 0 }
        ], { duration: 700 + Math.random() * 450, easing: 'cubic-bezier(.2,.7,.3,1)' });
        anim.onfinish = function () { if (d.parentNode) d.parentNode.removeChild(d); };
      })(i);
    }
  }

  var bubbleTimer = null;
  var BUBBLES = ['¡GG! 💜', '¡Hola, gamer! 🎮', '¡Gracias por pasarte! ✨', '¡Toma pixel! 🟦', '¡A crear se ha dicho! 🛠️'];
  if (heroImg) {
    heroImg.addEventListener('click', function () {
      ensureAudio();
      sfx.coin();
      var r = heroImg.getBoundingClientRect();
      burst(r.left + r.width / 2, r.top + r.height / 2, 22);
      if (bubble) {
        bubble.textContent = BUBBLES[Math.floor(Math.random() * BUBBLES.length)];
        bubble.classList.add('show');
        clearTimeout(bubbleTimer);
        bubbleTimer = setTimeout(function () { bubble.classList.remove('show'); }, 1400);
      }
    });
  }

  /* ---------- Soniditos al pasar y al hacer clic ---------- */
  var lastHover = null;
  document.addEventListener('pointerover', function (e) {
    if (!e.target || !e.target.closest) return;
    var t = e.target.closest('a, button, .card, .proj, .gh-card');
    if (!t || t === lastHover) return;
    lastHover = t;
    if (actx) sfx.hover();
  });
  document.addEventListener('pointerout', function (e) {
    if (!lastHover || !e.relatedTarget) { lastHover = null; return; }
    if (lastHover.contains && !lastHover.contains(e.relatedTarget)) lastHover = null;
  });
  document.addEventListener('click', function (e) {
    if (!e.target || !e.target.closest) return;
    // Botones de "invítame a un café": moneditas + confeti dorado
    var coffee = e.target.closest('.js-coffee');
    if (coffee) {
      ensureAudio();
      sfx.coin();
      var r = coffee.getBoundingClientRect();
      for (var k = 0; k < 3; k++) {
        (function (kk) {
          setTimeout(function () { burst(r.left + r.width * (0.25 + 0.25 * kk), r.top + r.height / 2, 9); }, kk * 110);
        })(k);
      }
      return;
    }
    var t = e.target.closest('a, button');
    if (!t || t.hasAttribute('data-silent') || t.closest('.hero-art')) return;
    sfx.click();
  });

  /* ---------- Aparición al hacer scroll ---------- */
  var reveals = document.querySelectorAll('.reveal');
  function showAll() {
    Array.prototype.forEach.call(reveals, function (el) { el.classList.add('in'); });
  }
  if ('IntersectionObserver' in window && !reduceMotion) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      });
    }, { threshold: 0.12 });
    Array.prototype.forEach.call(reveals, function (el) { io.observe(el); });
  } else {
    showAll();
  }

  /* ---------- Contadores animados ---------- */
  function animateCount(el) {
    var target = Number(el.getAttribute('data-count'));
    var suffix = el.getAttribute('data-suffix') || '';
    if (!isFinite(target)) return;
    var t0 = performance.now(), dur = 900;
    function tick(t) {
      var p = Math.min(1, (t - t0) / dur);
      var e = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(target * e) + suffix;
      if (p < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }
  var nums = document.querySelectorAll('.stat-num[data-count]');
  if ('IntersectionObserver' in window && !reduceMotion) {
    var numObs = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { animateCount(en.target); numObs.unobserve(en.target); }
      });
    }, { threshold: 0.5 });
    Array.prototype.forEach.call(nums, function (n) { numObs.observe(n); });
  } else {
    Array.prototype.forEach.call(nums, animateCount);
  }

  /* ---------- Enlace activo en la barra ---------- */
  var navLinks = Array.prototype.slice.call(document.querySelectorAll('.mainnav a[href^="#"]'));
  if ('IntersectionObserver' in window && navLinks.length) {
    var spy = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        navLinks.forEach(function (a) {
          a.classList.toggle('active', a.getAttribute('href') === '#' + en.target.id);
        });
      });
    }, { rootMargin: '-38% 0px -55% 0px' });
    ['inicio', 'sobre-mi', 'hago', 'proyectos', 'apoyame', 'personaliza', 'contacto'].forEach(function (id) {
      var s = document.getElementById(id);
      if (s) spy.observe(s);
    });
  }

  /* ---------- Botón flotante de café: aparecer tras bajar un poco ---------- */
  var fab = document.querySelector('.fab-coffee');
  if (fab) {
    var updateFab = function () {
      fab.classList.toggle('show', window.scrollY > 320);
    };
    window.addEventListener('scroll', updateFab, { passive: true });
    updateFab();
  }

  /* ---------- Año y estado inicial ---------- */
  var yearEl = $('year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
  updateUI();
})();
