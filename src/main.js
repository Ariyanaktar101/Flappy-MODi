import { AudioManager } from './audio.js';
import { FlappyModiEngine } from './engine.js';
import {
  loadBestScore,
  loadLeaderboard,
  loadPlayerName,
  loadSettings,
  recordLeaderboardScore,
  resetLeaderboard,
  saveBestForDifficulty,
  saveBestScore,
  savePlayerName,
  saveSettings,
} from './storage.js';

const GAME_OVER_CAPTIONS = [
  'Parliament adjourned indefinitely!',
  'Zero-G fart thruster ran out of gas!',
  'Rahul stood firm. Respect!',
  'Aap chronology samajhiye... BONK!',
  'Gravity wins 1, Aerodynamics 0!',
  'Time for a tactical chai break!',
  'Oops! Wrong exit at Sansad Bhavan!',
  'Press Restart to unleash maximum boost!',
];

const SPEECH_LINES = [
  'Lawre a bhogam!',
  'Lawre a bhogam!',
  'Lawre a bhogam!',
  'Oops... Mitron!',
];

// DOM references
const canvas = document.getElementById('game-canvas');
const startScreen = document.getElementById('start-screen');
const hud = document.getElementById('hud');
const tapHint = document.getElementById('tap-hint');
const gameoverScreen = document.getElementById('gameover-screen');

const startBestValue = document.getElementById('start-best-value');
const startDiffChip = document.getElementById('start-diff-chip');
const hudScore = document.getElementById('hud-score');
const hudBest = document.getElementById('hud-best');
const goScore = document.getElementById('go-score');
const goBest = document.getElementById('go-best');
const goNewBest = document.getElementById('go-new-best');
const goCaption = document.getElementById('gameover-caption');
const goBubble = document.getElementById('gameover-bubble');

const iconSoundOn = document.getElementById('icon-sound-on');
const iconSoundOff = document.getElementById('icon-sound-off');
const startIconSoundOn = document.getElementById('start-icon-sound-on');
const startIconSoundOff = document.getElementById('start-icon-sound-off');
const btnStartSound = document.getElementById('btn-start-sound');
const btnHudSound = document.getElementById('btn-hud-sound');
const fullscreenLabel = document.getElementById('fullscreen-label');

// Dialogs
const pauseDialog = document.getElementById('pause-dialog');
const settingsDialog = document.getElementById('settings-dialog');
const leaderboardDialog = document.getElementById('leaderboard-dialog');
const leaderboardList = document.getElementById('leaderboard-list');
const deathVideoDialog = document.getElementById('death-video-dialog');
const deathVideoEl = document.getElementById('death-video');
const btnSkipVideo = document.getElementById('btn-skip-video');

// Meloni Love Revive elements & one-time state
const meloniDialog = document.getElementById('meloni-revive-dialog');
const meloniStage = document.getElementById('meloni-stage');
const kissBurst = document.getElementById('kiss-burst');
const btnMeloniHeart = document.getElementById('btn-meloni-heart');
const btnKissRevive = document.getElementById('btn-kiss-revive');
const btnReviveDecline = document.getElementById('btn-revive-decline');
let reviveAnimating = false;
let reviveTimer = null;

function resetMeloniReviveUI() {
  reviveAnimating = false;
  if (reviveTimer) {
    clearTimeout(reviveTimer);
    reviveTimer = null;
  }
  meloniStage?.classList.remove('kissing');
  kissBurst?.classList.add('hidden');
  if (btnKissRevive) btnKissRevive.disabled = false;
  if (btnMeloniHeart) btnMeloniHeart.disabled = false;
  if (btnReviveDecline) btnReviveDecline.disabled = false;
  if (meloniDialog?.open) {
    meloniDialog.close();
  }
}

function showMeloniReviveOffer() {
  if (!meloniDialog || engine.reviveUsed) {
    engine.completeGameOver();
    return;
  }
  resetMeloniReviveUI();
  engine.setReviveState();
  meloniDialog.showModal();
}

