const DIFFICULTY_PRESETS = {
  easy: {
    gravity: 1220,
    flapVelocity: -415,
    baseSpeed: 195,
    maxSpeed: 315,
    speedPerScore: 3.1,
    baseGap: 222,
    minGap: 162,
    gapShrinkPerScore: 1.6,
    spawnInterval: 1.72,
    minSpawnInterval: 1.28,
  },
  normal: {
    gravity: 1420,
    flapVelocity: -455,
    baseSpeed: 235,
    maxSpeed: 385,
    speedPerScore: 4.5,
    baseGap: 192,
    minGap: 138,
    gapShrinkPerScore: 2.0,
    spawnInterval: 1.50,
    minSpawnInterval: 1.06,
  },
  pro: {
    gravity: 1620,
    flapVelocity: -495,
    baseSpeed: 285,
    maxSpeed: 460,
    speedPerScore: 5.5,
    baseGap: 168,
    minGap: 124,
    gapShrinkPerScore: 2.2,
    spawnInterval: 1.28,
    minSpawnInterval: 0.90,
  },
};

const FART_WORDS = ['PFFFFFF!', 'PRRRRRT!', 'BBRRRT!', 'TOOT!', 'PPFFTT!', 'PFFFT!'];
const MILESTONE_QUIPS = [
  'MITRON! +5',
  'SUPERPOWER!',
  'FULL TURBO!',
  'NON-STOP!',
  'SANSAD PRO!',
  'LEGENDARY!',
];
const PLAY_QUIPS = ['WAH!', 'MITRON!', 'BOOST!', 'VROOM!', 'AHEM!', 'OOPS!'];

const LANDMARK_SILHOUETTE = [
  // Relative shapes repeating across 900px tile
  { type: 'arch', x: 60, w: 72, h: 98 },       // India Gate vibe
  { type: 'dome', x: 185, w: 120, h: 78 },     // Rashtrapati / Parliament dome
  { type: 'tower', x: 350, w: 28, h: 152 },    // Qutub Minar vibe
  { type: 'building', x: 420, w: 96, h: 74 },
  { type: 'dome', x: 565, w: 88, h: 96 },
  { type: 'building', x: 690, w: 82, h: 66 },
  { type: 'tower', x: 810, w: 36, h: 122 },
];

export class FlappyModiEngine {
  constructor(canvas, audio, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.audio = audio;
    this.callbacks = callbacks;

    this.logicalH = 720;
    this.logicalW = 540;
    this.groundH = 92;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.state = 'start'; // start | playing | paused | dying | gameover
    this.difficulty = 'normal';
    this.score = 0;
    this.bestScore = 0;
    this.isNewBestThisRun = false;
    this.reviveUsed = false;
    this.invulnTimer = 0;

    this.time = 0;
    this.rafId = null;
    this.lastFrameTime = 0;
    this.hitStopTimer = 0;
    this.shakeTime = 0;
    this.shakeMag = 0;
    this.deathTimer = 0;
    this.gameOverVoicePlayed = false;

    // Parallax offsets
    this.scrollGround = 0;
    this.scrollClouds = 0;
    this.scrollCity = 0;
    this.scrollTrees = 0;
    this.scrollParliament = 0;

    // Player (Modi)
    this.modi = {
      x: 160,
      y: 300,
      vy: 0,
      rotation: 0,
      width: 96,
      height: 74,
      squashX: 1,
      squashY: 1,
      fartTimer: 0,
      quipCooldown: 4.5,
      deadGroundY: 500,
      spin: 0,
    };

    // World entities
    this.obstacles = [];
    this.clouds = [];
    this.farts = [];
    this.popups = [];
    this.particles = [];
    this.popBurst = null;
    this.spawnTimer = 0;
    this.lastGapCenter = 310;
    this.obstacleCount = 0;

    // Assets
    this.assets = {
      modiFly: null,
      modiDead: null,
      rahulKurta: null,
      rahulWave: null,
      rahulWalk: null,
      rahulCloseup: null,
      rahulBow: null,
      parliament: null,
      ground: null,
    };
    this.assetsReady = false;

    this._initAmbientClouds();
    this._loadAssets();
    this.resize();
  }

