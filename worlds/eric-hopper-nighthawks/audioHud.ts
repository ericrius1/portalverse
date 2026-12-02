import type { AnthologyPage, HopperStoryState, NoirStoryStep, NoirStoryline } from './storyEngine';
import type { HopperLightPhaseSpec } from './shaders';
import { HOPPER_SECRETS } from './terrain';

export interface HopperAudio {
  ensureStarted: () => void;
  setMuted: (muted: boolean) => void;
  isMuted: () => boolean;
  updateAmbience: (elevationY: number, isNightFactor: number) => void;
  playJazzChime: (kind: 'page' | 'clue' | 'chapter' | 'reverie' | 'secret') => void;
  dispose: () => void;
}

/**
 * Procedural Web Audio soundscape inspired by 1940s Edward Hopper nocturnes:
 * - Soft filtered night-rain / coastal Atlantic wind bed
 * - Distant low-passed El-train & IND subway rhythmic rumble
 * - Warm Rhodes-jazz maj9 / min9 chord chimes on clues, chapters, secrets, Painterly Reveries & book page turns
 */
export function createHopperAudio(): HopperAudio {
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let rainGain: GainNode | null = null;
  let rainFilter: BiquadFilterNode | null = null;
  let rumbleGain: GainNode | null = null;
  let rumbleOsc: OscillatorNode | null = null;
  let noiseSource: AudioBufferSourceNode | null = null;
  let muted = false;
  let disposed = false;

  const ensureStarted = () => {
    if (disposed || typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!ctx) {
      try {
        ctx = new AudioCtx();
        masterGain = ctx.createGain();
        masterGain.gain.value = muted ? 0 : 0.28;
        masterGain.connect(ctx.destination);

        // 1. Pink-ish noise buffer for muted night-rain & coastal surf
        const bufferLen = ctx.sampleRate * 3;
        const noiseBuf = ctx.createBuffer(1, bufferLen, ctx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        let b0 = 0;
        let b1 = 0;
        let b2 = 0;
        for (let i = 0; i < bufferLen; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.997 * b0 + white * 0.029;
          b1 = 0.985 * b1 + white * 0.032;
          b2 = 0.95 * b2 + white * 0.048;
          data[i] = (b0 + b1 + b2 + white * 0.018) * 0.45;
        }
        noiseSource = ctx.createBufferSource();
        noiseSource.buffer = noiseBuf;
        noiseSource.loop = true;

        rainFilter = ctx.createBiquadFilter();
        rainFilter.type = 'bandpass';
        rainFilter.frequency.value = 920;
        rainFilter.Q.value = 0.65;

        rainGain = ctx.createGain();
        rainGain.gain.value = 0.14;

        noiseSource.connect(rainFilter);
        rainFilter.connect(rainGain);
        rainGain.connect(masterGain);
        noiseSource.start();

        // 2. Distant low-passed El-train / subway rhythmic hum
        rumbleOsc = ctx.createOscillator();
        rumbleOsc.type = 'triangle';
        rumbleOsc.frequency.value = 54;
        const rumbleFilter = ctx.createBiquadFilter();
        rumbleFilter.type = 'lowpass';
        rumbleFilter.frequency.value = 115;
        rumbleGain = ctx.createGain();
        rumbleGain.gain.value = 0.045;

        rumbleOsc.connect(rumbleFilter);
        rumbleFilter.connect(rumbleGain);
        rumbleGain.connect(masterGain);
        rumbleOsc.start();
      } catch {
        // Silently ignore browser autoplay restrictions until next gesture
      }
    } else if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  };

  const setMuted = (nextMuted: boolean) => {
    muted = nextMuted;
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : 0.28, ctx.currentTime, 0.08);
    }
  };

  const updateAmbience = (elevationY: number, isNightFactor: number) => {
    if (!ctx || !rainGain || !rainFilter || !rumbleGain || muted) return;
    const now = ctx.currentTime;
    // Shift rain filter gently into airy Atlantic breeze at Rooms by the Sea (58m+) & Lighthouse (165m)!
    const coastalMix = Math.max(0, Math.min(1, (elevationY - 40) / 30));
    const targetFreq = 860 - coastalMix * 320 + isNightFactor * 180;
    rainFilter.frequency.setTargetAtTime(targetFreq, now, 0.35);
    rainGain.gain.setTargetAtTime(0.09 + isNightFactor * 0.07 + coastalMix * 0.05, now, 0.35);

    // Stronger gentle rumble near IND Subway (-4.2m) & Elevated El-Train (16m)
    const nearTransit =
      elevationY < -1.0 || (elevationY > 11 && elevationY < 22) ? 0.085 : 0.032;
    rumbleGain.gain.setTargetAtTime(nearTransit, now, 0.3);
  };

  const playJazzChime = (kind: 'page' | 'clue' | 'chapter' | 'reverie' | 'secret') => {
    if (muted || disposed) return;
    ensureStarted();
    if (!ctx || !masterGain || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    // Warm 1940s Rhodes-jazz voicings (Hz):
    const chordMap: Record<typeof kind, number[]> = {
      page: [261.63, 329.63, 392.0],                     // Soft C maj triad leaf-turn
      clue: [220.0, 261.63, 329.63, 392.0, 493.88],      // A min9 noir clue
      secret: [293.66, 369.99, 440.0, 554.37, 659.25],   // D maj9 golden secret
      reverie: [196.0, 246.94, 293.66, 369.99, 440.0],   // G maj9 painterly reverie
      chapter: [261.63, 329.63, 392.0, 493.88, 587.33],  // C maj9 chapter resolution
    };
    const notes = chordMap[kind];
    const spread = kind === 'page' ? 0.045 : 0.075;
    const sustain = kind === 'page' ? 0.75 : 1.75;

    notes.forEach((freq, idx) => {
      if (!ctx || !masterGain) return;
      const osc = ctx.createOscillator();
      const bell = ctx.createOscillator();
      const env = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.value = freq;
      bell.type = 'triangle';
      bell.frequency.value = freq * 2;

      const bellGain = ctx.createGain();
      bellGain.gain.value = 0.14;

      const t0 = now + idx * spread;
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(kind === 'page' ? 0.08 : 0.13, t0 + 0.025);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + sustain);

      osc.connect(env);
      bell.connect(bellGain);
      bellGain.connect(env);
      env.connect(masterGain);

      osc.start(t0);
      bell.start(t0);
      osc.stop(t0 + sustain + 0.05);
      bell.stop(t0 + sustain + 0.05);
    });
  };

  const dispose = () => {
    disposed = true;
    try {
      noiseSource?.stop();
      rumbleOsc?.stop();
      noiseSource?.disconnect();
      rumbleOsc?.disconnect();
      masterGain?.disconnect();
      if (ctx && ctx.state !== 'closed') {
        void ctx.close().catch(() => {});
      }
    } catch {
      // ignore cleanup errors
    }
    ctx = null;
    masterGain = null;
    rainGain = null;
    rainFilter = null;
    rumbleGain = null;
    rumbleOsc = null;
    noiseSource = null;
  };

  return {
    ensureStarted,
    setMuted,
    isMuted: () => muted,
    updateAmbience,
    playJazzChime,
    dispose,
  };
}