function acceptMeloniRevive() {
  if (reviveAnimating || engine.reviveUsed || !meloniDialog?.open) return;
  reviveAnimating = true;
  if (btnKissRevive) btnKissRevive.disabled = true;
  if (btnMeloniHeart) btnMeloniHeart.disabled = true;
  if (btnReviveDecline) btnReviveDecline.disabled = true;

  // Trigger funny Modi-zooms-in-to-kiss-Meloni animation + romantic chime!
  audio.unlock();
  audio.playKissRevive();
  meloniStage?.classList.add('kissing');
  setTimeout(() => {
    if (!reviveAnimating) return;
    kissBurst?.classList.remove('hidden');
  }, 360);

  reviveTimer = setTimeout(() => {
    reviveTimer = null;
    resetMeloniReviveUI();
    // Allow death video/sound again if Modi dies on his revived life
    deathVideoPlayedThisRun = false;
    deathVideoSkippedThisRun = false;
    resetDeathVideo();
    engine.revivePlayer();
  }, 1150);
}

function declineMeloniRevive() {
  if (reviveAnimating || !meloniDialog?.open) return;
  audio.playClick();
  resetMeloniReviveUI();
  engine.completeGameOver();
}

btnMeloniHeart?.addEventListener('click', (e) => {
  e.preventDefault();
  e.stopPropagation();
  acceptMeloniRevive();
});

btnKissRevive?.addEventListener('click', (e) => {
  e.preventDefault();
  e.stopPropagation();
  acceptMeloniRevive();
});

btnReviveDecline?.addEventListener('click', (e) => {
  e.preventDefault();
  e.stopPropagation();
  declineMeloniRevive();
});

meloniDialog?.addEventListener('cancel', (e) => {
  e.preventDefault();
});

// Death video lifecycle state (guarantees single playback per death & clean resets)
let deathVideoPlayedThisRun = false;
let deathVideoRunToken = 0;
let deathVideoSafetyTimer = null;
let deathVideoPlayCount = 0;
let deathVideoLastError = null;
let activeDeathVideoFinish = null;
let deathVideoSkippedThisRun = false;
let deathVideoBlobUrl = null;
let deathVideoPreloaded = false;
let deathVideoStartDelayMs = null;

// Eagerly preload & fully buffer death-video.mp4 into memory before gameplay begins
// so playback starts instantly with zero network/buffer delay after death audio ends!
async function preloadDeathVideo() {
  if (!deathVideoEl || deathVideoPreloaded) return;
  deathVideoPreloaded = true;
  try {
    const res = await fetch('/assets/video/death-video.mp4', { cache: 'force-cache' });
    if (!res.ok) return;
    const blob = await res.blob();
    if (!blob || blob.size === 0) return;
    deathVideoBlobUrl = URL.createObjectURL(blob);
    deathVideoEl.src = deathVideoBlobUrl;
    deathVideoEl.load();
  } catch {
    // Graceful fallback: keep the original /assets/video/death-video.mp4 src attribute
  }
}

// Kick off full in-memory video buffering immediately on boot (never reloads after death!)
preloadDeathVideo();

function resetDeathVideo() {
  deathVideoRunToken += 1;
  activeDeathVideoFinish = null;
  if (deathVideoSafetyTimer) {
    clearTimeout(deathVideoSafetyTimer);
    deathVideoSafetyTimer = null;
  }
  if (deathVideoEl) {
    try {
      if (!deathVideoEl.paused) deathVideoEl.pause();
      if (deathVideoEl.currentTime > 0) deathVideoEl.currentTime = 0;
      deathVideoEl.loop = false;
    } catch {
      // Ignore media reset errors before load
    }
  }
  if (deathVideoDialog?.open) {
    deathVideoDialog.close();
  }
}

function skipDeathVideo() {
  if (!deathVideoDialog?.open || typeof activeDeathVideoFinish !== 'function') return false;
  deathVideoSkippedThisRun = true;
  const done = activeDeathVideoFinish;
  done();
  return true;
}

