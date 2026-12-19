const SOUND_FILES = {
  farts: [
    './assets/sounds/fart-1.wav',
    './assets/sounds/fart-2.wav',
    './assets/sounds/fart-3.wav',
    './assets/sounds/fart-4.wav',
    './assets/sounds/fart-5.wav',
  ],
  death: '/assets/sound/death.mp3',
  click: './assets/sounds/click.wav',
  score: './assets/sounds/score.wav',
  highscore: './assets/sounds/highscore.wav',
  gameOver: './assets/sounds/game-over.wav',
  kiss: './assets/sounds/kiss-revive.wav',
  bgm: '/assets/sound/background.mp3',
  passVoices: [
    { key: 'hamba-hamba', url: './assets/sounds/hamba%20hamba.mpeg' },
    { key: 'hello-friend', url: './assets/sounds/hello%20friend.mp3' },
  ],
};

export class AudioManager {
  constructor(initialSettings) {
    this.settings = { ...initialSettings };
    this.ctx = null;
    this.masterGain = null;
    this.buffers = {
      farts: [],
      death: null,
      click: null,
      score: null,
      highscore: null,
      gameOver: null,
      kiss: null,
      passVoices: [],
    };
    this.loaded = false;
    this.loadingPromise = null;
    this.lastFartIndex = -1;
    this.lastFartAt = 0;
    this.activeFartVoices = 0;
    this.activeVoiceSources = new Set();

    // Random obstacle-pass character voice SFX (hamba-hamba / hello-friend)
    this.activePassVoiceSource = null;
    this.activePassVoiceKey = null;
    this.nextPassVoiceAllowedAt = 0;
    this.passVoicePlayCount = 0;
    this.passVoiceRawPromise = this._prefetchPassVoiceBytes();

    // Dedicated death sound state (prevents overlapping / duplicate playback)
    this.activeDeathSource = null;
    this.deathAudioEl = null;
    this.deathPlayedThisRun = false;
    this.deathPlayCount = 0;
    this.isDeathPlaying = false;
    // +200% extra boost (3.0x total gain) safely shaped by a master soft limiter
    this.globalBoostMultiplier = 3.0;
    this.deathGainMultiplier = 3.0;
    this.deathCompressor = null;
    this.masterLimiter = null;
    this.bgmMediaSource = null;
    this.bgmGainNode = null;
    this.videoMediaSource = null;
    this.videoGainNode = null;
    this.deathToken = 0;
    this.deathSafetyTimer = null;
    this._onDeathEndCallback = null;

    // Dedicated HTML5 <audio> element for seamless, instant, pausable/resettable BGM
    this.bgmEl = null;
    this.bgmWanted = false; // true only during active gameplay ('playing')
    this.bgmError = null;
    this.sfxErrors = [];
    this._initAudioElements();
  }

  _initAudioElements() {
    try {
      const bgm = new Audio(SOUND_FILES.bgm);
      bgm.loop = true;
      bgm.preload = 'auto';
      bgm.volume = this._getEffectiveBgmVolume();
      bgm.muted = Boolean(this.settings.muted);
      bgm.addEventListener('error', () => {
        const code = bgm.error?.code;
        this.bgmError = `BGM load/play error (code ${code ?? 'unknown'})`;
        console.warn('[FlappyModi Audio]', this.bgmError, SOUND_FILES.bgm);
      });
      this.bgmEl = bgm;
    } catch (err) {
      this.bgmError = String(err?.message || err);
      console.warn('[FlappyModi Audio] Failed to create BGM audio element:', err);
    }

    try {
      const death = new Audio(SOUND_FILES.death);
      death.preload = 'auto';
      death.loop = false;
      death.volume = this._getEffectiveSfxVolume();
      death.muted = Boolean(this.settings.muted);
      death.addEventListener('ended', () => {
        this.isDeathPlaying = false;
        this._fireDeathDone();
      });
      death.addEventListener('error', () => {
        const code = death.error?.code;
        const msg = `Death SFX load error (code ${code ?? 'unknown'})`;
        this.sfxErrors.push(msg);
        console.warn('[FlappyModi Audio]', msg, SOUND_FILES.death);
      });
      this.deathAudioEl = death;
    } catch (err) {
      this.sfxErrors.push(String(err?.message || err));
      console.warn('[FlappyModi Audio] Failed to create death audio element:', err);
    }
  }

