import type { FrameworkGame } from './game';
import { getRun } from './game';

type MetricEvent = Record<string, string | number | boolean>;
type YandexMetrika = (counterId: number, method: string, ...args: unknown[]) => void;

declare global {
  interface Window { ym?: YandexMetrika }
}

const VERSION = import.meta.env.VITE_GAME_VERSION ?? '1.0.0';
const PLAYER_ID_KEY = 'pioneer-analytics-player-v1';
const ATTEMPT_ID_KEY = 'pioneer-analytics-attempt-v1';
const STARTED_KEY = 'pioneer-analytics-started-v1';
const FIRST_SQUARE_KEY = 'pioneer-analytics-first-square-v1';
const WATER_UNLOCKED_KEY = 'pioneer-analytics-water-unlocked-v1';
const WATER_ATTEMPT_KEY = 'pioneer-analytics-water-attempt-v1';
const METRIKA_ID = Number(import.meta.env.VITE_YANDEX_METRIKA_ID);
const GOALS = {
  first_square_cleared: '711996443',
  water_unlocked: '711996464',
  attempt_started: '711996465',
  attempt_ended: '711996487',
  upgrade_purchased: '711996511',
} as const;
const metrikaWindow = window as Window & { ym?: YandexMetrika & { a?: unknown[][] } };