function playDeathVideoThenGameOver() {
  const afterVideo = () => {
    if (!engine.reviveUsed) {
      showMeloniReviveOffer();
    } else {
      engine.completeGameOver();
    }
  };

  if (deathVideoPlayedThisRun) {
    afterVideo();
    return;
  }
  deathVideoPlayedThisRun = true;
  deathVideoLastError = null;
  deathVideoRunToken += 1;
  const token = deathVideoRunToken;

  if (!deathVideoDialog || !deathVideoEl) {
    afterVideo();
    return;
  }

  let finished = false;
  const finish = () => {
    if (finished || token !== deathVideoRunToken) return;
    finished = true;
    activeDeathVideoFinish = null;
    if (deathVideoSafetyTimer) {
      clearTimeout(deathVideoSafetyTimer);
      deathVideoSafetyTimer = null;
    }
    deathVideoEl.removeEventListener('ended', onEnded);
    deathVideoEl.removeEventListener('error', onError);
    try {
      deathVideoEl.pause();
      deathVideoEl.currentTime = 0;
    } catch {
      // Ignore
    }
    if (deathVideoDialog.open) {
      deathVideoDialog.close();
    }
    afterVideo();
  };
  activeDeathVideoFinish = finish;

  const onEnded = () => finish();
  const onError = () => {
    deathVideoLastError = `Video load/play error (code ${deathVideoEl.error?.code ?? 'unknown'})`;
    console.warn('[FlappyModi Video]', deathVideoLastError);
    finish();
  };

  deathVideoEl.loop = false;
  deathVideoEl.muted = Boolean(settings.muted);
  deathVideoEl.volume = 1.0;
  // Route death video audio through the +200% Web Audio limiter boost (attached once)
  audio.attachVideoBoost(deathVideoEl);
  // Avoid unnecessary seek stall if video is already primed at 0
  try {
    if (deathVideoEl.currentTime > 0.01) deathVideoEl.currentTime = 0;
  } catch {
    // Ignore if not yet seekable
  }

  deathVideoEl.addEventListener('ended', onEnded, { once: true });
  deathVideoEl.addEventListener('error', onError, { once: true });

  const openRequestedAt = performance.now();
  const markStarted = () => {
    if (deathVideoStartDelayMs === null) {
      deathVideoStartDelayMs = Math.round(performance.now() - openRequestedAt);
    }
  };
  deathVideoStartDelayMs = null;
  deathVideoEl.addEventListener('playing', markStarted, { once: true });

  if (!deathVideoDialog.open) {
    deathVideoDialog.showModal();
  }

  // Safety timeout so player is never stuck if video stalls or fails silently
  deathVideoSafetyTimer = setTimeout(finish, 9000);
  deathVideoPlayCount += 1;

  const attempt = deathVideoEl.play();
  if (attempt && typeof attempt.catch === 'function') {
    attempt.catch((err) => {
      if (token !== deathVideoRunToken) return;
      // Retry muted once if browser autoplay policy blocks unmuted playback
      if (err?.name === 'NotAllowedError' && !deathVideoEl.muted) {
        deathVideoEl.muted = true;
        const retry = deathVideoEl.play();
        if (retry && typeof retry.catch === 'function') {
          retry.catch((err2) => {
            deathVideoLastError = `${err2?.name || 'PlayError'}: ${err2?.message || err2}`;
            console.warn('[FlappyModi Video] Muted retry failed:', deathVideoLastError);
            finish();
          });
        }
        return;
      }
      if (err?.name !== 'AbortError') {
        deathVideoLastError = `${err?.name || 'PlayError'}: ${err?.message || err}`;
        console.warn('[FlappyModi Video] Video play rejected:', deathVideoLastError);
        finish();
      }
    });
  }
}

btnSkipVideo?.addEventListener('click', (e) => {
  e.preventDefault();
  e.stopPropagation();
  skipDeathVideo();
});

