import { FrameworkGame, SAVE_KEY } from './game';
import type { GameState } from '../core/model';
import { parseGameState, serializeGameState } from './saveCodec';

const SLOT_PREFIX = 'pioneer-save-slot-v1-';
const SLOT_COUNT = 10;

function encodeSave(raw: string): string {
  const bytes = new TextEncoder().encode(raw);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function decodeSave(input: string): string {
  const text = input.trim();
  const marker = '#save=';
  if (text.startsWith('{')) return text;
  const encoded = text.includes(marker) ? text.slice(text.indexOf(marker) + marker.length).split('&')[0] : text;
  const binary = atob(decodeURIComponent(encoded));
  return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, char => char.charCodeAt(0)));
}

function validateSave(text: string): string {
  const raw = decodeSave(text);
  const state = parseGameState(raw) as GameState;
  if (!state || state.version !== 1 || !state.resources || !state.characters?.main || !state.maps || !state.tiles ||
      !state.upgradeLevels || !state.moduleData?.run || !Object.keys(state.maps).length ||
      !Object.values(state.maps).every(map => Number.isFinite(map.width) && Number.isFinite(map.height) && map.width > 0 && map.height > 0) ||
      !Object.values(state.resources).every(resource => Number.isFinite(resource.amount) && resource.amount >= 0)) throw new Error('Неверный формат сохранения.');
  // Construct a temporary instance before replacing the current save.
  new FrameworkGame(state);
  return serializeGameState(state);
}

export function setupSaves(game: FrameworkGame, beforeReload: () => void): void {
  const dialog = document.createElement('dialog');
  dialog.className = 'saves-dialog';
  dialog.innerHTML = `<div class="saves-header"><h2>Сохранения</h2><button type="button" data-save-action="close" aria-label="Закрыть">×</button></div>
    <p>Слоты хранятся в этом браузере. Скопируйте текст или ссылку, чтобы перенести прогресс.</p>
    <textarea aria-label="Текст сохранения" placeholder="Вставьте сюда сохранение или ссылку"></textarea>
    <div class="saves-actions"><button data-save-action="export">Экспорт текущей игры</button><button data-save-action="link">Создать ссылку</button><button data-save-action="copy">Копировать текст</button><button data-save-action="import">Загрузить вставленное</button></div>
    <p class="saves-status" aria-live="polite"></p><div class="saves-slots"></div>`;
  document.body.append(dialog);
  const text = dialog.querySelector('textarea')!;
  const status = dialog.querySelector<HTMLElement>('.saves-status')!;
  const slots = dialog.querySelector<HTMLElement>('.saves-slots')!;
  function refresh(): void {
    slots.replaceChildren();
    for (let i = 0; i < SLOT_COUNT; i++) {
      const row = document.createElement('div'); row.className = 'save-slot';
      let entry: { savedAt?: number; data?: string } | null = null;
      try { entry = JSON.parse(localStorage.getItem(SLOT_PREFIX + i) ?? 'null'); } catch { /* invalid slot */ }
      const label = document.createElement('span');
      label.textContent = `Слот ${i + 1} · ${entry?.data ? (entry.savedAt ? new Date(entry.savedAt).toLocaleString('ru-RU') : 'сохранение') : 'пусто'}`;
      row.append(label);
      for (const [action, caption] of [['store', 'Сохранить'], ['paste', 'Вставить'], ['load', 'Загрузить'], ['export-slot', 'Экспорт']] as const) {
        const button = document.createElement('button'); button.type = 'button'; button.textContent = caption;
        button.dataset.saveAction = action; button.dataset.slot = String(i);
        if ((action === 'load' || action === 'export-slot') && !entry?.data) button.disabled = true;
        row.append(button);
      }
      slots.append(row);
    }
  }
  function load(raw: string): void {
    const validated = validateSave(raw);
    if (!confirm('Загрузить сохранение? Текущий прогресс будет заменён.')) return;
    localStorage.setItem(SAVE_KEY, validated);
    beforeReload(); location.reload();
  }
  document.getElementById('save-menu-open')!.addEventListener('click', () => { refresh(); status.textContent = ''; dialog.showModal(); });
  dialog.addEventListener('click', async event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-save-action]');
    if (!button || button.disabled) return;
    const action = button.dataset.saveAction;
    const key = SLOT_PREFIX + button.dataset.slot;
    try {
      if (action === 'close') { dialog.close(); return; }
      if (action === 'export') { text.value = encodeSave(serializeGameState(game.bus.snapshot())); status.textContent = 'Сохранение готово к копированию.'; }
      if (action === 'link') {
        const url = new URL(location.href); url.hash = `save=${encodeURIComponent(encodeSave(serializeGameState(game.bus.snapshot())))}`;
        text.value = url.toString(); status.textContent = 'Ссылка готова к копированию.';
      }
      if (action === 'copy') { await navigator.clipboard.writeText(text.value); status.textContent = 'Скопировано.'; }
      if (action === 'import') load(text.value);
      if (action === 'store' || action === 'paste') {
        const data = encodeSave(action === 'store' ? serializeGameState(game.bus.snapshot()) : validateSave(text.value));
        if (localStorage.getItem(key) && !confirm('Перезаписать этот слот?')) return;
        localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data })); refresh(); status.textContent = 'Слот сохранён.';
      }
      if (action === 'load' || action === 'export-slot') {
        const entry = JSON.parse(localStorage.getItem(key) ?? 'null') as { data?: string } | null;
        if (!entry?.data) throw new Error('Слот пуст.');
        if (action === 'load') load(entry.data); else { text.value = encodeSave(validateSave(entry.data)); status.textContent = 'Сохранение из слота готово к копированию.'; }
      }
    } catch (error) { status.textContent = `Ошибка: ${error instanceof Error ? error.message : String(error)}`; }
  });
  if (location.hash.startsWith('#save=')) {
    text.value = location.href; history.replaceState(null, '', location.pathname + location.search);
    refresh(); dialog.showModal(); status.textContent = 'Проверьте сохранение и выберите загрузку или слот.';
  }
}