  _loadImage(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  async _loadAssets() {
    const [modiFly, modiDead, rahulKurta, rahulWave, rahulWalk, rahulCloseup, rahulBow, parliament, ground] = await Promise.all([
      this._loadImage('./assets/characters/modi-fly.png'),
      this._loadImage('./assets/characters/modi-dead.png'),
      this._loadImage('./assets/characters/rahul-obstacle.png'),
      this._loadImage('./assets/characters/rahul-wave.png'),
      this._loadImage('./assets/characters/rahul-walk.png'),
      this._loadImage('./assets/characters/rahul-closeup.png'),
      this._loadImage('./assets/characters/rahul-bow.png'),
      this._loadImage('./assets/backgrounds/parliament.png'),
      this._loadImage('./assets/backgrounds/ground.png'),
    ]);
    this.assets = { modiFly, modiDead, rahulKurta, rahulWave, rahulWalk, rahulCloseup, rahulBow, parliament, ground };
    this.assetsReady = true;
    this.callbacks.onAssetsReady?.();
  }

  _initAmbientClouds() {
    this.clouds = [
      { x: 60, y: 88, scale: 1.0, speed: 18 },
      { x: 260, y: 155, scale: 0.85, speed: 13 },
      { x: 460, y: 74, scale: 1.15, speed: 21 },
      { x: 680, y: 132, scale: 0.92, speed: 15 },
      { x: 890, y: 98, scale: 1.1, speed: 19 },
      { x: 1120, y: 175, scale: 0.78, speed: 14 },
    ];
  }

  setDifficulty(diff) {
    if (DIFFICULTY_PRESETS[diff]) {
      this.difficulty = diff;
    }
  }

  setBestScore(best) {
    this.bestScore = Math.max(0, Math.floor(Number(best) || 0));
  }

  resize() {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    const cssW = Math.max(320, Math.round(rect?.width || window.innerWidth));
    const cssH = Math.max(400, Math.round(rect?.height || window.innerHeight));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.round(cssW * this.dpr);
    this.canvas.height = Math.round(cssH * this.dpr);

    // Keep consistent 720 logical height; logical width adapts to aspect ratio
    this.logicalH = 720;
    this.logicalW = Math.max(400, Math.min(1280, Math.round((cssW / cssH) * this.logicalH)));

    // Position Modi comfortably center-left depending on viewport width
    const targetModiX = this.logicalW < 520 ? Math.round(this.logicalW * 0.25) : Math.round(Math.min(280, this.logicalW * 0.27));
    if (this.state === 'start') {
      this.modi.x = this.logicalW * 0.5;
      this.modi.y = this.logicalH * 0.44;
    } else {
      this.modi.x = targetModiX;
    }
    this.groundY = this.logicalH - this.groundH;
  }

  getPreset() {
    return DIFFICULTY_PRESETS[this.difficulty] || DIFFICULTY_PRESETS.normal;
  }

  getCurrentSpeed() {
    const p = this.getPreset();
    return Math.min(p.maxSpeed, p.baseSpeed + this.score * p.speedPerScore);
  }

  getCurrentGap() {
    const p = this.getPreset();
    return Math.max(p.minGap, p.baseGap - this.score * p.gapShrinkPerScore);
  }

  getCurrentSpawnInterval() {
    const p = this.getPreset();
    const ratio = (this.getCurrentSpeed() - p.baseSpeed) / Math.max(1, p.maxSpeed - p.baseSpeed);
    return p.spawnInterval + (p.minSpawnInterval - p.spawnInterval) * Math.min(1, ratio);
  }

  start() {
    if (this.rafId) return;
    this.lastFrameTime = performance.now();
    const tick = (now) => {
      const rawDt = (now - this.lastFrameTime) / 1000;
      this.lastFrameTime = now;
      const dt = Math.min(0.05, Math.max(0.001, rawDt));
      this.update(dt);
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  goHome() {
    this.audio.onGoHome();
    this.state = 'start';
    this.score = 0;
    this.isNewBestThisRun = false;
    this.reviveUsed = false;
    this.invulnTimer = 0;
    this.obstacles = [];
    this.farts = [];
    this.popups = [];
    this.particles = [];
    this.popBurst = null;
    this.hitStopTimer = 0;
    this.shakeTime = 0;
    this.modi.vy = 0;
    this.modi.rotation = 0;
    this.modi.squashX = 1;
    this.modi.squashY = 1;
    this.modi.x = this.logicalW * 0.5;
    this.modi.y = this.logicalH * 0.44;
    this.callbacks.onStateChange?.('start', { score: 0, bestScore: this.bestScore });
  }

  startGame() {
    this.audio.unlock();
    this.audio.onGameStart();
    this.state = 'playing';
    this.score = 0;
    this.isNewBestThisRun = false;
    this.reviveUsed = false;
    this.invulnTimer = 0;
    this.obstacles = [];
    this.farts = [];
    this.popups = [];
    this.particles = [];
    this.popBurst = null;
    this.hitStopTimer = 0;
    this.shakeTime = 0;
    this.deathTimer = 0;
    this.gameOverVoicePlayed = false;
    this.obstacleCount = 0;

    this.modi.x = this.logicalW < 520 ? Math.round(this.logicalW * 0.25) : Math.round(Math.min(280, this.logicalW * 0.27));
    this.modi.y = this.logicalH * 0.39;
    this.modi.vy = 0;
    this.modi.rotation = 0;
    this.modi.squashX = 1;
    this.modi.squashY = 1;
    this.modi.fartTimer = 1.6;
    this.modi.quipCooldown = 3.8;
    this.lastGapCenter = this.groundY * 0.48;
    this.spawnTimer = 0.85;

    this.callbacks.onStateChange?.('playing', { score: 0, bestScore: this.bestScore });
    // Friendly kickoff boost & puff!
    this.flap(true);
  }

  togglePause() {
    if (this.state === 'playing') {
      this.state = 'paused';
      this.audio.pauseBgm();
      this.callbacks.onStateChange?.('paused', { score: this.score, bestScore: this.bestScore });
      return true;
    }
    if (this.state === 'paused') {
      this.state = 'playing';
      this.audio.resumeBgm();
      this.lastFrameTime = performance.now();
      this.callbacks.onStateChange?.('playing', { score: this.score, bestScore: this.bestScore });
      return false;
    }
    return false;
  }

  flap(isStartBoost = false) {
    if (this.state !== 'playing') return;
    const p = this.getPreset();
    this.modi.vy = isStartBoost ? p.flapVelocity * 0.82 : p.flapVelocity;
    this.modi.rotation = -0.38;
    this.modi.squashX = 1.18;
    this.modi.squashY = 0.84;

    // Hilarious fart probability (always puff visually softly, random loud fart SFX!)
    const shouldBigFart = isStartBoost || Math.random() < 0.46;
    if (shouldBigFart) {
      this._spawnFartCloud(this.modi.x - 42, this.modi.y + 8, true);
      const played = this.audio.playFart(isStartBoost);
      if (played && (isStartBoost || Math.random() < 0.72)) {
        const word = FART_WORDS[Math.floor(Math.random() * FART_WORDS.length)];
        this._spawnPopup(word, this.modi.x - 42, this.modi.y - 34, '#ffe14d', 1.0);
      }
    } else {
      this._spawnFartCloud(this.modi.x - 38, this.modi.y + 10, false);
      this.audio.playFlap();
    }
  }

  _spawnFartCloud(x, y, big = true) {
    const count = big ? 4 : 2;
    for (let i = 0; i < count; i++) {
      this.farts.push({
        x: x - Math.random() * 14,
        y: y + (Math.random() - 0.5) * 18,
        vx: -95 - Math.random() * 75,
        vy: (Math.random() - 0.5) * 44 - (big ? 10 : 4),
        r: (big ? 14 : 9) + Math.random() * (big ? 16 : 8),
        life: 0,
        maxLife: (big ? 0.56 : 0.36) + Math.random() * 0.22,
        hue: i % 2 === 0 ? '#79d655' : '#9bea68',
        isPixelDrop: false,
      });
    }
    if (big) {
      for (let i = 0; i < 4; i++) {
        this.farts.push({
          x: x - 10,
          y: y + (Math.random() - 0.5) * 14,
          vx: -140 - Math.random() * 90,
          vy: (Math.random() - 0.5) * 95,
          r: 4 + Math.random() * 4,
          life: 0,
          maxLife: 0.42 + Math.random() * 0.18,
          hue: '#b9f578',
          isPixelDrop: true,
        });
      }
    }
  }

  _spawnPopup(text, x, y, color = '#ffe14d', scale = 1.0) {
    // Limit simultaneous comic popups for clarity
    if (this.popups.length > 5) this.popups.shift();
    this.popups.push({
      text,
      x,
      y,
      vy: -48,
      life: 0,
      maxLife: 0.85,
      color,
      scale,
      tilt: (Math.random() - 0.5) * 0.22,
    });
  }

  _spawnConfetti(x, y, count = 18) {
    const colors = ['#ffdf3b', '#ff7a29', '#38d39f', '#42c0ff', '#ff4d6d', '#ffffff'];
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 90 + Math.random() * 210;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 90,
        size: 6 + Math.random() * 6,
        color: colors[i % colors.length],
        life: 0,
        maxLife: 0.85 + Math.random() * 0.45,
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 10,
      });
    }
  }