// Keep Esc from prematurely dismissing the cinematic death video modal
deathVideoDialog?.addEventListener('cancel', (e) => {
  e.preventDefault();
});

// Settings controls
const inputPlayerName = document.getElementById('input-player-name');
const diffButtons = Array.from(document.querySelectorAll('.diff-btn'));
const chkMuted = document.getElementById('chk-muted');
const chkFarts = document.getElementById('chk-farts');
const rngFarts = document.getElementById('rng-farts');
const chkSfx = document.getElementById('chk-sfx');
const rngSfx = document.getElementById('rng-sfx');
const chkVoice = document.getElementById('chk-voice');
const chkSpeech = document.getElementById('chk-speech');
const chkBgm = document.getElementById('chk-bgm');
const rngBgm = document.getElementById('rng-bgm');

// Load persisted state
let settings = loadSettings();
let bestScore = loadBestScore();
let playerName = loadPlayerName();
let hasFlappedOnce = false;
let captionIdx = 0;

// Initialize Audio & Engine
const audio = new AudioManager(settings);
const engine = new FlappyModiEngine(canvas, audio, {
  onStateChange(nextState, info) {
    if (nextState === 'playing' || nextState === 'start') {
      deathVideoPlayedThisRun = false;
      deathVideoSkippedThisRun = false;
      resetDeathVideo();
      resetMeloniReviveUI();
    }
    syncScreens(nextState, info);
  },
  onDeathAudioFinished() {
    playDeathVideoThenGameOver();
  },
  onScore({ score, bestScore: nextBest }) {
    hudScore.textContent = String(score);
    hudBest.textContent = String(nextBest);
    if (nextBest > bestScore) {
      bestScore = nextBest;
      saveBestScore(bestScore);
    }
  },
  onGameOver({ score, bestScore: runBest, isNewBest }) {
    const saved = saveBestScore(Math.max(score, runBest));
    bestScore = saved.best;
    saveBestForDifficulty(settings.difficulty, score);
    recordLeaderboardScore(playerName, score, settings.difficulty);

    goScore.textContent = String(score);
    goBest.textContent = String(bestScore);
    goNewBest.classList.toggle('hidden', !(isNewBest || saved.isNewBest));

    // Rotate hilarious captions & speech bubble
    goCaption.textContent = GAME_OVER_CAPTIONS[captionIdx % GAME_OVER_CAPTIONS.length];
    const line = SPEECH_LINES[captionIdx % SPEECH_LINES.length];
    goBubble.querySelector('span').textContent = line;
    captionIdx++;

    updateBestDisplays();
    syncScreens('gameover');
  },
});

engine.setDifficulty(settings.difficulty);
engine.setBestScore(bestScore);

// Helper: Fallback light dismiss for browsers without <dialog closedby="any">
if (!('closedBy' in HTMLDialogElement.prototype)) {
  const isOutside = (e, dlg) => {
    const r = dlg.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dlg of document.querySelectorAll('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dlg.addEventListener('pointerdown', (e) => {
      pressedOutside = isOutside(e, dlg);
    });
    dlg.addEventListener('pointerup', (e) => {
      if (pressedOutside && isOutside(e, dlg)) dlg.close();
    });
  }
}

function updateBestDisplays() {
  startBestValue.textContent = String(bestScore);
  hudBest.textContent = String(bestScore);
  startDiffChip.textContent = settings.difficulty.toUpperCase();
}

function syncSoundIcons() {
  const muted = Boolean(settings.muted);
  if (deathVideoEl) deathVideoEl.muted = muted;
  iconSoundOn.classList.toggle('hidden', muted);
  iconSoundOff.classList.toggle('hidden', !muted);
  startIconSoundOn.classList.toggle('hidden', muted);
  startIconSoundOff.classList.toggle('hidden', !muted);
  const label = muted ? 'Unmute audio (M)' : 'Mute audio (M)';
  btnStartSound.setAttribute('aria-label', label);
  btnStartSound.setAttribute('title', label);
  btnStartSound.setAttribute('aria-pressed', String(muted));
  btnHudSound.setAttribute('aria-label', label);
  btnHudSound.setAttribute('title', label);
  btnHudSound.setAttribute('aria-pressed', String(muted));
  chkMuted.checked = muted;
}

