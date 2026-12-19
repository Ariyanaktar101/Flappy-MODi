const KEYS = {
  best: 'flappyModi.bestScore.v1',
  bestByDiff: 'flappyModi.bestByDiff.v1',
  settings: 'flappyModi.settings.v3',
  legacySettingsV2: 'flappyModi.settings.v2',
  legacySettings: 'flappyModi.settings.v1',
  leaderboard: 'flappyModi.leaderboard.v1',
  playerName: 'flappyModi.playerName.v1',
  runs: 'flappyModi.runs.v1',
};

export const DEFAULT_SETTINGS = {
  muted: false,
  fartsEnabled: true,
  fartsVolume: 0.28,
  sfxEnabled: true,
  sfxVolume: 0.90,
  voiceEnabled: true,
  speechSynthFallback: false,
  bgmEnabled: true,
  bgmVolume: 0.85,
  difficulty: 'normal', // easy | normal | pro
};

const SEEDED_LEADERBOARD = [
  { name: 'CHAI_PRO', score: 42, difficulty: 'pro', date: '2026-12-10', seeded: true },
  { name: 'MITRON_99', score: 27, difficulty: 'normal', date: '2026-12-11', seeded: true },
  { name: 'SANSAD_FLY', score: 19, difficulty: 'normal', date: '2026-12-12', seeded: true },
  { name: 'GAS_TURBO', score: 14, difficulty: 'normal', date: '2026-12-14', seeded: true },
  { name: 'DHOL_KING', score: 8, difficulty: 'easy', date: '2026-12-15', seeded: true },
];

function safeGet(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function safeSet(key, val) {
  try {
    window.localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore quota or private-mode restrictions
  }
}

export function loadBestScore() {
  const n = Number(safeGet(KEYS.best, 0));
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

export function saveBestScore(score) {
  const prev = loadBestScore();
  const next = Math.max(prev, Math.floor(score));
  safeSet(KEYS.best, next);
  return { best: next, isNewBest: score > prev && score > 0 };
}

export function loadBestByDifficulty() {
  const data = safeGet(KEYS.bestByDiff, {});
  return {
    easy: Math.max(0, Math.floor(Number(data?.easy) || 0)),
    normal: Math.max(0, Math.floor(Number(data?.normal) || 0)),
    pro: Math.max(0, Math.floor(Number(data?.pro) || 0)),
  };
}

export function saveBestForDifficulty(difficulty, score) {
  const all = loadBestByDifficulty();
  if (score > (all[difficulty] || 0)) {
    all[difficulty] = Math.floor(score);
    safeSet(KEYS.bestByDiff, all);
  }
  return all;
}

export function loadSettings() {
  const saved = safeGet(KEYS.settings, null);
  if (saved && typeof saved === 'object') {
    return { ...DEFAULT_SETTINGS, ...saved };
  }
  // Migrate from v2/v1: keep user prefs (difficulty/mute/toggles) while applying new audio balance
  const legacy = safeGet(KEYS.legacySettingsV2, null) || safeGet(KEYS.legacySettings, null);
  const migrated = {
    ...DEFAULT_SETTINGS,
    ...(legacy && typeof legacy === 'object' ? legacy : {}),
    bgmEnabled: true,
    fartsVolume: DEFAULT_SETTINGS.fartsVolume,
    bgmVolume: DEFAULT_SETTINGS.bgmVolume,
    sfxVolume: DEFAULT_SETTINGS.sfxVolume,
  };
  safeSet(KEYS.settings, migrated);
  return migrated;
}

export function saveSettings(settings) {
  safeSet(KEYS.settings, settings);
}

export function loadPlayerName() {
  const name = safeGet(KEYS.playerName, 'PLAYER');
  return typeof name === 'string' && name.trim() ? name.trim().slice(0, 14) : 'PLAYER';
}

export function savePlayerName(name) {
  const cleaned = String(name || 'PLAYER').trim().replace(/[^\w\s-]/g, '').slice(0, 14) || 'PLAYER';
  safeSet(KEYS.playerName, cleaned.toUpperCase());
  return cleaned.toUpperCase();
}

export function loadLeaderboard() {
  const saved = safeGet(KEYS.leaderboard, null);
  if (Array.isArray(saved) && saved.length > 0) {
    return saved
      .filter((item) => item && typeof item.score === 'number')
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);
  }
  return [...SEEDED_LEADERBOARD];
}

export function recordLeaderboardScore(name, score, difficulty = 'normal') {
  if (score <= 0) return loadLeaderboard();
  const list = loadLeaderboard();
  const cleanedName = savePlayerName(name);
  list.push({
    name: cleanedName,
    score: Math.floor(score),
    difficulty,
    date: new Date().toISOString().slice(0, 10),
    seeded: false,
  });
  const sorted = list
    .sort((a, b) => b.score - a.score || (a.seeded ? 1 : -1))
    .slice(0, 10);
  safeSet(KEYS.leaderboard, sorted);
  return sorted;
}

export function resetLeaderboard() {
  safeSet(KEYS.leaderboard, [...SEEDED_LEADERBOARD]);
  return [...SEEDED_LEADERBOARD];
}

export function incrementRunCount() {
  const count = (Number(safeGet(KEYS.runs, 0)) || 0) + 1;
  safeSet(KEYS.runs, count);
  return count;
}
