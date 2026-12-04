import { afterEach, expect, it, vi } from 'vitest';
import type { HeldBookHit, TableBook } from './model';
import { openReader } from './reader';

vi.mock('./pages', () => ({ pages: () => [{ kind: 'title' }, { kind: 'text', lines: ['Hello world'] }] }));
vi.mock('./paper', () => ({ paperBackground: () => '' }));

class FakeElement extends EventTarget {
  tagName: string;
  className = '';
  hidden = false;
  disabled = false;
  textContent = '';
  scrollTop = 0;
  style: Record<string, string> = {};
  isConnected = true;
  clientWidth = 800;
  clientHeight = 600;
  onclick: (() => void) | null = null;
  children: FakeElement[] = [];
  attrs = new Map<string, string>();
  captured = new Set<number>();

  constructor(tag: string) {
    super();
    this.tagName = tag.toUpperCase();
  }

  append(...nodes: Array<FakeElement | string>) {
    for (const node of nodes) {
      if (typeof node === 'string') this.textContent += node;
      else this.children.push(node);
    }
  }

  replaceChildren(...nodes: FakeElement[]) { this.children = [...nodes]; }
  setAttribute(name: string, value: string) { this.attrs.set(name, value); }
  remove() {}
  setPointerCapture(id: number) { this.captured.add(id); }
  hasPointerCapture(id: number) { return this.captured.has(id); }
  releasePointerCapture(id: number) { this.captured.delete(id); }

  querySelector(selector: string): FakeElement | null {
    const tag = selector.toUpperCase();
    for (const child of this.children) {
      if (child.tagName === tag) return child;
      const nested = child.querySelector(selector);
      if (nested) return nested;
    }
    return null;
  }

  findAll(predicate: (el: FakeElement) => boolean): FakeElement[] {
    const out: FakeElement[] = [];
    for (const child of this.children) {
      if (predicate(child)) out.push(child);
      out.push(...child.findAll(predicate));
    }
    return out;
  }
}

afterEach(() => vi.unstubAllGlobals());

it('hides the look-around hint while inspecting and keeps the book open on outside clicks', async () => {
  const win = new EventTarget();
  const body = new FakeElement('body');
  const canvas = new FakeElement('canvas');
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('window', win);
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    pointerLockElement: null,
    createElement: (tag: string) => new FakeElement(tag),
    body,
    exitPointerLock: vi.fn(),
  }));

  let arrive: (() => void) | undefined;
  const book = {
    spread: 1,
    lastSpread: 12,
    canTurn: true,
    examine: vi.fn(),
    open: vi.fn(() => Promise.resolve()),
    close: vi.fn(),
    turn: vi.fn(() => Promise.resolve()),
    rotate: vi.fn(),
    plateImage: vi.fn(),
  };
  const onClose = vi.fn();
  const lookAround = vi.fn();
  let hit: HeldBookHit = null;

  const close = openReader(
    book as unknown as TableBook,
    canvas as unknown as HTMLCanvasElement,
    () => hit,
    onClose,
    fn => { arrive = fn; },
    true,
    lookAround,
  );

  const section = body.children[0];
  const article = section.querySelector('article')!;
  const nav = section.querySelector('nav')!;
  const [lookHint, rotateHint] = nav.children;
  const largePrintBtn = nav.findAll(el => el.textContent.includes('Large print'))[0];

  // Inspection phase: left-drag rotates book, so "Drag outside" look hint must be hidden.
  expect(lookHint.hidden).toBe(true);
  expect(rotateHint.hidden).toBe(false);
  expect(rotateHint.querySelector('kbd')!.textContent).toBe('Drag');

  // Move to reading phase.
  const sitBtn = nav.findAll(el => el.textContent.includes('Sit and read'))[0];
  sitBtn.onclick!();
  expect(lookHint.hidden).toBe(true);
  arrive!();
  await Promise.resolve();
  expect(lookHint.hidden).toBe(false);
  expect(rotateHint.querySelector('kbd')!.textContent).toBe('Drag book');

  const pointer = (target: EventTarget, type: string, x: number, y: number, id = 1) => {
    const ev = Object.assign(new Event(type, { cancelable: true }), {
      pointerId: id, pointerType: 'touch', button: 0, clientX: x, clientY: y,
    });
    Object.defineProperty(ev, 'isTrusted', { value: true });
    target.dispatchEvent(ev);
  };

  // Clicking outside a page while reading does NOT close the book.
  hit = null;
  pointer(canvas, 'pointerdown', 10, 10);
  pointer(win, 'pointerup', 10, 10);
  expect(onClose).not.toHaveBeenCalled();
  expect(book.close).not.toHaveBeenCalled();

  // Dragging outside a page looks around instead of closing.
  pointer(canvas, 'pointerdown', 10, 10);
  pointer(win, 'pointermove', 30, 15);
  pointer(win, 'pointerup', 30, 15);
  expect(lookAround).toHaveBeenCalledWith(20, 5);
  expect(onClose).not.toHaveBeenCalled();

  // A drag starting on the back stays with the book after the finger leaves its outline.
  hit = 'body';
  pointer(canvas, 'pointerdown', 400, 300);
  hit = null;
  pointer(win, 'pointercancel', 100, 100, 2);
  pointer(win, 'pointermove', 480, 300);
  pointer(win, 'pointerup', 480, 300);
  expect(book.rotate).toHaveBeenCalledWith(0.1, 0);
  expect(lookAround).toHaveBeenCalledTimes(1);
  hit = 'body';
  pointer(canvas, 'pointerdown', 400, 300);
  pointer(win, 'pointerup', 400, 300);
  expect(book.turn).not.toHaveBeenCalled();

  // Clicking a page still turns it.
  hit = 'right-page';
  pointer(canvas, 'pointerdown', 400, 300);
  pointer(win, 'pointerup', 400, 300);
  expect(book.turn).toHaveBeenCalledWith(2);

  // Clicking beside Large print exits Large print without closing the book.
  largePrintBtn.onclick!();
  expect(article.hidden).toBe(false);
  expect(lookHint.hidden).toBe(true);
  pointer(canvas, 'pointerdown', 10, 10);
  pointer(win, 'pointerup', 10, 10);
  expect(article.hidden).toBe(true);
  expect(onClose).not.toHaveBeenCalled();
  expect(book.close).not.toHaveBeenCalled();

  close();
  expect(onClose).toHaveBeenCalledOnce();
});