function syncSettingsUI() {
  inputPlayerName.value = playerName;
  chkMuted.checked = settings.muted;
  chkFarts.checked = settings.fartsEnabled;
  rngFarts.value = String(settings.fartsVolume);
  chkSfx.checked = settings.sfxEnabled;
  rngSfx.value = String(settings.sfxVolume);
  chkVoice.checked = settings.voiceEnabled;
  chkSpeech.checked = settings.speechSynthFallback;
  chkBgm.checked = settings.bgmEnabled;
  rngBgm.value = String(settings.bgmVolume);
  for (const btn of diffButtons) {
    btn.classList.toggle('active', btn.dataset.diff === settings.difficulty);
  }
  syncSoundIcons();
  updateBestDisplays();
}

function persistSettings(patch) {
  settings = { ...settings, ...patch };
  saveSettings(settings);
  audio.updateSettings(settings);
  engine.setDifficulty(settings.difficulty);
  syncSoundIcons();
  updateBestDisplays();
}

function syncScreens(state) {
  startScreen.classList.toggle('hidden', state !== 'start');
  hud.classList.toggle('hidden', state !== 'playing' && state !== 'paused' && state !== 'dying' && state !== 'death-video' && state !== 'revive');
  gameoverScreen.classList.toggle('hidden', state !== 'gameover');

  if (state === 'playing') {
    hudScore.textContent = String(engine.score);
    hudBest.textContent = String(bestScore);
    tapHint.classList.toggle('hidden', hasFlappedOnce);
    if (pauseDialog.open) pauseDialog.close();
  } else {
    tapHint.classList.add('hidden');
  }

  if (state === 'paused' && !pauseDialog.open) {
    pauseDialog.showModal();
  }
}

function renderLeaderboard() {
  const entries = loadLeaderboard();
  leaderboardList.replaceChildren();
  entries.forEach((entry, idx) => {
    const li = document.createElement('li');
    li.className = `lb-item ${idx < 3 ? `top-${idx + 1}` : ''}`;

    const rank = document.createElement('span');
    rank.className = 'lb-rank';
    rank.textContent = idx === 0 ? '👑' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;

    const name = document.createElement('span');
    name.className = 'lb-name';
    name.textContent = entry.name || 'PLAYER';

    const diff = document.createElement('span');
    diff.className = 'lb-diff';
    diff.textContent = entry.difficulty || 'normal';

    const score = document.createElement('span');
    score.className = 'lb-score';
    score.textContent = String(entry.score);

    li.append(rank, name, diff, score);
    leaderboardList.append(li);
  });
}

function handleFlapInput() {
  audio.unlock();
  if (settingsDialog.open || leaderboardDialog.open || pauseDialog.open || deathVideoDialog?.open || meloniDialog?.open) return;
  if (engine.state === 'playing') {
    hasFlappedOnce = true;
    tapHint.classList.add('hidden');
    engine.flap(false);
  }
}

function toggleFullscreen() {
  const doc = document;
  const el = document.getElementById('game-shell');
  const fsEl = doc.fullscreenElement || doc.webkitFullscreenElement;
  if (!fsEl) {
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    req?.call(el)?.catch(() => {});
  } else {
    const exit = doc.exitFullscreen || doc.webkitExitFullscreen;
    exit?.call(doc)?.catch(() => {});
  }
}

document.addEventListener('fullscreenchange', () => {
  const active = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  fullscreenLabel.textContent = active ? 'Exit Full' : 'Fullscreen';
  engine.resize();
});

// ==================== BUTTON LISTENERS ====================
document.getElementById('btn-play').addEventListener('click', () => {
  audio.unlock();
  audio.playClick();
  hasFlappedOnce = false;
  engine.startGame();
});