  _spawnObstacle() {
    const gap = this.getCurrentGap();
    const minTop = 84;
    const maxBottomMargin = 84;
    const maxTop = this.groundY - gap - maxBottomMargin;
    const safeMaxTop = Math.max(minTop + 10, maxTop);

    // Smooth reachable vertical transitions relative to last gap
    const minCenter = minTop + gap * 0.5;
    const maxCenter = safeMaxTop + gap * 0.5;
    const maxDelta = 175;
    const low = Math.max(minCenter, this.lastGapCenter - maxDelta);
    const high = Math.min(maxCenter, this.lastGapCenter + maxDelta);
    const center = low + Math.random() * Math.max(1, high - low);
    this.lastGapCenter = center;

    const topH = Math.round(center - gap * 0.5);
    const bottomY = Math.round(topH + gap);
    const width = 96;

    this.obstacleCount++;
    // Alternate and mix combinations of all three transparent Rahul Gandhi cutouts:
    // walk (full-body), bow (cap + tongue + bow), closeup (white cap close-up)
    const variants = ['walk', 'bow', 'closeup'];
    const combos = [
      ['bow', 'walk'],
      ['walk', 'closeup'],
      ['closeup', 'bow'],
      ['bow', 'closeup'],
      ['walk', 'bow'],
      ['bow', 'bow'],
    ];
    const [topVariant, bottomVariant] = combos[(this.obstacleCount - 1) % combos.length];
    const finalTop = this.obstacleCount > 6 && Math.random() < 0.35
      ? variants[Math.floor(Math.random() * variants.length)]
      : topVariant;
    const finalBot = this.obstacleCount > 6 && Math.random() < 0.35
      ? variants[Math.floor(Math.random() * variants.length)]
      : bottomVariant;

    this.obstacles.push({
      x: this.logicalW + 24,
      width,
      topH,
      bottomY,
      gap,
      passed: false,
      topVariant: finalTop,
      bottomVariant: finalBot,
      variant: finalBot,
      bobPhase: Math.random() * Math.PI * 2,
    });
  }

  _triggerCollision(hitX, hitY) {
    if (this.state !== 'playing') return;
    // Immediately freeze gameplay, obstacle movement, physics, and score
    this.state = 'dying';
    this.hitStopTimer = 0;
    this.shakeTime = 0.32;
    this.shakeMag = 12;
    this.deathTimer = 0;
    this.gameOverVoicePlayed = false;

    this.modi.vy = 0;
    this.modi.spin = 0;
    this.popBurst = { x: hitX, y: hitY, life: 0, maxLife: 0.9 };
    this._spawnConfetti(hitX, hitY, 16);
    this.callbacks.onCollision?.({ score: this.score, bestScore: this.bestScore });

    // Immediately stop BGM and play death.mp3 once; trigger video modal when death audio ends
    this.audio.onPlayerDeath(() => {
      if (this.state !== 'dying') return;
      this.state = 'death-video';
      if (typeof this.callbacks.onDeathAudioFinished === 'function') {
        this.callbacks.onDeathAudioFinished({
          score: this.score,
          bestScore: this.bestScore,
          isNewBest: this.isNewBestThisRun,
        });
      } else {
        this._finishGameOver();
      }
    });
  }

  revivePlayer() {
    if (this.reviveUsed) return false;
    this.reviveUsed = true;
    this.invulnTimer = 2.2; // ~2.2 seconds of temporary collision immunity
    this.state = 'playing';
    this.hitStopTimer = 0;
    this.shakeTime = 0;
    this.popBurst = null;
    this.deathTimer = 0;
    this.gameOverVoicePlayed = false;

    // Restore Modi to a safe center-left sky position
    this.modi.x = this.logicalW < 520 ? Math.round(this.logicalW * 0.25) : Math.round(Math.min(280, this.logicalW * 0.27));
    this.modi.y = Math.round(this.groundY * 0.42);
    this.modi.vy = -120;
    this.modi.rotation = 0;
    this.modi.squashX = 1.15;
    this.modi.squashY = 0.88;

    // Clear nearby obstacles so Modi never insta-dies on frame 1 of revive
    this.obstacles = this.obstacles.filter((ob) => ob.x > this.modi.x + 260);
    this.spawnTimer = Math.max(this.spawnTimer, 1.0);

    // Joyful heart/confetti celebration + floating banner
    this._spawnConfetti(this.modi.x, this.modi.y, 26);
    this._spawnPopup('+1 LIFE!', this.modi.x + 12, this.modi.y - 54, '#ff6aa8', 1.35);

    this.audio.onReviveResume();
    this.lastFrameTime = performance.now();
    this.callbacks.onStateChange?.('playing', { score: this.score, bestScore: this.bestScore, revived: true });
    return true;
  }