  _prefetchPassVoiceBytes() {
    return Promise.all(
      SOUND_FILES.passVoices.map(async (item) => {
        try {
          const res = await fetch(item.url);
          if (!res.ok) return null;
          return { key: item.key, bytes: await res.arrayBuffer() };
        } catch {
          return null;
        }
      }),
    );
  }

  _getEffectiveBgmVolume() {
    if (this.settings.muted || !this.settings.bgmEnabled) return 0;
    const v = Number(this.settings.bgmVolume);
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.3;
  }

  _getEffectiveSfxVolume() {
    if (this.settings.muted || !this.settings.sfxEnabled) return 0;
    const v = Number(this.settings.sfxVolume);
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.85;
  }

  _syncVolumes() {
    const muted = Boolean(this.settings.muted);
    const boost = this.globalBoostMultiplier;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : boost, this.ctx.currentTime, 0.02);
    }
    if (this.bgmGainNode && this.ctx) {
      const bgmLevel = muted || !this.settings.bgmEnabled ? 0 : this.settings.bgmVolume * boost;
      this.bgmGainNode.gain.setTargetAtTime(bgmLevel, this.ctx.currentTime, 0.02);
    }
    if (this.videoGainNode && this.ctx) {
      this.videoGainNode.gain.setTargetAtTime(muted ? 0 : boost, this.ctx.currentTime, 0.02);
    }
    if (this.bgmEl) {
      this.bgmEl.muted = muted;
      // Keep element volume at 1.0 when Web Audio boost node is connected so gain hits true 3.0x
      this.bgmEl.volume = this.bgmGainNode
        ? (muted || !this.settings.bgmEnabled ? 0 : 1)
        : this._getEffectiveBgmVolume();
    }
    if (this.deathAudioEl) {
      this.deathAudioEl.muted = muted;
      this.deathAudioEl.volume = this._getEffectiveSfxVolume();
    }
  }

  updateSettings(next) {
    const prevShouldRun = this.settings.bgmEnabled && !this.settings.muted && this.bgmWanted;
    this.settings = { ...this.settings, ...next };
    const nextShouldRun = this.settings.bgmEnabled && !this.settings.muted && this.bgmWanted;

    this._syncVolumes();

    if (this.settings.muted) {
      this.stopGameOverVoice();
      this.stopPassVoice();
      if (this.bgmEl && !this.bgmEl.paused) {
        this.bgmEl.pause();
      }
      return;
    }

    if (nextShouldRun && !prevShouldRun) {
      this.resumeBgm();
    } else if (!nextShouldRun && this.bgmEl && !this.bgmEl.paused) {
      this.bgmEl.pause();
    }
  }

  async unlock() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) {
          this.ctx = new AC();
          // Final soft limiter before speakers so +200% boost (3.0x) is huge & loud without nasty clipping
          this.masterLimiter = this.ctx.createDynamicsCompressor();
          this.masterLimiter.threshold.value = -4;
          this.masterLimiter.knee.value = 10;
          this.masterLimiter.ratio.value = 12;
          this.masterLimiter.attack.value = 0.002;
          this.masterLimiter.release.value = 0.14;
          this.masterLimiter.connect(this.ctx.destination);

          this.masterGain = this.ctx.createGain();
          this.masterGain.gain.value = this.settings.muted ? 0 : this.globalBoostMultiplier;
          this.masterGain.connect(this.masterLimiter);

          // Dedicated death compressor feeding masterLimiter directly (clean punchy 3.0x+ boost)
          this.deathCompressor = this.ctx.createDynamicsCompressor();
          this.deathCompressor.threshold.value = -3;
          this.deathCompressor.knee.value = 8;
          this.deathCompressor.ratio.value = 10;
          this.deathCompressor.attack.value = 0.002;
          this.deathCompressor.release.value = 0.12;
          this.deathCompressor.connect(this.masterLimiter);

          // Route HTML5 <audio> BGM through Web Audio GainNode to break past the 1.0 volume cap (+200% boost!)
          if (this.bgmEl && !this.bgmMediaSource && typeof this.ctx.createMediaElementSource === 'function') {
            try {
              this.bgmMediaSource = this.ctx.createMediaElementSource(this.bgmEl);
              this.bgmGainNode = this.ctx.createGain();
              const initBgm = this.settings.muted || !this.settings.bgmEnabled ? 0 : this.settings.bgmVolume * this.globalBoostMultiplier;
              this.bgmGainNode.gain.value = initBgm;
              this.bgmMediaSource.connect(this.bgmGainNode);
              this.bgmGainNode.connect(this.masterLimiter);
            } catch (err) {
              console.warn('[FlappyModi Audio] BGM MediaElement boost unavailable:', err);
            }
          }
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        await this.ctx.resume().catch(() => {});
      }
      if (!this.loadingPromise && this.ctx) {
        this.loadingPromise = this.preloadAll();
      }
      // Do NOT block BGM playback waiting on preloadAll!
      this._syncVolumes();
      return Boolean(this.ctx && this.ctx.state === 'running');
    } catch (err) {
      console.warn('[FlappyModi Audio] unlock failed:', err);
      return false;
    }
  }

  attachVideoBoost(videoEl) {
    if (!videoEl || !this.ctx || this.videoMediaSource || typeof this.ctx.createMediaElementSource !== 'function') return;
    try {
      this.videoMediaSource = this.ctx.createMediaElementSource(videoEl);
      this.videoGainNode = this.ctx.createGain();
      this.videoGainNode.gain.value = this.settings.muted ? 0 : this.globalBoostMultiplier;
      this.videoMediaSource.connect(this.videoGainNode);
      this.videoGainNode.connect(this.masterLimiter || this.ctx.destination);
    } catch (err) {
      console.warn('[FlappyModi Audio] Video boost unavailable:', err);
    }
  }

  async preloadAll() {
    if (!this.ctx) return;
    const decodeUrl = async (url, label) => {
      try {
        const res = await fetch(url);
        if (!res.ok) {
          this.sfxErrors.push(`${label}: HTTP ${res.status}`);
          console.warn(`[FlappyModi Audio] Failed to fetch ${label} (${url}): HTTP ${res.status}`);
          return null;
        }
        const arr = await res.arrayBuffer();
        return await this.ctx.decodeAudioData(arr);
      } catch (err) {
        this.sfxErrors.push(`${label}: ${err?.message || err}`);
        console.warn(`[FlappyModi Audio] Failed to decode ${label} (${url}):`, err);
        return null;
      }
    };

    const [farts, death, click, score, highscore, gameOver, kiss, passVoices] = await Promise.all([
      Promise.all(SOUND_FILES.farts.map((u, i) => decodeUrl(u, `fart-${i + 1}`))),
      decodeUrl(SOUND_FILES.death, 'death-pop'),
      decodeUrl(SOUND_FILES.click, 'click'),
      decodeUrl(SOUND_FILES.score, 'score'),
      decodeUrl(SOUND_FILES.highscore, 'highscore'),
      decodeUrl(SOUND_FILES.gameOver, 'game-over'),
      decodeUrl(SOUND_FILES.kiss, 'kiss-revive'),
      (async () => {
        const prefetched = await this.passVoiceRawPromise;
        return Promise.all(
          SOUND_FILES.passVoices.map(async (item, idx) => {
            try {
              const raw = prefetched?.[idx]?.bytes;
              if (raw && this.ctx) {
                const buffer = await this.ctx.decodeAudioData(raw.slice(0));
                return buffer ? { key: item.key, buffer } : null;
              }
            } catch {
              // Fallback to fresh fetch below
            }
            const buffer = await decodeUrl(item.url, item.key);
            return buffer ? { key: item.key, buffer } : null;
          }),
        );
      })(),
    ]);

    this.buffers.farts = farts.filter(Boolean);
    this.buffers.death = death;
    this.buffers.click = click;
    this.buffers.score = score;
    this.buffers.highscore = highscore;
    this.buffers.gameOver = gameOver;
    this.buffers.kiss = kiss;
    this.buffers.passVoices = passVoices.filter(Boolean);
    this.loaded = true;
  }

  _canPlaySfx() {
    return Boolean(!this.settings.muted && this.settings.sfxEnabled);
  }

  _canPlayWebAudio() {
    return Boolean(this.ctx && this.masterGain && !this.settings.muted);
  }

  _playBuffer(buffer, volume = 1.0, rate = 1.0, trackVoice = false) {
    if (!this._canPlayWebAudio() || !buffer) return null;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = rate;
      const gain = this.ctx.createGain();
      gain.gain.value = Math.max(0, Math.min(1.5, volume));
      src.connect(gain);
      gain.connect(this.masterGain);
      if (trackVoice) {
        this.activeVoiceSources.add(src);
        src.onended = () => this.activeVoiceSources.delete(src);
      }
      src.start(0);
      return src;
    } catch (err) {
      console.warn('[FlappyModi Audio] Buffer playback failed:', err);
      return null;
    }
  }

  // ==================== BGM LIFECYCLE ====================
  _attemptBgmPlay() {
    if (!this.bgmEl) return;
    this._syncVolumes();
    if (!this.settings.bgmEnabled || this.settings.muted || !this.bgmWanted) return;
    const playPromise = this.bgmEl.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch((err) => {
        // Ignore harmless autoplay block before gesture or abort during rapid restart
        if (err?.name !== 'AbortError') {
          this.bgmError = `${err?.name || 'PlayError'}: ${err?.message || err}`;
          console.warn('[FlappyModi Audio] BGM play rejected:', this.bgmError);
        }
      });
    }
  }

  onGameStart() {
    this.deathPlayedThisRun = false;
    this.stopDeathSound();
    this.stopGameOverVoice();
    this.stopPassVoice();
    this.nextPassVoiceAllowedAt = 0;
    this.resetAndPlayBgm();
  }

  onGoHome() {
    this.deathPlayedThisRun = false;
    this.stopDeathSound();
    this.stopGameOverVoice();
    this.stopPassVoice();
    this.stopBgmReset();
  }

  _fireDeathDone(expectedToken = this.deathToken) {
    if (expectedToken !== this.deathToken) return;
    if (this.deathSafetyTimer) {
      clearTimeout(this.deathSafetyTimer);
      this.deathSafetyTimer = null;
    }
    const cb = this._onDeathEndCallback;
    this._onDeathEndCallback = null;
    if (typeof cb === 'function') cb();
  }

  onPlayerDeath(onFinished = null) {
    // Requirement: immediately stop BGM and play death sound exactly once (no overlap)
    this.stopBgmReset();
    this.stopGameOverVoice();
    this.stopPassVoice();
    if (this.deathPlayedThisRun) return false;
    this.deathPlayedThisRun = true;
    this.deathToken += 1;
    const token = this.deathToken;
    this._onDeathEndCallback = typeof onFinished === 'function' ? onFinished : null;

    const started = this.playDeathSound({ forceRestart: false, token });
    if (!started) {
      // Muted / disabled / failed -> still trigger video cleanly after short POP impact beat
      this.deathSafetyTimer = setTimeout(() => this._fireDeathDone(token), 420);
      return false;
    }
    // Safety net in case a browser swallows the audio ended event
    this.deathSafetyTimer = setTimeout(() => this._fireDeathDone(token), 4500);
    return true;
  }

  resetAndPlayBgm() {
    this.bgmWanted = true;
    this.bgmError = null;
    if (!this.bgmEl) return;
    try {
      this.bgmEl.pause();
      this.bgmEl.currentTime = 0;
    } catch {
      // Ignore if media not yet seekable; loop starts from 0 anyway
    }
    this._attemptBgmPlay();
  }

  pauseBgm() {
    this.bgmWanted = false;
    if (!this.bgmEl) return;
    try {
      if (!this.bgmEl.paused) this.bgmEl.pause();
    } catch {
      // Ignore
    }
  }

  resumeBgm() {
    this.bgmWanted = true;
    if (!this.bgmEl) return;
    if (this.bgmEl.paused) {
      this._attemptBgmPlay();
    }
  }

  stopBgmReset() {
    this.bgmWanted = false;
    if (!this.bgmEl) return;
    try {
      this.bgmEl.pause();
      this.bgmEl.currentTime = 0;
    } catch {
      // Ignore
    }
  }

  // ==================== DEATH SOUND (NO OVERLAP) ====================
  stopDeathSound() {
    this.deathToken += 1;
    this._onDeathEndCallback = null;
    if (this.deathSafetyTimer) {
      clearTimeout(this.deathSafetyTimer);
      this.deathSafetyTimer = null;
    }
    if (this.activeDeathSource) {
      try {
        this.activeDeathSource.stop();
      } catch {
        // Already ended
      }
      this.activeDeathSource = null;
    }
    if (this.deathAudioEl) {
      try {
        this.deathAudioEl.pause();
        this.deathAudioEl.currentTime = 0;
      } catch {
        // Ignore
      }
    }
    this.isDeathPlaying = false;
  }

  playDeathSound({ forceRestart = false, token = this.deathToken } = {}) {
    if (!this._canPlaySfx()) return false;
    // Prevent overlapping death sound effects
    if (this.isDeathPlaying && !forceRestart) return false;
    if (forceRestart) this.stopDeathSound();
    const activeToken = token;

    this.deathPlayCount += 1;
    this.isDeathPlaying = true;

    // Prefer decoded Web Audio buffer for instant zero-latency 2x-boosted impact
    if (this.buffers.death && this._canPlayWebAudio()) {
      try {
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        const src = this.ctx.createBufferSource();
        src.buffer = this.buffers.death;
        const gain = this.ctx.createGain();
        // Death hit gets full +200% extra boost (3.0x * 1.25 punch) into limiter directly
        gain.gain.value = Math.max(0, Math.min(4.0, this.settings.sfxVolume * this.deathGainMultiplier * 1.25));
        src.connect(gain);
        gain.connect(this.deathCompressor || this.masterLimiter || this.masterGain);
        this.activeDeathSource = src;
        src.onended = () => {
          if (this.activeDeathSource === src) {
            this.activeDeathSource = null;
            this.isDeathPlaying = false;
            this._fireDeathDone(activeToken);
          }
        };
        src.start(0);
        return true;
      } catch (err) {
        console.warn('[FlappyModi Audio] Death buffer playback failed:', err);
      }
    }

    // Immediate HTML5 <audio> fallback (works even if buffer hasn't finished decoding yet!)
    if (this.deathAudioEl) {
      try {
        this.deathAudioEl.muted = Boolean(this.settings.muted);
        this.deathAudioEl.volume = this._getEffectiveSfxVolume();
        this.deathAudioEl.currentTime = 0;
        const p = this.deathAudioEl.play();
        if (p && typeof p.catch === 'function') {
          p.catch((err) => {
            this.isDeathPlaying = false;
            if (err?.name !== 'AbortError') {
              console.warn('[FlappyModi Audio] Death audio play failed:', err);
              this._fireDeathDone(activeToken);
            }
          });
        }
        return true;
      } catch (err) {
        this.isDeathPlaying = false;
        console.warn('[FlappyModi Audio] Death audio element error:', err);
      }
    }

    // Procedural fallback oscillator only if both audio paths failed
    if (this._canPlayWebAudio()) {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(185, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.06);
      osc.frequency.exponentialRampToValueAtTime(60, now + 0.35);
      gain.gain.setValueAtTime(0.45 * this.settings.sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.onended = () => {
        this.isDeathPlaying = false;
        this._fireDeathDone(activeToken);
      };
      osc.start(now);
      osc.stop(now + 0.37);
      return true;
    }

    this.isDeathPlaying = false;
    return false;
  }

  // Backward-compatible alias used by Settings Test Pop button
  playPop() {
    return this.playDeathSound({ forceRestart: true });
  }

  // ==================== FARTS & ARCADE SFX ====================
  _fallbackFart() {
    if (!this._canPlayWebAudio()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    const startF = 115 + Math.random() * 85;
    osc.frequency.setValueAtTime(startF, now);
    osc.frequency.exponentialRampToValueAtTime(52 + Math.random() * 30, now + 0.28);

    lfo.frequency.value = 18 + Math.random() * 14;
    lfoGain.gain.value = 26;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    filter.type = 'lowpass';
    filter.frequency.value = 540;

    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.10 * this.settings.fartsVolume, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.30);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.31);
    lfo.stop(now + 0.31);
  }

  playFart(force = false) {
    if (!this.settings.fartsEnabled || this.settings.muted) return false;
    const nowMs = performance.now();
    if (!force && (nowMs - this.lastFartAt < 180 || this.activeFartVoices >= 2)) {
      return false;
    }
    this.lastFartAt = nowMs;
    if (!this.ctx) {
      this.unlock();
      return false;
    }

    const list = this.buffers.farts;
    if (list.length > 0) {
      let idx = Math.floor(Math.random() * list.length);
      if (list.length > 1 && idx === this.lastFartIndex) {
        idx = (idx + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
      }
      this.lastFartIndex = idx;
      const rate = 0.88 + Math.random() * 0.28;
      this.activeFartVoices++;
      const src = this._playBuffer(list[idx], 0.36 * this.settings.fartsVolume, rate);
      if (src) {
        src.onended = () => {
          this.activeFartVoices = Math.max(0, this.activeFartVoices - 1);
        };
      } else {
        this.activeFartVoices = Math.max(0, this.activeFartVoices - 1);
      }
      return true;
    }
    this._fallbackFart();
    return true;
  }

  playFlap() {
    if (!this._canPlaySfx() || !this._canPlayWebAudio()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.08);
    gain.gain.setValueAtTime(0.11 * this.settings.sfxVolume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  playClick() {
    if (!this._canPlaySfx()) return;
    if (!this.ctx) {
      this.unlock().then(() => {
        if (this.buffers.click) this._playBuffer(this.buffers.click, 0.55 * this.settings.sfxVolume);
      });
      return;
    }
    if (this.buffers.click) {
      this._playBuffer(this.buffers.click, 0.55 * this.settings.sfxVolume, 0.96 + Math.random() * 0.08);
    } else if (this._canPlayWebAudio()) {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(840, now);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.05);
      gain.gain.setValueAtTime(0.1 * this.settings.sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.06);
    }
  }

  playScore() {
    if (!this._canPlaySfx() || !this._canPlayWebAudio()) return;
    if (this.buffers.score) {
      this._playBuffer(this.buffers.score, 0.55 * this.settings.sfxVolume, 0.97 + Math.random() * 0.06);
    }
    this.maybePlayPassVoice();
  }

  maybePlayPassVoice({ force = false } = {}) {
    if (!this._canPlaySfx() || !this._canPlayWebAudio()) return false;
    // Never trigger during death, death-video, revive, or game over
    if (!this.bgmWanted || this.deathPlayedThisRun || this.isDeathPlaying) return false;
    const list = this.buffers.passVoices;
    if (!list || list.length === 0) return false;
    // Never play both voice sounds simultaneously or create duplicate overlapping instances
    if (this.activePassVoiceSource) return false;

    const now = performance.now();
    if (!force) {
      if (now < this.nextPassVoiceAllowedAt) return false;
      // Guarantee first pillar cross in a run plays a voice, then ~35% chance on later pillars
      const isFirstThisRun = this.nextPassVoiceAllowedAt === 0;
      if (!isFirstThisRun && Math.random() > 0.35) return false;
    }

    const pick = list[Math.floor(Math.random() * list.length)];
    // Volume ~75% of SFX boosted through masterGain so it cuts cleanly over BGM
    const src = this._playBuffer(pick.buffer, 0.75 * this.settings.sfxVolume, 1.0);
    if (!src) return false;

    this.activePassVoiceSource = src;
    this.activePassVoiceKey = pick.key;
    this.passVoicePlayCount += 1;
    // Random 5-9 second cooldown between voice sounds
    this.nextPassVoiceAllowedAt = now + (5000 + Math.random() * 4000);
    src.onended = () => {
      if (this.activePassVoiceSource === src) {
        this.activePassVoiceSource = null;
        this.activePassVoiceKey = null;
      }
    };
    return true;
  }

  stopPassVoice() {
    if (this.activePassVoiceSource) {
      try {
        this.activePassVoiceSource.stop();
      } catch {
        // Already ended
      }
      this.activePassVoiceSource = null;
      this.activePassVoiceKey = null;
    }
  }

  playHighScore() {
    if (!this._canPlaySfx() || !this._canPlayWebAudio()) return;
    if (this.buffers.highscore) {
      this._playBuffer(this.buffers.highscore, 0.72 * this.settings.sfxVolume);
    }
  }

  playKissRevive() {
    if (!this._canPlaySfx()) return false;
    if (this.buffers.kiss && this._canPlayWebAudio()) {
      return Boolean(this._playBuffer(this.buffers.kiss, Math.min(1.3, 0.95 * this.settings.sfxVolume), 1.0));
    }
    // Gentle romantic sparkle fallback chime
    if (this._canPlayWebAudio()) {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((f, idx) => {
        const now = this.ctx.currentTime + idx * 0.08;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now);
        gain.gain.setValueAtTime(0.18 * this.settings.sfxVolume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + 0.36);
      });
      return true;
    }
    return false;
  }

  onReviveResume() {
    // Allow death sound & BGM again on the revived life
    this.deathPlayedThisRun = false;
    this.stopDeathSound();
    this.stopGameOverVoice();
    this.stopPassVoice();
    this.resumeBgm();
  }

  playGameOverVoice() {
    this.stopGameOverVoice();
    if (!this.settings.voiceEnabled || this.settings.muted || !this._canPlayWebAudio()) return;
    if (this.buffers.gameOver) {
      this._playBuffer(this.buffers.gameOver, 0.85 * this.settings.sfxVolume, 1.0, true);
    }
    if (this.settings.speechSynthFallback && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance('Lawre a bhogam!');
        utter.rate = 0.95;
        utter.pitch = 1.15;
        utter.volume = Math.min(1, 0.8 * this.settings.sfxVolume);
        window.speechSynthesis.speak(utter);
      } catch {
        // Ignore speech synthesis errors
      }
    }
  }

  stopGameOverVoice() {
    for (const src of this.activeVoiceSources) {
      try {
        src.stop();
      } catch {
        // Already ended
      }
    }
    this.activeVoiceSources.clear();
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
  }

  getStatus() {
    return {
      muted: Boolean(this.settings.muted),
      bgmEnabled: Boolean(this.settings.bgmEnabled),
      bgmWanted: this.bgmWanted,
      bgmSrc: this.bgmEl?.src || null,
      bgmPaused: this.bgmEl ? this.bgmEl.paused : true,
      bgmLoop: this.bgmEl ? this.bgmEl.loop : false,
      bgmVolume: this.bgmEl ? Number(this.bgmEl.volume.toFixed(2)) : 0,
      bgmCurrentTime: this.bgmEl ? Number(this.bgmEl.currentTime.toFixed(3)) : 0,
      bgmDuration: this.bgmEl && Number.isFinite(this.bgmEl.duration) ? Number(this.bgmEl.duration.toFixed(3)) : 0,
      bgmReadyState: this.bgmEl ? this.bgmEl.readyState : 0,
      bgmError: this.bgmError,
      deathSrc: this.deathAudioEl?.src || null,
      deathBufferLoaded: Boolean(this.buffers.death),
      deathReadyState: this.deathAudioEl ? this.deathAudioEl.readyState : 0,
      deathPlayCount: this.deathPlayCount,
      deathPlayedThisRun: this.deathPlayedThisRun,
      isDeathPlaying: this.isDeathPlaying,
      globalBoostMultiplier: this.globalBoostMultiplier,
      deathGainBoost: this.deathGainMultiplier,
      bgmBoostNodeGain: this.bgmGainNode ? Number(this.bgmGainNode.gain.value.toFixed(2)) : null,
      videoBoostNodeGain: this.videoGainNode ? Number(this.videoGainNode.gain.value.toFixed(2)) : null,
      fartsVolume: Number(this.settings.fartsVolume),
      sfxVolume: Number(this.settings.sfxVolume),
      sfxErrors: [...this.sfxErrors],
      audioContextState: this.ctx?.state || 'uninitialized',
      preloadComplete: this.loaded,
      passVoicesLoaded: this.buffers.passVoices.map((v) => v.key),
      passVoicePlaying: Boolean(this.activePassVoiceSource),
      activePassVoiceKey: this.activePassVoiceKey,
      passVoicePlayCount: this.passVoicePlayCount,
    };
  }
}