document.getElementById('btn-restart').addEventListener('click', () => {
  audio.unlock();
  audio.playClick();
  hasFlappedOnce = false;
  engine.startGame();
});

document.getElementById('btn-home').addEventListener('click', () => {
  audio.unlock();
  audio.playClick();
  engine.goHome();
});

document.getElementById('btn-settings').addEventListener('click', () => {
  audio.unlock();
  audio.playClick();
  syncSettingsUI();
  settingsDialog.showModal();
});

document.getElementById('btn-leaderboard').addEventListener('click', () => {
  audio.unlock();
  audio.playClick();
  renderLeaderboard();
  leaderboardDialog.showModal();
});

document.getElementById('btn-fullscreen').addEventListener('click', () => {
  audio.unlock();
  audio.playClick();
  toggleFullscreen();
});

btnStartSound.addEventListener('click', (e) => {
  e.stopPropagation();
  audio.unlock();
  persistSettings({ muted: !settings.muted });
  if (!settings.muted) audio.playClick();
});

btnHudSound.addEventListener('click', (e) => {
  e.stopPropagation();
  audio.unlock();
  persistSettings({ muted: !settings.muted });
  if (!settings.muted) audio.playClick();
});

document.getElementById('btn-hud-pause').addEventListener('click', (e) => {
  e.stopPropagation();
  audio.unlock();
  audio.playClick();
  engine.togglePause();
});

// Pause dialog buttons
document.getElementById('btn-resume').addEventListener('click', () => {
  audio.playClick();
  pauseDialog.close();
  if (engine.state === 'paused') engine.togglePause();
});

document.getElementById('btn-pause-restart').addEventListener('click', () => {
  audio.playClick();
  pauseDialog.close();
  hasFlappedOnce = false;
  engine.startGame();
});

document.getElementById('btn-pause-settings').addEventListener('click', () => {
  audio.playClick();
  syncSettingsUI();
  settingsDialog.showModal();
});

document.getElementById('btn-pause-home').addEventListener('click', () => {
  audio.playClick();
  pauseDialog.close();
  engine.goHome();
});

pauseDialog.addEventListener('cancel', (e) => {
  e.preventDefault();
  pauseDialog.close();
  if (engine.state === 'paused') engine.togglePause();
});

// Settings inputs
inputPlayerName.addEventListener('change', () => {
  playerName = savePlayerName(inputPlayerName.value);
  inputPlayerName.value = playerName;
});

for (const btn of diffButtons) {
  btn.addEventListener('click', () => {
    audio.playClick();
    const diff = btn.dataset.diff;
    persistSettings({ difficulty: diff });
    for (const b of diffButtons) b.classList.toggle('active', b === btn);
  });
}

chkMuted.addEventListener('change', () => persistSettings({ muted: chkMuted.checked }));
chkFarts.addEventListener('change', () => persistSettings({ fartsEnabled: chkFarts.checked }));
rngFarts.addEventListener('input', () => persistSettings({ fartsVolume: Number(rngFarts.value) }));
chkSfx.addEventListener('change', () => persistSettings({ sfxEnabled: chkSfx.checked }));
rngSfx.addEventListener('input', () => persistSettings({ sfxVolume: Number(rngSfx.value) }));
chkVoice.addEventListener('change', () => persistSettings({ voiceEnabled: chkVoice.checked }));
chkSpeech.addEventListener('change', () => persistSettings({ speechSynthFallback: chkSpeech.checked }));
chkBgm.addEventListener('change', () => {
  audio.unlock().then(() => persistSettings({ bgmEnabled: chkBgm.checked }));
});
rngBgm.addEventListener('input', () => persistSettings({ bgmVolume: Number(rngBgm.value) }));

// Soundboard test buttons inside settings
document.getElementById('btn-test-fart').addEventListener('click', () => {
  audio.unlock().then(() => audio.playFart(true));
});
document.getElementById('btn-test-pop').addEventListener('click', () => {
  audio.unlock().then(() => audio.playPop());
});
document.getElementById('btn-test-voice').addEventListener('click', () => {
  audio.unlock().then(() => audio.playGameOverVoice());
});

