import { paperBackground } from './paper';
import { pages } from './pages';
import type { HeldBookHit, TableBook } from './model';
import css from './reader.css?inline';

export function openReader(
  book: TableBook, canvas: HTMLCanvasElement, bookAtPointer: (e: PointerEvent) => HeldBookHit, onClose: () => void,
  settleIntoSeat: (onArrival: () => void) => void, examineFirst: boolean, lookAround: (dx: number, dy: number) => void,
) {
  let phase: 'inspection' | 'seating' | 'reading' = 'inspection';
  const reader = document.createElement('section');
  reader.className = 'train-reader';
  reader.setAttribute('aria-label', 'The Bottle Imp by Robert Louis Stevenson');
  const style = document.createElement('style');
  style.textContent = css;
  const article = document.createElement('article');
  article.hidden = true;
  article.setAttribute('aria-label', 'Large print');
  const nav = document.createElement('nav');
  nav.setAttribute('aria-label', 'Book controls');
  reader.append(style, article, nav);
  const hint = (shortcut: string, label: string, action?: () => void) => {
    const el = document.createElement(action ? 'button' : 'span');
    const key = document.createElement('kbd');
    key.textContent = shortcut;
    el.append(key, ' ' + label);
    if (action) el.onclick = action;
    nav.append(el);
    return el;
  };
  const look = hint('Drag outside', 'Look around');
  const rotate = hint('Drag book', 'Rotate book');
  const rotateKey = rotate.querySelector('kbd')!;
  const previous = hint('←', 'Previous page', () => step(-1)) as HTMLButtonElement;
  const next = hint('→', 'Next page', () => step(1)) as HTMLButtonElement;
  const progress = document.createElement('output');
  nav.append(progress);
  const enlarge = hint('L', 'Large print', togglePrint);
  const putBack = hint('E', 'Close book', close);
  const read = hint('E', 'Sit and read', startReading);
  const cancel = hint('Esc', 'Put back', close);
  function startReading() {
    if (phase !== 'inspection') return;
    phase = 'seating';
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    clearDrag();
    refresh();
    settleIntoSeat(() => {
      if (events.signal.aborted) return;
      phase = 'reading';
      void book.open().then(refresh);
    });
  }
  function togglePrint() {
    article.hidden = !article.hidden;
    if (!article.hidden && document.pointerLockElement === canvas) document.exitPointerLock();
    refresh();
  }
  function refresh() {
    if (events.signal.aborted) return;
    const inspecting = phase !== 'reading';
    const largePrint = !article.hidden;
    look.hidden = inspecting || largePrint;
    rotate.hidden = phase === 'seating' || largePrint;
    rotateKey.textContent = inspecting ? 'Drag' : 'Drag book';
    for (const el of [previous, next, progress, enlarge, putBack]) el.hidden = inspecting;
    read.hidden = phase !== 'inspection';
    cancel.hidden = !inspecting;
    if (inspecting) return;
    const n = book.spread;
    progress.textContent = `${n} / ${book.lastSpread}`;
    previous.disabled = n <= 1;
    next.disabled = n >= book.lastSpread;
    enlarge.setAttribute('aria-pressed', String(!article.hidden));
    article.replaceChildren();
    if (article.hidden) return;
    article.style.backgroundImage = paperBackground();
    for (const page of pages().slice(n * 2 - 1, n * 2 + 1)) {
      if (page.kind === 'title') {
        const title = document.createElement('h2');
        title.textContent = 'The Bottle Imp';
        const author = document.createElement('p');
        author.textContent = 'Robert Louis Stevenson · Illustrations by William Hatherell';
        article.append(title, author);
      } else if (page.kind === 'text') {
        for (const paragraph of page.lines.join(' ').split('　').filter(s => s.trim())) {
          const p = document.createElement('p');
          p.textContent = paragraph.trim();
          article.append(p);
        }
      } else if (page.kind === 'plate') {
        const figure = document.createElement('figure');
        const img = book.plateImage(page.url);
        if (img) {
          img.alt = page.caption;
          figure.append(img);
        }
        const caption = document.createElement('figcaption');
        caption.textContent = page.caption;
        figure.append(caption);
        article.append(figure);
      }
    }
    article.scrollTop = 0;
  }
  function step(dir: number) {
    const next = book.spread + dir;
    if (book.canTurn && next >= 1 && next <= book.lastSpread) void book.turn(next).then(refresh);
  }
  let heldArrow = '', flipFrame = 0;
  function stopFlipping() {
    heldArrow = '';
    cancelAnimationFrame(flipFrame);
  }
  function flipWhileHeld() {
    step(heldArrow === 'ArrowLeft' ? -1 : 1);
    flipFrame = requestAnimationFrame(flipWhileHeld);
  }
  function keyUp(e: KeyboardEvent) {
    if (e.code === heldArrow) stopFlipping();
  }
  function key(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof HTMLElement && e.target.closest('input, textarea, [contenteditable="true"]')) return;
    if (['Escape', 'KeyE', 'KeyL', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (phase !== 'reading') {
        if (e.code === 'KeyE') startReading();
        else if (e.code === 'Escape') close();
        return;
      }
      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        stopFlipping();
        heldArrow = e.code;
        flipWhileHeld();
      } else if (e.code === 'KeyL') togglePrint();
      else if (e.code === 'Escape' && document.pointerLockElement === canvas) document.exitPointerLock();
      else close();
    } else if (e.code !== 'Tab' && e.code !== 'Enter' && e.code !== 'Space') {
      e.stopPropagation();
    }
  }

  let drag: { id: number; outside: boolean; largePrint: boolean; side: number; x: number; y: number; distance: number } | undefined;
  function down(e: PointerEvent) {
    if (drag || (e.button !== 0 && e.button !== 2)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (phase === 'seating') return;
    const largePrint = !article.hidden;
    const hit = phase === 'reading' && !largePrint && e.button === 0 ? bookAtPointer(e) : null;
    const side = hit === 'left-page' ? -1 : hit === 'right-page' ? 1 : 0;
    const outside = phase === 'reading' && e.button === 0 && hit === null;
    drag = { id: e.pointerId, outside, largePrint, side, x: e.clientX, y: e.clientY, distance: 0 };
    if (document.pointerLockElement !== canvas && canvas.isConnected && e.isTrusted) {
      canvas.setPointerCapture(e.pointerId);
    }
  }
  function move(e: PointerEvent) {
    if (!drag || drag.id !== e.pointerId) return;
    e.stopImmediatePropagation();
    const locked = document.pointerLockElement === canvas;
    const dx = locked ? e.movementX : e.clientX - drag.x;
    const dy = locked ? e.movementY : e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.distance += Math.hypot(dx, dy);
    if (drag.largePrint) return;
    if (drag.outside) lookAround(dx, dy);
    else book.rotate(dx / Math.max(1, canvas.clientWidth), dy / Math.max(1, canvas.clientHeight));
  }
  function clearDrag() {
    if (drag && canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id);
    drag = undefined;
  }
  function cancelPointer(e: PointerEvent) {
    if (drag?.id === e.pointerId) clearDrag();
  }
  function up(e: PointerEvent) {
    if (!drag || drag.id !== e.pointerId) return;
    const { side, largePrint, distance, x, y } = drag;
    clearDrag();
    e.stopImmediatePropagation();
    if (distance + Math.hypot(e.clientX - x, e.clientY - y) > 6) return;
    if (largePrint) {
      if (!article.hidden) togglePrint();
    } else if (side) {
      step(side);
    }
  }
  function context(e: Event) { e.preventDefault(); }
  function blur() {
    clearDrag();
    stopFlipping();
  }
  const events = new AbortController();
  const capture = { capture: true, signal: events.signal };
  canvas.addEventListener('pointerdown', down, capture);
  canvas.addEventListener('contextmenu', context, capture);
  window.addEventListener('pointermove', move, capture);
  window.addEventListener('pointerup', up, capture);
  window.addEventListener('pointercancel', cancelPointer, capture);
  canvas.addEventListener('lostpointercapture', cancelPointer, capture);
  document.addEventListener('pointerlockchange', clearDrag, capture);
  window.addEventListener('blur', blur, capture);
  window.addEventListener('keyup', keyUp, capture);
  window.addEventListener('keydown', key, capture);
  function close() {
    if (events.signal.aborted) return;
    events.abort();
    stopFlipping();
    clearDrag();
    reader.remove();
    if (examineFirst || phase === 'reading') book.close();
    onClose();
  }
  document.body.append(reader);
  if (examineFirst) book.examine();
  else startReading();
  refresh();
  return close;
}