export interface HopperHudCallbacks {
  onToggleBookWander: () => void;
  onSwitchStoryline: () => void;
  onCycleLight: () => void;
  onToggleMute: () => void;
}

export interface HopperHudUpdate {
  district: string;
  elevationM: number;
  lightPhase: HopperLightPhaseSpec;
  storyline: NoirStoryline;
  activeStep: NoirStoryStep | null;
  stepDistanceM: number | null;
  storyState: HopperStoryState;
  bookWanderActive: boolean;
  activeBookPage: AnthologyPage | null;
  muted: boolean;
}

export interface HopperHud {
  update: (data: HopperHudUpdate) => void;
  toggleCollapsed: () => void;
  dispose: () => void;
}

/**
 * Editorial 1940s Edward Hopper Museum Placard & Open Literary Book-Wander Overlay.
 * Created strictly during `ctx.onActivate` and completely removed on deactivation/dispose.
 */
export function createHopperHud(callbacks: HopperHudCallbacks): HopperHud {
  if (typeof document === 'undefined') {
    return {
      update: () => {},
      toggleCollapsed: () => {},
      dispose: () => {},
    };
  }

  let collapsed = false;

  const container = document.createElement('div');
  container.dataset.portalverseHud = 'eric-hopper-nighthawks';
  container.style.cssText = [
    'position:fixed',
    'inset:0',
    'pointer-events:none',
    'z-index:20',
    'font-family:Georgia,"Times New Roman",serif',
    'color:#f3ebd9',
  ].join(';');

  // Top-left compact Museum Gallery Placard
  const placard = document.createElement('div');
  placard.style.cssText = [
    'position:absolute',
    'top:14px',
    'left:14px',
    'width:min(340px, calc(100vw - 28px))',
    'background:linear-gradient(155deg, rgba(12,26,28,0.88), rgba(16,20,27,0.86))',
    'border:1px solid rgba(214,173,92,0.52)',
    'border-radius:6px',
    'padding:11px 13px',
    'box-shadow:0 10px 28px rgba(0,0,0,0.45)',
    'backdrop-filter:blur(8px)',
    'pointer-events:auto',
    'font-size:12px',
    'line-height:1.42',
  ].join(';');

  const headerRow = document.createElement('div');
  headerRow.style.cssText = 'display:flex;justify-content:space-between;align-items:baseline;gap:8px;border-bottom:1px solid rgba(214,173,92,0.28);padding-bottom:6px;margin-bottom:7px;';

  const titleEl = document.createElement('div');
  titleEl.style.cssText = 'font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#f4cd78;font-size:11.5px;';
  titleEl.textContent = 'NIGHTHAWKS · 1942';

  const metaEl = document.createElement('div');
  metaEl.style.cssText = 'font-size:11px;color:#9edbc4;white-space:nowrap;';

  headerRow.append(titleEl, metaEl);

  const bodyEl = document.createElement('div');
  const districtEl = document.createElement('div');
  districtEl.style.cssText = 'font-size:13px;font-weight:600;color:#fbf5e6;margin-bottom:2px;';

  const lightEl = document.createElement('div');
  lightEl.style.cssText = 'font-size:11px;color:#d6c6a5;margin-bottom:7px;font-style:italic;';

  const caseBox = document.createElement('div');
  caseBox.style.cssText = 'background:rgba(8,16,18,0.55);border-left:2px solid #d4a64a;padding:6px 8px;margin-bottom:7px;border-radius:0 4px 4px 0;';
  const caseTitleEl = document.createElement('div');
  caseTitleEl.style.cssText = 'font-weight:700;color:#f2c970;font-size:11.5px;';
  const caseStepEl = document.createElement('div');
  caseStepEl.style.cssText = 'color:#e6decb;font-size:11.5px;margin-top:2px;';
  caseBox.append(caseTitleEl, caseStepEl);

  const chronicleEl = document.createElement('div');
  chronicleEl.style.cssText = 'font-size:11px;color:#b8d7ca;margin-bottom:8px;';

  const btnBar = document.createElement('div');
  btnBar.style.cssText = 'display:flex;flex-wrap:wrap;gap:5px;';

  const makeBtn = (label: string, onClick: () => void) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.style.cssText = [
      'background:rgba(214,173,92,0.14)',
      'color:#f4d793',
      'border:1px solid rgba(214,173,92,0.42)',
      'border-radius:4px',
      'padding:3px 7px',
      'font-size:10.5px',
      'font-family:inherit',
      'cursor:pointer',
    ].join(';');
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    return btn;
  };

  const btnBook = makeBtn('[B] Book-Wander', callbacks.onToggleBookWander);
  const btnStory = makeBtn('[M] Case', callbacks.onSwitchStoryline);
  const btnLight = makeBtn('[L] Light', callbacks.onCycleLight);
  const btnMute = makeBtn('[N] Sound', callbacks.onToggleMute);
  btnBar.append(btnBook, btnStory, btnLight, btnMute);

  bodyEl.append(districtEl, lightEl, caseBox, chronicleEl, btnBar);
  placard.append(headerRow, bodyEl);
  container.appendChild(placard);

  // Bottom-center Literary Book-Wander Page Card (visible when Book-Wander is active!)
  const bookCard = document.createElement('div');
  bookCard.style.cssText = [
    'position:absolute',
    'left:50%',
    'bottom:22px',
    'transform:translateX(-50%)',
    'width:min(560px, calc(100vw - 32px))',
    'background:linear-gradient(180deg, rgba(25,22,19,0.92), rgba(16,18,22,0.94))',
    'border:1px solid rgba(224,187,108,0.58)',
    'border-radius:8px',
    'padding:14px 18px',
    'box-shadow:0 16px 40px rgba(0,0,0,0.58)',
    'backdrop-filter:blur(10px)',
    'display:none',
    'pointer-events:auto',
  ].join(';');

  const bookTop = document.createElement('div');
  bookTop.style.cssText = 'display:flex;justify-content:space-between;align-items:baseline;color:#e5bd67;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;margin-bottom:5px;';
  const bookPageNumEl = document.createElement('span');
  const bookSubtitleEl = document.createElement('span');
  bookTop.append(bookPageNumEl, bookSubtitleEl);

  const bookHeadingEl = document.createElement('div');
  bookHeadingEl.style.cssText = 'font-size:16px;font-weight:700;color:#fbf4e2;margin-bottom:6px;';

  const bookProseEl = document.createElement('div');
  bookProseEl.style.cssText = 'font-size:13px;line-height:1.55;color:#e5dcc6;margin-bottom:8px;';

  const bookFootEl = document.createElement('div');
  bookFootEl.style.cssText = 'font-size:11px;color:#9cd4be;border-top:1px solid rgba(224,187,108,0.25);padding-top:6px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;';
  const bookChronicleFoot = document.createElement('span');
  const bookHintFoot = document.createElement('span');
  bookHintFoot.style.color = '#d1b98a';
  bookHintFoot.textContent = 'Move or press [B] / Esc to walk';
  bookFootEl.append(bookChronicleFoot, bookHintFoot);

  bookCard.append(bookTop, bookHeadingEl, bookProseEl, bookFootEl);
  container.appendChild(bookCard);

  document.body.appendChild(container);

  const toggleCollapsed = () => {
    collapsed = !collapsed;
    bodyEl.style.display = collapsed ? 'none' : 'block';
  };

  const update = (data: HopperHudUpdate) => {
    metaEl.textContent = `${data.elevationM.toFixed(1)} m · Secrets ${data.storyState.foundSecretIds.length}/${HOPPER_SECRETS.length}`;
    districtEl.textContent = data.district;
    lightEl.textContent = `${data.lightPhase.label} — ${data.lightPhase.subtitle}`;

    const stepNum = data.storyState.storyStepIndex[data.storyline.id] ?? 0;
    const totalSteps = data.storyline.steps.length;
    caseTitleEl.textContent = `${data.storyline.title} (${Math.min(stepNum, totalSteps)}/${totalSteps})`;
    if (data.activeStep) {
      const distStr = data.stepDistanceM !== null ? ` · ${Math.round(data.stepDistanceM)} m` : '';
      caseStepEl.textContent = `${data.activeStep.title}${distStr} — ${data.activeStep.clueText}`;
    } else {
      caseStepEl.textContent = `Solved · ${data.storyline.epilogue}`;
    }

    const artCount = data.storyState.artifacts.length;
    const latestArt = artCount > 0 ? ` · Oil Studies Forged: ${artCount}` : '';
    chronicleEl.textContent = `${data.storyState.latestHeadline}${latestArt}`;

    btnBook.textContent = data.bookWanderActive ? '[B] Stop Book' : '[B] Book-Wander';
    btnMute.textContent = data.muted ? '[N] Unmute' : '[N] Sound';

    if (data.bookWanderActive && data.activeBookPage) {
      bookCard.style.display = 'block';
      bookPageNumEl.textContent = `Anthology Page ${data.activeBookPage.pageNumber}`;
      bookSubtitleEl.textContent = data.activeBookPage.subtitle;
      bookHeadingEl.textContent = data.activeBookPage.title;
      bookProseEl.textContent = data.activeBookPage.body;
      const latestPage = data.storyState.chroniclePages[data.storyState.chroniclePages.length - 1];
      bookChronicleFoot.textContent =
        latestPage && latestPage.kind !== 'chapter'
          ? `Live Chronicle (p. ${latestPage.pageNumber}): ${latestPage.title}`
          : 'Book-Wander · Gliding along the Brass Woven Thread';
    } else {
      bookCard.style.display = 'none';
    }
  };

  const dispose = () => {
    container.remove();
  };

  return {
    update,
    toggleCollapsed,
    dispose,
  };
}