function persistentId(key: string): string {
  try {
    const existing = localStorage.getItem(key);
    if (existing) return existing;
    const id = crypto.randomUUID();
    localStorage.setItem(key, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

function sendGoal(goal: keyof typeof GOALS, params: MetricEvent = {}): void {
  if (!Number.isSafeInteger(METRIKA_ID) || METRIKA_ID <= 0 || !metrikaWindow.ym) return;
  metrikaWindow.ym(METRIKA_ID, 'reachGoal', GOALS[goal], {
    game_version: VERSION,
    player_id: persistentId(PLAYER_ID_KEY),
    attempt_id: persistentId(ATTEMPT_ID_KEY),
    ...params,
  });
}

function addMetrikaScript(counterId: number): void {
  if (document.querySelector('[data-yandex-metrika]')) return;
  metrikaWindow.ym = metrikaWindow.ym || Object.assign((...args: unknown[]) => {
    (metrikaWindow.ym!.a ??= []).push(args);
  }, { a: [] as unknown[][] });
  metrikaWindow.ym(counterId, 'init', {
    ssr: true,
    webvisor: true,
    clickmap: true,
    ecommerce: 'dataLayer',
    referrer: document.referrer,
    url: location.href,
    accurateTrackBounce: true,
    trackLinks: true,
  });
  const script = document.createElement('script');
  script.async = true;
  script.dataset.yandexMetrika = String(counterId);
  script.src = `https://mc.yandex.ru/metrika/tag.js?id=${counterId}`;
  document.head.append(script);
}

export function setupAnalytics(game: FrameworkGame): void {
  if (!Number.isSafeInteger(METRIKA_ID) || METRIKA_ID <= 0) return;
  addMetrikaScript(METRIKA_ID);

  let attemptStartedAt = Date.now();
  let wasStarted = localStorage.getItem(STARTED_KEY) === '1';
  let wasWaterUnlocked = localStorage.getItem(WATER_UNLOCKED_KEY) === '1';
  let wasFirstSquareCleared = localStorage.getItem(FIRST_SQUARE_KEY) === '1';
  let lastAttemptId = persistentId(ATTEMPT_ID_KEY);

  if (!wasStarted) {
    sendGoal('attempt_started', { start_type: 'first_launch' });
    localStorage.setItem(STARTED_KEY, '1');
    wasStarted = true;
  }

  function startAttempt(startType: 'restart' | 'new_cycle'): void {
    const nextId = crypto.randomUUID();
    try { localStorage.setItem(ATTEMPT_ID_KEY, nextId); } catch { /* Analytics is optional. */ }
    lastAttemptId = nextId;
    attemptStartedAt = Date.now();
    wasWaterUnlocked = false;
    wasFirstSquareCleared = false;
    try {
      localStorage.removeItem(WATER_ATTEMPT_KEY);
      localStorage.removeItem(WATER_UNLOCKED_KEY);
      localStorage.removeItem(FIRST_SQUARE_KEY);
    } catch { /* Analytics is optional. */ }
    sendGoal('attempt_started', { start_type: startType });
  }

  window.addEventListener('pioneer:attempt-restart', () => startAttempt('restart'));
  window.addEventListener('pioneer:new-cycle', () => startAttempt('new_cycle'));
  window.addEventListener('pioneer:attempt-ended', event => {
    const detail = (event as CustomEvent<MetricEvent>).detail ?? {};
    sendGoal('attempt_ended', detail);
  });

  const initial = game.bus.read();
  const initialRun = getRun(initial);
  const currentAttemptWater = localStorage.getItem(WATER_ATTEMPT_KEY) === lastAttemptId;
  wasWaterUnlocked ||= currentAttemptWater && !!initialRun.unlocked.water;
  wasFirstSquareCleared ||= initialRun.layer > 0 || initialRun.furthest > 0;

  game.bus.subscribe(event => {
    if (event.type === 'run.visual-transition' && event.source === 'gameplay' && typeof event.payload === 'object' && event.payload !== null) {
      const payload = event.payload as { kind?: string; won?: boolean; challenge?: number };
      if (payload.kind === 'boundary-return' || payload.kind === 'reset') {
        sendGoal('attempt_ended', {
          square: getRun(game.bus.read()).furthest + 1,
          phase: getRun(game.bus.read()).challenge || 'normal',
          duration_seconds: Math.round((Date.now() - attemptStartedAt) / 1000),
          outcome: payload.kind === 'boundary-return' ? 'boundary_reset' : 'boss_timeout_reset',
          score: Math.floor(game.bus.read().resources.breakthrough.amount),
        });
        startAttempt('restart');
      } else if (payload.kind === 'complete') {
        sendGoal('attempt_ended', {
          square: getRun(game.bus.read()).furthest + 1,
          phase: getRun(game.bus.read()).challenge || 'normal',
          duration_seconds: Math.round((Date.now() - attemptStartedAt) / 1000),
          outcome: 'completed',
          score: Math.floor(game.bus.read().resources.breakthrough.amount),
        });
        startAttempt('new_cycle');
      } else if (payload.kind === 'challenge-exit' && payload.won === false) {
        sendGoal('attempt_ended', {
          square: getRun(game.bus.read()).furthest + 1,
          phase: payload.challenge ?? (getRun(game.bus.read()).challenge || 'challenge'),
          duration_seconds: Math.round((Date.now() - attemptStartedAt) / 1000),
          outcome: 'challenge_failed',
          score: Math.floor(game.bus.read().resources.breakthrough.amount),
        });
      }
    }
  });

  window.setInterval(() => {
    const state = game.bus.read();
    const run = getRun(state);
    if (!wasFirstSquareCleared && run.layer > 0) {
      sendGoal('first_square_cleared', { duration_seconds: Math.round((Date.now() - attemptStartedAt) / 1000) });
      wasFirstSquareCleared = true;
      try { localStorage.setItem(FIRST_SQUARE_KEY, '1'); } catch { /* Analytics is optional. */ }
    }
    if (!wasWaterUnlocked && run.unlocked.water) {
      sendGoal('water_unlocked', { square: run.furthest + 1, duration_seconds: Math.round((Date.now() - attemptStartedAt) / 1000) });
      wasWaterUnlocked = true;
      try {
        localStorage.setItem(WATER_UNLOCKED_KEY, '1');
        localStorage.setItem(WATER_ATTEMPT_KEY, lastAttemptId);
      } catch { /* Analytics is optional. */ }
    }
  }, 1000);
}

export function trackPurchase(kind: 'weapon' | 'upgrade', id: string, game: FrameworkGame): void {
  const run = getRun(game.bus.read());
  sendGoal('upgrade_purchased', {
    upgrade_id: id,
    upgrade_type: kind,
    square: run.furthest + 1,
    phase: run.challenge || 'normal',
  });
}