document.getElementById('btn-lb-reset').addEventListener('click', () => {
  audio.playClick();
  resetLeaderboard();
  renderLeaderboard();
});

// ==================== GAMEPLAY INPUTS ====================
canvas.addEventListener('pointerdown', (e) => {
  if (e.button && e.button !== 0) return;
  e.preventDefault();
  handleFlapInput();
});

window.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;

  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
    e.preventDefault();
    if (deathVideoDialog?.open) {
      if (e.code === 'Space' && !e.repeat) {
        e.stopPropagation();
        skipDeathVideo();
      }
      return;
    }
    if (meloniDialog?.open) return;
    if (settingsDialog.open || leaderboardDialog.open) return;
    if (engine.state === 'playing') {
      if (!e.repeat) handleFlapInput();
    } else if (engine.state === 'start' && !e.repeat) {
      audio.unlock();
      audio.playClick();
      hasFlappedOnce = false;
      engine.startGame();
    } else if (engine.state === 'gameover' && !e.repeat) {
      audio.unlock();
      audio.playClick();
      hasFlappedOnce = false;
      engine.startGame();
    }
  } else if (e.code === 'KeyP' || e.code === 'Escape') {
    if (settingsDialog.open || leaderboardDialog.open || deathVideoDialog?.open || meloniDialog?.open) return;
    if (engine.state === 'playing' || engine.state === 'paused') {
      e.preventDefault();
      engine.togglePause();
    }
  } else if (e.code === 'KeyM' && !e.repeat) {
    persistSettings({ muted: !settings.muted });
  } else if (e.code === 'KeyR' && engine.state === 'gameover' && !e.repeat) {
    audio.playClick();
    hasFlappedOnce = false;
    engine.startGame();
  }
});

// Pause automatically if tab is hidden mid-run
document.addEventListener('visibilitychange', () => {
  if (document.hidden && engine.state === 'playing') {
    engine.togglePause();
  }
});

window.addEventListener('resize', () => engine.resize());

// Clean up any stale dialog returnValue on close
for (const dlg of [pauseDialog, settingsDialog, leaderboardDialog]) {
  dlg.addEventListener('close', () => {
    dlg.returnValue = '';
  });
}

// Initial boot
syncSettingsUI();
syncScreens('start');
engine.resize();
engine.start();

// Expose tiny debug hook for automated smoke verification
window.__FLAPPY_MODI__ = {
  getState: () => ({
    state: engine.state,
    score: engine.score,
    bestScore,
    obstacles: engine.obstacles.length,
    modiY: Math.round(engine.modi.y),
    assetsReady: engine.assetsReady,
    audio: audio.getStatus(),
    revive: {
      open: Boolean(meloniDialog?.open),
      used: Boolean(engine.reviveUsed),
      animating: reviveAnimating,
      invulnTimer: Number((engine.invulnTimer || 0).toFixed(2)),
    },
    video: {
      open: Boolean(deathVideoDialog?.open),
      paused: deathVideoEl ? deathVideoEl.paused : true,
      currentTime: deathVideoEl ? Number(deathVideoEl.currentTime.toFixed(3)) : 0,
      duration: deathVideoEl && Number.isFinite(deathVideoEl.duration) ? Number(deathVideoEl.duration.toFixed(3)) : 0,
      readyState: deathVideoEl ? deathVideoEl.readyState : 0,
      src: deathVideoEl?.getAttribute('src') || null,
      inMemoryBlob: Boolean(deathVideoBlobUrl),
      startDelayMs: deathVideoStartDelayMs,
      loop: Boolean(deathVideoEl?.loop),
      controls: Boolean(deathVideoEl?.controls),
      playCount: deathVideoPlayCount,
      playedThisRun: deathVideoPlayedThisRun,
      skippedThisRun: deathVideoSkippedThisRun,
      error: deathVideoLastError,
    },
  }),
  getAudioStatus: () => audio.getStatus(),
};