  completeGameOver() {
    if (this.state !== 'dying' && this.state !== 'death-video' && this.state !== 'revive') return;
    this._finishGameOver();
  }

  setReviveState() {
    if (this.state === 'death-video' || this.state === 'dying') {
      this.state = 'revive';
    }
  }

  _finishGameOver() {
    if (this.state === 'gameover') return;
    this.state = 'gameover';
    // Do not overlap game-over.wav on top of /assets/sound/death.mp3 / death-video.mp4
    this.gameOverVoicePlayed = true;
    this.callbacks.onGameOver?.({
      score: this.score,
      bestScore: this.bestScore,
      isNewBest: this.isNewBestThisRun,
    });
  }

  _getModiHitbox() {
    // Forgiving centered ellipse-like box well inside visible pixel art
    return {
      left: this.modi.x - 28,
      right: this.modi.x + 30,
      top: this.modi.y - 21,
      bottom: this.modi.y + 22,
    };
  }

  update(dt) {
    this.time += dt;

    if (this.state === 'paused') return;

    // Screen shake decay
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
    }

    // Impact freeze-frame
    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
      return;
    }

    // Clouds always drift gently on start & playing
    if (this.state === 'start' || this.state === 'playing') {
      const cloudMult = this.state === 'playing' ? 1.35 : 0.75;
      for (const c of this.clouds) {
        c.x -= c.speed * cloudMult * dt;
        if (c.x < -160) {
          c.x = this.logicalW + 110 + Math.random() * 140;
          c.y = 56 + Math.random() * 135;
        }
      }
    }

    // Update particles & popups always (except paused)
    for (let i = this.farts.length - 1; i >= 0; i--) {
      const f = this.farts[i];
      f.life += dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.vx *= Math.pow(0.28, dt);
      f.r += (f.isPixelDrop ? 2 : 18) * dt;
      if (f.life >= f.maxLife) this.farts.splice(i, 1);
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      p.life += dt;
      p.y += p.vy * dt;
      p.vy *= Math.pow(0.35, dt);
      if (p.life >= p.maxLife) this.popups.splice(i, 1);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 480 * dt;
      pt.rot += pt.vr * dt;
      if (pt.life >= pt.maxLife) this.particles.splice(i, 1);
    }

    if (this.popBurst) {
      this.popBurst.life += dt;
      if (this.popBurst.life >= this.popBurst.maxLife) this.popBurst = null;
    }

    // Start screen idle hero animation
    if (this.state === 'start') {
      const speed = 38;
      this.scrollGround = (this.scrollGround + speed * dt) % 64;
      this.scrollTrees = (this.scrollTrees + 14 * dt) % 240;
      this.modi.x = this.logicalW * 0.5;
      this.modi.y = this.logicalH * 0.43 + Math.sin(this.time * 3.1) * 12;
      this.modi.rotation = Math.sin(this.time * 3.1) * 0.08;
      this.modi.fartTimer -= dt;
      if (this.modi.fartTimer <= 0) {
        this.modi.fartTimer = 0.24;
        this._spawnFartCloud(this.modi.x - 54, this.modi.y + 8, Math.random() < 0.35);
      }
      return;
    }

    // Dying / death-video / revive: keep gameplay, obstacles, player, and score completely frozen
    if (this.state === 'dying' || this.state === 'death-video' || this.state === 'revive') {
      return;
    }

    if (this.state === 'gameover') {
      return;
    }

    // === PLAYING STATE ===
    const p = this.getPreset();
    const speed = this.getCurrentSpeed();

    // Parallax scrolling
    this.scrollGround = (this.scrollGround + speed * dt) % 64;
    this.scrollCity = (this.scrollCity + speed * 0.14 * dt) % 900;
    this.scrollTrees = (this.scrollTrees + speed * 0.34 * dt) % 240;
    this.scrollParliament = (this.scrollParliament + speed * 0.08 * dt) % 1600;

    // Modi physics
    this.modi.vy += p.gravity * dt;
    this.modi.vy = Math.min(760, this.modi.vy);
    this.modi.y += this.modi.vy * dt;

    // Smooth velocity-linked pitch angle
    const targetRot = Math.max(-0.42, Math.min(1.05, this.modi.vy / 540));
    this.modi.rotation += (targetRot - this.modi.rotation) * Math.min(1, dt * 11);

    // Squash-and-stretch spring recovery
    this.modi.squashX += (1 - this.modi.squashX) * Math.min(1, dt * 12);
    this.modi.squashY += (1 - this.modi.squashY) * Math.min(1, dt * 12);

    // Occasional funny idle speech quip bubble
    this.modi.quipCooldown -= dt;
    if (this.modi.quipCooldown <= 0) {
      this.modi.quipCooldown = 6.5 + Math.random() * 5.0;
      const quip = PLAY_QUIPS[Math.floor(Math.random() * PLAY_QUIPS.length)];
      this._spawnPopup(quip, this.modi.x + 28, this.modi.y - 46, '#ffffff', 0.92);
    }

    // Temporary post-revive collision immunity countdown
    if (this.invulnTimer > 0) {
      this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    }

    // Ceiling clamp (don't let player hide above obstacles)
    if (this.modi.y < 28) {
      this.modi.y = 28;
      if (this.modi.vy < 0) this.modi.vy = 0;
    }

    // Spawn obstacles
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this._spawnObstacle();
      this.spawnTimer = this.getCurrentSpawnInterval();
    }

    // Update obstacles + score + collision
    const hb = this._getModiHitbox();
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const ob = this.obstacles[i];
      ob.x -= speed * dt;
      ob.bobPhase += dt * 2.8;

      // Score check when Modi passes center of Rahul pillar
      if (!ob.passed && ob.x + ob.width * 0.5 < this.modi.x) {
        ob.passed = true;
        this.score += 1;
        this.audio.playScore();
        this._spawnPopup('+1', this.modi.x + 18, this.modi.y - 44, '#ffe14d', 1.15);

        if (this.score > this.bestScore) {
          const wasBeat = !this.isNewBestThisRun && this.bestScore > 0;
          this.bestScore = this.score;
          this.isNewBestThisRun = true;
          if (wasBeat) {
            this.audio.playHighScore();
            this._spawnConfetti(this.modi.x, this.modi.y - 16, 26);
            this._spawnPopup('NEW BEST!', this.logicalW * 0.5, 130, '#ffdf3b', 1.35);
          }
        } else if (this.score > 0 && this.score % 5 === 0) {
          const q = MILESTONE_QUIPS[(Math.floor(this.score / 5) - 1) % MILESTONE_QUIPS.length];
          this._spawnPopup(q, this.logicalW * 0.5, 145, '#7ef56c', 1.2);
          this._spawnConfetti(this.modi.x + 25, this.modi.y, 12);
        }

        this.callbacks.onScore?.({
          score: this.score,
          bestScore: this.bestScore,
          isNewBest: this.isNewBestThisRun,
        });
      }

      // Forgiving variant-matched hitboxes matching visible cutout proportions
      const topInsetX = ob.topVariant === 'closeup' ? 12 : (ob.topVariant === 'bow' ? 14 : 18);
      const botInsetX = ob.bottomVariant === 'closeup' ? 12 : (ob.bottomVariant === 'bow' ? 14 : 18);
      const topLeft = ob.x + topInsetX;
      const topRight = ob.x + ob.width - topInsetX;
      const botLeft = ob.x + botInsetX;
      const botRight = ob.x + ob.width - botInsetX;
      const bobY = Math.sin(ob.bobPhase) * 2.5;
      const topBottom = ob.topH + bobY - 4;
      const botTop = ob.bottomY + bobY + 4;

      if (this.invulnTimer <= 0 && hb.right > topLeft && hb.left < topRight && hb.top < topBottom) {
        this._triggerCollision(Math.min(topRight, hb.right), topBottom);
        return;
      }
      if (this.invulnTimer <= 0 && hb.right > botLeft && hb.left < botRight && hb.bottom > botTop) {
        this._triggerCollision(Math.min(botRight, hb.right), botTop);
        return;
      }

      if (ob.x + ob.width < -60) {
        this.obstacles.splice(i, 1);
      }
    }

    // Ground collision (during temporary immunity, bounce safely off grass instead of dying!)
    if (hb.bottom >= this.groundY) {
      this.modi.y = this.groundY - 22;
      if (this.invulnTimer > 0) {
        this.modi.vy = -360;
      } else {
        this._triggerCollision(this.modi.x, this.groundY - 8);
      }
    }
  }

  // ==================== RENDERING ====================
  render() {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.canvas.width / this.logicalW, this.canvas.height / this.logicalH);

    // Camera shake offset during collision
    if (this.shakeTime > 0) {
      const k = this.shakeTime / 0.34;
      ctx.translate((Math.random() - 0.5) * this.shakeMag * k, (Math.random() - 0.5) * this.shakeMag * k);
    }

    if (this.state === 'gameover') {
      this._renderGameOverScene(ctx);
      ctx.restore();
      return;
    }

    this._renderSky(ctx);
    this._renderClouds(ctx);
    this._renderLandmarks(ctx);
    this._renderParliamentLayer(ctx);
    this._renderTrees(ctx);

    // Draw Rahul obstacles
    for (const ob of this.obstacles) {
      this._renderObstacle(ctx, ob);
    }

    // Ground strip on top of lower obstacle bottoms
    this._renderGround(ctx);

    // Fart clouds behind Modi
    this._renderFarts(ctx);

    // Modi hero sprite
    this._renderModi(ctx);

    // Confetti & comic popups
    this._renderParticles(ctx);
    this._renderPopBurst(ctx);
    this._renderPopups(ctx);

    ctx.restore();
  }

  _renderSky(ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, this.groundY);
    g.addColorStop(0, '#2a86ee');
    g.addColorStop(0.52, '#5ab7ff');
    g.addColorStop(0.86, '#9edaff');
    g.addColorStop(1, '#c8eeff');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.logicalW, this.groundY + 10);

    // Soft bright sunbeams glow from upper left
    ctx.save();
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 4; i++) {
      const baseX = i * 210 - 60;
      ctx.beginPath();
      ctx.moveTo(baseX, 0);
      ctx.lineTo(baseX + 75, 0);
      ctx.lineTo(baseX + 260, this.groundY);
      ctx.lineTo(baseX + 135, this.groundY);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  _renderClouds(ctx) {
    for (const c of this.clouds) {
      this._drawPixelCloud(ctx, Math.round(c.x), Math.round(c.y), c.scale);
    }
  }

  _drawPixelCloud(ctx, x, y, s = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    // Soft underside shadow
    ctx.fillStyle = '#d3edff';
    ctx.fillRect(-44, 8, 88, 18);
    ctx.fillRect(-34, -2, 68, 16);
    // Pure white crisp pixel puffs
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-46, 2, 92, 16);
    ctx.fillRect(-36, -12, 72, 22);
    ctx.fillRect(-18, -24, 38, 18);
    ctx.fillRect(-52, 8, 16, 10);
    ctx.fillRect(36, 8, 16, 10);
    // Crisp flat shadow lip at bottom
    ctx.fillStyle = '#b9e0ff';
    ctx.fillRect(-44, 18, 88, 4);
    ctx.restore();
  }

  _renderLandmarks(ctx) {
    const baseY = this.groundY;
    ctx.fillStyle = this.state === 'start' ? '#6cb2e6' : '#569fd8';
    const tileW = 900;
    const startX = -Math.floor(this.scrollCity) - tileW;
    for (let tx = startX; tx < this.logicalW + tileW; tx += tileW) {
      for (const s of LANDMARK_SILHOUETTE) {
        const sx = tx + s.x;
        if (s.type === 'arch') {
          ctx.fillRect(sx, baseY - s.h, s.w, s.h);
          ctx.fillStyle = '#8ec8f4';
          ctx.fillRect(sx + 18, baseY - s.h + 36, s.w - 36, s.h - 36);
          ctx.fillStyle = this.state === 'start' ? '#6cb2e6' : '#569fd8';
          ctx.fillRect(sx - 6, baseY - s.h, s.w + 12, 12);
          ctx.fillRect(sx + 6, baseY - s.h - 8, s.w - 12, 8);
        } else if (s.type === 'dome') {
          ctx.fillRect(sx, baseY - s.h * 0.62, s.w, s.h * 0.62);
          ctx.beginPath();
          ctx.arc(sx + s.w / 2, baseY - s.h * 0.62, s.w * 0.34, Math.PI, 0);
          ctx.fill();
          ctx.fillRect(sx + s.w / 2 - 2, baseY - s.h - 14, 4, 24);
        } else if (s.type === 'tower') {
          ctx.fillRect(sx, baseY - s.h, s.w, s.h);
          ctx.fillRect(sx - 4, baseY - s.h * 0.72, s.w + 8, 6);
          ctx.fillRect(sx - 3, baseY - s.h * 0.44, s.w + 6, 6);
          ctx.fillRect(sx + 4, baseY - s.h - 14, s.w - 8, 14);
        } else {
          ctx.fillRect(sx, baseY - s.h, s.w, s.h);
          ctx.fillRect(sx + 10, baseY - s.h - 12, s.w - 20, 12);
        }
      }
    }
  }

  _renderParliamentLayer(ctx) {
    const img = this.assets.parliament;
    if (!img) return;
    if (this.state === 'start') {
      // Hero framed Indian Parliament right behind the Start Menu
      const targetW = Math.min(this.logicalW * 1.06, 760);
      const drawW = Math.max(targetW, 430);
      const drawH = drawW * (img.height / img.width);
      const px = (this.logicalW - drawW) * 0.5;
      const py = this.groundY - drawH + 14;
      ctx.drawImage(img, px, py, drawW, drawH);
    } else {
      // Drifting landmark behind obstacles during gameplay
      const drawW = 460;
      const drawH = drawW * (img.height / img.width);
      const px = this.logicalW * 0.5 - this.scrollParliament * 0.35 + 120;
      ctx.save();
      ctx.globalAlpha = 0.72;
      ctx.drawImage(img, px, this.groundY - drawH + 12, drawW, drawH);
      ctx.restore();
    }
  }

  _renderTrees(ctx) {
    const baseY = this.groundY;
    const tileW = 240;
    const startX = -Math.floor(this.scrollTrees) - tileW;
    for (let tx = startX; tx < this.logicalW + tileW; tx += tileW) {
      // Soft distant green bush hedge
      ctx.fillStyle = '#2d7d47';
      ctx.fillRect(tx, baseY - 22, tileW, 24);
      // Rounded pixel-art tree crowns
      const crowns = [
        [34, 42, 24],
        [98, 52, 28],
        [168, 38, 22],
        [214, 48, 20],
      ];
      for (const [ox, h, r] of crowns) {
        ctx.fillStyle = '#2b6a3b';
        ctx.beginPath();
        ctx.arc(tx + ox, baseY - h * 0.65, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3c8f4c';
        ctx.beginPath();
        ctx.arc(tx + ox - 5, baseY - h * 0.72, r * 0.72, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  _renderGround(ctx) {
    const gy = this.groundY;
    if (this.assets.ground) {
      ctx.imageSmoothingEnabled = false;
      const tile = 64;
      const startX = -Math.floor(this.scrollGround) - tile;
      for (let x = startX; x < this.logicalW + tile; x += tile) {
        ctx.drawImage(this.assets.ground, x, gy, tile, this.groundH);
      }
      ctx.imageSmoothingEnabled = true;
    } else {
      ctx.fillStyle = '#a86432';
      ctx.fillRect(0, gy, this.logicalW, this.groundH);
      ctx.fillStyle = '#55b832';
      ctx.fillRect(0, gy, this.logicalW, 18);
    }
    // Crisp dark pixel arcade border on top of grass
    ctx.fillStyle = '#244b19';
    ctx.fillRect(0, gy, this.logicalW, 4);
  }

  _getRahulCutout(variant) {
    if (variant === 'bow' && this.assets.rahulBow) return this.assets.rahulBow;
    if (variant === 'closeup' && this.assets.rahulCloseup) return this.assets.rahulCloseup;
    if (variant === 'walk' && this.assets.rahulWalk) return this.assets.rahulWalk;
    return this.assets.rahulBow || this.assets.rahulWalk || this.assets.rahulCloseup || this.assets.rahulKurta;
  }

  _drawRahulCutout(ctx, img, variant, centerX, anchorY, availH, isTop) {
    if (!img || availH <= 4) return;
    const aspect = img.height / img.width;
    // Consistent natural proportions (no squishing or stretching!)
    const baseW = variant === 'bow' ? 122 : (variant === 'closeup' ? 116 : 112);
    let drawW = baseW;
    let drawH = drawW * aspect;

    // Gentle natural-proportion scaling so tall gaps stay filled cleanly without floating or boxy patches
    if (drawH < availH) {
      const targetScale = Math.min(2.1, availH / drawH);
      drawW = baseW * targetScale;
      drawH = drawW * aspect;
    }

    ctx.save();
    if (isTop) {
      // Clip cleanly from ceiling (0) down to gap edge (anchorY)
      ctx.beginPath();
      ctx.rect(centerX - drawW * 0.75, 0, drawW * 1.5, Math.max(0, anchorY + 6));
      ctx.clip();

      // Draw upside-down so Rahul's face is always prominently right next to the flying gap!
      ctx.translate(centerX, anchorY);
      ctx.scale(1, -1);
      ctx.drawImage(img, -drawW * 0.5, 0, drawW, drawH);
    } else {
      // Clip cleanly from gap edge (anchorY) down to ground line
      ctx.beginPath();
      ctx.rect(centerX - drawW * 0.75, Math.max(0, anchorY - 6), drawW * 1.5, Math.max(0, this.groundY - anchorY + 12));
      ctx.clip();

      ctx.drawImage(img, centerX - drawW * 0.5, anchorY, drawW, drawH);
    }
    ctx.restore();
  }

  _renderObstacle(ctx, ob) {
    const topVariant = ob.topVariant || 'walk';
    const bottomVariant = ob.bottomVariant || 'closeup';
    const topImg = this._getRahulCutout(topVariant);
    const botImg = this._getRahulCutout(bottomVariant);
    const bobY = Math.sin(ob.bobPhase) * 2.5;
    const centerX = ob.x + ob.width * 0.5;

    // Fallback if images have not finished loading yet
    if (!topImg && !botImg) {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1b263b';
      ctx.lineWidth = 4;
      ctx.fillRect(ob.x, 0, ob.width, ob.topH);
      ctx.strokeRect(ob.x, 0, ob.width, ob.topH);
      ctx.fillRect(ob.x, ob.bottomY, ob.width, this.groundY - ob.bottomY);
      ctx.strokeRect(ob.x, ob.bottomY, ob.width, this.groundY - ob.bottomY);
      return;
    }

    const topEdge = ob.topH + bobY;
    const botEdge = ob.bottomY + bobY;

    this._drawRahulCutout(ctx, topImg, topVariant, centerX, topEdge, Math.max(0, topEdge), true);
    this._drawRahulCutout(ctx, botImg, bottomVariant, centerX, botEdge, Math.max(0, this.groundY - botEdge), false);
  }

  _renderFarts(ctx) {
    // Two-pass comic cloud rendering: unified dark-green outline silhouette, then cohesive lime fill
    // (no soap-bubble overlapping internal rings!)
    const puffs = [];
    const drops = [];
    for (const f of this.farts) {
      if (f.isPixelDrop) drops.push(f);
      else puffs.push(f);
    }

    // Pass 1: crisp dark-green outer border silhouette
    for (const f of puffs) {
      const p = f.life / f.maxLife;
      const alpha = Math.max(0, 1 - p * p);
      ctx.save();
      ctx.globalAlpha = Math.min(1, alpha * 1.05);
      ctx.fillStyle = '#255c1d';
      ctx.beginPath();
      ctx.arc(Math.round(f.x), Math.round(f.y), f.r + 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Pass 2: rich mid-green underside + bright cartoon lime body
    for (const f of puffs) {
      const p = f.life / f.maxLife;
      const alpha = Math.max(0, 1 - p * p);
      ctx.save();
      ctx.globalAlpha = Math.min(1, alpha * 1.12);
      ctx.fillStyle = '#6ec94b';
      ctx.beginPath();
      ctx.arc(Math.round(f.x), Math.round(f.y), f.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#9df06a';
      ctx.beginPath();
      ctx.arc(Math.round(f.x - f.r * 0.14), Math.round(f.y - f.r * 0.16), f.r * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d9ffaa';
      ctx.beginPath();
      ctx.arc(Math.round(f.x - f.r * 0.24), Math.round(f.y - f.r * 0.26), f.r * 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Pass 3: crisp round vapor droplets trailing off the puff
    for (const f of drops) {
      const p = f.life / f.maxLife;
      const alpha = Math.max(0, 1 - p * p);
      const rad = Math.max(2.5, f.r * 0.55);
      ctx.save();
      ctx.globalAlpha = alpha * 0.9;
      ctx.fillStyle = '#c8ff8c';
      ctx.beginPath();
      ctx.arc(f.x, f.y, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _renderModi(ctx) {
    const img = (this.state === 'dying' && this.assets.modiDead)
      ? this.assets.modiDead
      : this.assets.modiFly;

    ctx.save();
    ctx.translate(this.modi.x, this.modi.y);
    // Shimmering pink-gold heart shield halo during post-revive immunity
    if (this.invulnTimer > 0) {
      const pulse = 0.85 + Math.sin(this.time * 16) * 0.15;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 93, 158, 0.9)';
      ctx.fillStyle = 'rgba(255, 160, 200, 0.22)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 56 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      ctx.globalAlpha = Math.sin(this.time * 22) > 0 ? 1.0 : 0.65;
    }
    ctx.rotate(this.modi.rotation);

    const baseScale = this.state === 'start' ? 1.38 : 1.0;
    ctx.scale(this.modi.squashX * baseScale, this.modi.squashY * baseScale);

    if (img) {
      const w = this.state === 'dying' && img === this.assets.modiDead ? 112 : 108;
      const h = w * (img.height / img.width);
      // Soft comic drop shadow when on start screen
      if (this.state === 'start') {
        ctx.save();
        ctx.globalAlpha = 0.2;
        ctx.filter = 'brightness(0)';
        ctx.drawImage(img, -w / 2 + 4, -h / 2 + 12, w, h);
        ctx.restore();
      }
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
    } else {
      ctx.fillStyle = '#ff8c24';
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _renderParticles(ctx) {
    for (const pt of this.particles) {
      const alpha = Math.max(0, 1 - pt.life / pt.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(pt.x, pt.y);
      ctx.rotate(pt.rot);
      ctx.fillStyle = pt.color;
      ctx.fillRect(-pt.size / 2, -pt.size / 2, pt.size, pt.size * 0.7);
      ctx.restore();
    }
  }

  _renderPopBurst(ctx) {
    if (!this.popBurst) return;
    const p = this.popBurst.life / this.popBurst.maxLife;
    const scale = 0.45 + Math.sin(Math.min(1, p * 2.4) * Math.PI * 0.5) * 0.95;
    const alpha = Math.max(0, 1 - Math.max(0, p - 0.35) / 0.65);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(this.popBurst.x, this.popBurst.y);
    ctx.scale(scale, scale);

    // Jagged red/yellow comic starburst
    const spikes = 12;
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? 64 : 36;
      const a = (i / (spikes * 2)) * Math.PI * 2;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fillStyle = '#ff3b30';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#ffe14d';
    ctx.stroke();

    ctx.font = '900 32px "Bungee", "Impact", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#14213d';
    ctx.strokeText('POP!', 0, 2);
    ctx.fillStyle = '#ffe14d';
    ctx.fillText('POP!', 0, 2);
    ctx.restore();
  }

  _renderPopups(ctx) {
    for (const p of this.popups) {
      const prog = p.life / p.maxLife;
      const alpha = Math.max(0, 1 - Math.pow(prog, 2.2));
      const pop = prog < 0.14 ? 0.5 + (prog / 0.14) * 0.72 : 1.08 - prog * 0.12;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.tilt);
      ctx.scale(p.scale * pop, p.scale * pop);
      ctx.font = '900 24px "Bungee", "Fredoka", "Impact", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 6;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#14213d';
      ctx.strokeText(p.text, 0, 0);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, 0, 0);
      ctx.restore();
    }
  }

  _renderGameOverScene(ctx) {
    const w = this.logicalW;
    const h = this.logicalH;

    // Dramatic dark navy arcade backdrop (matches concept image!)
    const bg = ctx.createRadialGradient(w * 0.45, h * 0.42, 30, w * 0.5, h * 0.45, Math.max(w, h) * 0.78);
    bg.addColorStop(0, '#223866');
    bg.addColorStop(0.55, '#122140');
    bg.addColorStop(1, '#091124');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle soft spotlights
    ctx.save();
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = '#7bb8ff';
    ctx.beginPath();
    ctx.moveTo(w * 0.35, 0);
    ctx.lineTo(w * 0.55, 0);
    ctx.lineTo(w * 0.72, h * 0.55);
    ctx.lineTo(w * 0.12, h * 0.55);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Cheeky shadowed Rahul peeking from the right side!
    if (this.assets.rahulKurta) {
      const rImg = this.assets.rahulKurta;
      const rw = Math.min(185, w * 0.34);
      const rh = rw * (rImg.height / rImg.width);
      const rx = w - rw * 0.62;
      const ry = h * 0.20 + Math.sin(this.time * 2.2) * 3;
      ctx.save();
      ctx.globalAlpha = 0.58;
      ctx.drawImage(rImg, rx, ry, rw, rh);
      ctx.restore();
    }

    // Cracked cliff / dirt ledge where defeated Modi landed (generous headroom for speech bubble + dizzy stars)
    const ledgeY = Math.round(h * 0.51);
    ctx.fillStyle = '#4e2f18';
    ctx.fillRect(0, ledgeY + 12, w, h - ledgeY);
    ctx.fillStyle = '#2d6e22';
    ctx.fillRect(0, ledgeY, w, 16);
    ctx.fillStyle = '#4ea533';
    ctx.fillRect(0, ledgeY, w, 6);
    // Dark comic jagged cracks on cliff below Modi
    ctx.fillStyle = '#18100a';
    ctx.fillRect(0, ledgeY + 52, w, h);

    // Defeated face-down Modi sprite right in center-left spotlight!
    if (this.assets.modiDead) {
      const mImg = this.assets.modiDead;
      const mw = Math.min(280, w * 0.62);
      const mh = mw * (mImg.height / mImg.width);
      const mx = w * 0.44 - mw * 0.5;
      const my = ledgeY - mh + 18 + Math.sin(this.time * 3.5) * 1.5;

      // Ground contact shadow
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath();
      ctx.ellipse(w * 0.44, ledgeY + 8, mw * 0.44, 12, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.drawImage(mImg, mx, my, mw, mh);

      // Extra live orbiting dizzy golden stars around Modi's head!
      const headX = mx + mw * 0.68;
      const headY = my + mh * 0.16;
      for (let i = 0; i < 3; i++) {
        const a = this.time * 3.8 + (i * Math.PI * 2) / 3;
        const sx = headX + Math.cos(a) * 34;
        const sy = headY + Math.sin(a) * 10;
        this._drawStar(ctx, sx, sy, 8, '#ffe14d', '#14213d');
      }
    }

    // Subtle dark gradient veil behind bottom buttons so text pops razor sharp
    const veil = ctx.createLinearGradient(0, ledgeY + 4, 0, h);
    veil.addColorStop(0, 'rgba(9, 17, 36, 0.25)');
    veil.addColorStop(0.28, 'rgba(9, 17, 36, 0.92)');
    veil.addColorStop(1, 'rgba(9, 17, 36, 0.98)');
    ctx.fillStyle = veil;
    ctx.fillRect(0, ledgeY + 4, w, h - ledgeY);

    // Keep confetti alive on new best score!
    this._renderParticles(ctx);
  }

  _drawStar(ctx, x, y, r, fill, stroke) {
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? r : r * 0.45;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = stroke;
    ctx.stroke();
    ctx.restore();
  }
}
