import { current, update, ranges, lightingDefaults, observeLighting, type LoftLighting } from './lighting';
type Key = keyof LoftLighting;

/** Attached only while this room is active; returned cleanup removes all UI/listeners. */
export function mountLightingControls(): () => void {
  const host = document.createElement('aside');
  host.setAttribute('aria-label', 'Apartment lighting');
  host.style.cssText = 'position:fixed;top:calc(var(--hud-top-bottom, 120px) + 12px);left:16px;z-index:25;width:min(290px,calc(100vw - 32px));color:#f8eadb;font:13px/1.4 system-ui;';
  const toggle = document.createElement('button');
  toggle.textContent = 'Apartment lighting';
  toggle.style.cssText = 'padding:9px 13px;border:1px solid #ffffff30;border-radius:10px;background:#171c28ed;color:inherit;font:inherit;cursor:pointer;';
  toggle.setAttribute('aria-expanded', 'false');
  const panel = document.createElement('div');
  panel.dataset.roomHudInteractive = '';
  panel.hidden = true;
  panel.style.cssText = 'margin-top:8px;padding:16px;border:1px solid #ffffff30;border-radius:12px;background:#171c28f5;max-height:calc(100dvh - 230px);overflow:auto;';
  const hint = document.createElement('p');
  hint.textContent = 'Saved on this browser. Changes affect only this apartment.';
  hint.style.cssText = 'margin:0 0 12px;color:#b8bfce;font-size:12px;';
  panel.append(hint);
  const fields: Array<() => void> = [];
  const labels: Record<Key, [string, string]> = {
    city: ['City brightness', 'The Makiki skyline seen through the windows.'],
    environment: ['HDRI lighting', 'Environment light and reflections on surfaces.'],
    fill: ['Ambient fill', 'Soft room-wide light; lower for deeper shadows.'],
    lamps: ['Lamp light', 'Lampshade glow and warm light on nearby surfaces.'],
  };
  for (const key of Object.keys(labels) as Key[]) {
    const label = document.createElement('label');
    label.style.cssText = 'display:block;margin:12px 0;';
    label.title = labels[key][1];
    const caption = document.createElement('span');
    caption.textContent = labels[key][0];
    const value = document.createElement('output');
    value.style.cssText = 'float:right;font-variant-numeric:tabular-nums;color:#ffc68d;';
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = String(ranges[key]);
    slider.step = '0.01';
    slider.setAttribute('aria-label', labels[key][0]);
    slider.style.cssText = 'display:block;width:100%;margin:8px 0;accent-color:#ffb36b;';
    slider.addEventListener('input', () => update({ ...current, [key]: Number(slider.value) }));
    fields.push(() => {
      slider.value = String(current[key]);
      value.value = current[key].toFixed(2);
    });
    label.append(caption, value, slider);
    panel.append(label);
  }
  const reset = document.createElement('button');
  reset.textContent = 'Reset to dusk lighting';
  reset.style.cssText = toggle.style.cssText;
  reset.addEventListener('click', () => update(lightingDefaults));
  panel.append(reset);
  const refresh = () => { for (const field of fields) field(); };
  const unsubscribe = observeLighting(refresh);
  function setOpen(open: boolean) {
    if (open && document.pointerLockElement) document.exitPointerLock();
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  }
  toggle.addEventListener('click', () => setOpen(panel.hidden));
  host.addEventListener('pointerdown', event => event.stopPropagation());
  host.addEventListener('click', event => event.stopPropagation());
  host.addEventListener('keydown', event => event.stopPropagation());
  host.append(toggle, panel);
  document.getElementById('room-hud')?.append(host);
  return () => {
    unsubscribe();
    host.remove();
  };
}
