import type { WorldContext } from '@portalverse/core/types';
import type { DogJumpStyle } from './dogJump';

const STORAGE_KEY = 'jp-apartment.dog-jump.v1';

export function readDogJumpStyle(): DogJumpStyle {
  try { return localStorage.getItem(STORAGE_KEY) === 'comical' ? 'comical' : 'realistic'; }
  catch { return 'realistic'; }
}

/** Room preference lives in the existing Controls dialog, away from gameplay/touch controls. */
export function mountDogJumpControls(ctx: WorldContext) {
  let style = readDogJumpStyle();
  ctx.onActivate(() => {
    const modal = document.querySelector('#modal-controls .modal');
    if (!modal) return;
    const panel = document.createElement('div');
    panel.className = 'perf-settings-box'; panel.dataset.apartmentJumpControls = '';
    const title = document.createElement('h4'); title.textContent = 'Apartment';
    const row = document.createElement('div'); row.className = 'perf-settings-row';
    const label = document.createElement('label'); label.textContent = 'Dog window jump';
    const select = document.createElement('select'); select.setAttribute('aria-label', 'Dog window jump');
    for (const [value, text] of [['realistic', 'Realistic'], ['comical', 'Comical (original)']]) {
      const option = document.createElement('option'); option.value = value; option.textContent = text; select.append(option);
    }
    select.value = style;
    select.addEventListener('change', () => {
      style = select.value === 'comical' ? 'comical' : 'realistic';
      try { localStorage.setItem(STORAGE_KEY, style); } catch { /* Still works for this visit. */ }
    });
    const hint = document.createElement('p'); hint.className = 'perf-settings-summary';
    hint.textContent = 'Choose a lower leap or the original extra-high jump. Saved on this device.';
    label.append(select); row.append(label); panel.append(title, row, hint);
    modal.insertBefore(panel, modal.querySelector('.modal-footer'));
    return () => panel.remove();
  });
  return () => style;
}
