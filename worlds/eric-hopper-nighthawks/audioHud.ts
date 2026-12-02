import type {
  AnthologyPage,
  DialogueAction,
  HopperResident,
  HopperStoryState,
  NoirStoryStep,
  NoirStoryline,
} from './storyEngine';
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
  onTalkNearest?: () => void;
  onDialogueAction?: (action: DialogueAction) => void;
  onCloseDialogue?: () => void;
  onToggleChronicle?: () => void;
}

export interface HopperHudDialogueState {
  resident: HopperResident;
  reply: string;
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
  nearbyResident?: { resident: HopperResident; distanceM: number } | null;
  activeDialogue?: HopperHudDialogueState | null;
  chronicleOpen?: boolean;
}

export interface HopperHud {
  update: (data: HopperHudUpdate) => void;
  toggleCollapsed: () => void;
  dispose: () => void;
}

function moodBadgeText(r: HopperResident): string {
  if (r.mood === 'painterly-reverie') return '⚡ FEY MOOD';
  if (r.grudgeAgainst) return `💢 GRUDGE (${r.grudgeAgainst})`;
  if (r.mood === 'inspired') return '✨ INSPIRED';
  if (r.mood === 'brooding') return '🥃 BROODING';
  if (r.mood === 'restless') return '⏱ RESTLESS';
  return '☕ CONTEMPLATIVE';
}

/**
 * 1980s Hong Kong × Edward Hopper Neon Placard, Interactive Dwarf Fortress NPC Dialogue Card,
 * Live Chronicle Roster Drawer, and Literary Book-Wander Overlay.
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
    'color:#f6efe0',
  ].join(';');

  // Top-left 80s Hong Kong Neon × Hopper Museum Placard
  const placard = document.createElement('div');
  placard.style.cssText = [
    'position:absolute',
    'top:14px',
    'left:14px',
    'width:min(365px, calc(100vw - 28px))',
    'background:linear-gradient(155deg, rgba(14,24,38,0.90), rgba(22,14,28,0.88))',
    'border:1px solid rgba(94,255,204,0.52)',
    'border-radius:8px',
    'padding:11px 13px',
    'box-shadow:0 12px 32px rgba(0,0,0,0.52), 0 0 18px rgba(255,82,152,0.16)',
    'backdrop-filter:blur(9px)',
    'pointer-events:auto',
    'font-size:12px',
    'line-height:1.42',
  ].join(';');

  const headerRow = document.createElement('div');
  headerRow.style.cssText =
    'display:flex;justify-content:space-between;align-items:baseline;gap:8px;border-bottom:1px solid rgba(94,255,204,0.28);padding-bottom:6px;margin-bottom:7px;';

  const titleEl = document.createElement('div');
  titleEl.style.cssText =
    'font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#66ffd0;font-size:11.5px;text-shadow:0 0 10px rgba(94,255,204,0.45);';
  titleEl.textContent = 'NIGHTHAWKS · 1980s HK NEON';

  const metaEl = document.createElement('div');
  metaEl.style.cssText = 'font-size:11px;color:#ffd97d;white-space:nowrap;';

  headerRow.append(titleEl, metaEl);

  const bodyEl = document.createElement('div');
  const districtEl = document.createElement('div');
  districtEl.style.cssText = 'font-size:13px;font-weight:600;color:#fff8ea;margin-bottom:2px;';

  const lightEl = document.createElement('div');
  lightEl.style.cssText = 'font-size:11px;color:#ffb4c8;margin-bottom:7px;font-style:italic;';

  const caseBox = document.createElement('div');
  caseBox.style.cssText =
    'background:rgba(10,16,28,0.62);border-left:2px solid #ff6896;padding:6px 8px;margin-bottom:7px;border-radius:0 4px 4px 0;';
  const caseTitleEl = document.createElement('div');
  caseTitleEl.style.cssText = 'font-weight:700;color:#ffd470;font-size:11.5px;';
  const caseStepEl = document.createElement('div');
  caseStepEl.style.cssText = 'color:#eae2d0;font-size:11.5px;margin-top:2px;';
  caseBox.append(caseTitleEl, caseStepEl);

  const chronicleEl = document.createElement('div');
  chronicleEl.style.cssText =
    'font-size:11px;color:#a8f0da;background:rgba(8,24,26,0.55);border-left:2px solid #4effc6;padding:5px 8px;border-radius:0 4px 4px 0;margin-bottom:8px;';

  const btnBar = document.createElement('div');
  btnBar.style.cssText = 'display:flex;flex-wrap:wrap;gap:5px;';

  const makeBtn = (label: string, onClick: () => void, accent = false) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.style.cssText = [
      accent ? 'background:rgba(94,255,204,0.18)' : 'background:rgba(255,190,100,0.14)',
      accent ? 'color:#8cffdc' : 'color:#ffe09c',
      accent ? 'border:1px solid rgba(94,255,204,0.58)' : 'border:1px solid rgba(255,190,100,0.42)',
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

  const btnChronicle = makeBtn('[C] Chronicle', () => callbacks.onToggleChronicle?.(), true);
  const btnBook = makeBtn('[B] Book-Wander', callbacks.onToggleBookWander);
  const btnStory = makeBtn('[M] Case', callbacks.onSwitchStoryline);
  const btnLight = makeBtn('[L] Light', callbacks.onCycleLight);
  const btnMute = makeBtn('[N] Sound', callbacks.onToggleMute);
  btnBar.append(btnChronicle, btnBook, btnStory, btnLight, btnMute);

  bodyEl.append(districtEl, lightEl, caseBox, chronicleEl, btnBar);
  placard.append(headerRow, bodyEl);
  container.appendChild(placard);

  // Top-right Live Dwarf Fortress Chronicle & Resident Roster Drawer ([C])
  const chronicleDrawer = document.createElement('div');
  chronicleDrawer.style.cssText = [
    'position:absolute',
    'top:14px',
    'right:14px',
    'width:min(380px, calc(100vw - 28px))',
    'max-height:calc(100vh - 96px)',
    'overflow-y:auto',
    'background:linear-gradient(160deg, rgba(12,20,34,0.93), rgba(24,12,28,0.92))',
    'border:1px solid rgba(255,104,150,0.58)',
    'border-radius:8px',
    'padding:12px 14px',
    'box-shadow:0 16px 38px rgba(0,0,0,0.58)',
    'backdrop-filter:blur(10px)',
    'display:none',
    'pointer-events:auto',
    'font-size:11.5px',
    'line-height:1.45',
  ].join(';');

  const drawerHead = document.createElement('div');
  drawerHead.style.cssText =
    'display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(255,104,150,0.35);padding-bottom:6px;margin-bottom:8px;';
  const drawerTitle = document.createElement('div');
  drawerTitle.style.cssText = 'font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#ff8cb4;';
  drawerTitle.textContent = 'DWARF FORTRESS QUARTER CHRONICLE';
  const drawerCloseBtn = makeBtn('✕ [C]', () => callbacks.onToggleChronicle?.());
  drawerHead.append(drawerTitle, drawerCloseBtn);
  const drawerBody = document.createElement('div');
  chronicleDrawer.append(drawerHead, drawerBody);
  container.appendChild(chronicleDrawer);

  // Bottom-center Proximity Talk Pill ("[E] Talk to Nora Gallagher...")
  const talkPrompt = document.createElement('button');
  talkPrompt.type = 'button';
  talkPrompt.style.cssText = [
    'position:absolute',
    'left:50%',
    'bottom:24px',
    'transform:translateX(-50%)',
    'background:linear-gradient(135deg, rgba(10,32,34,0.92), rgba(32,12,28,0.92))',
    'border:1.5px solid #5effd0',
    'border-radius:999px',
    'padding:9px 18px',
    'color:#fff7e4',
    'font-family:inherit',
    'font-size:13px',
    'font-weight:600',
    'box-shadow:0 8px 26px rgba(0,0,0,0.55), 0 0 18px rgba(94,255,208,0.32)',
    'cursor:pointer',
    'display:none',
    'pointer-events:auto',
    'white-space:nowrap',
  ].join(';');
  talkPrompt.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onTalkNearest?.();
  });
  container.appendChild(talkPrompt);

  // Bottom-center Interactive Dwarf Fortress NPC Dialogue & Mind-Inspect Card
  const dialogueCard = document.createElement('div');
  dialogueCard.style.cssText = [
    'position:absolute',
    'left:50%',
    'bottom:20px',
    'transform:translateX(-50%)',
    'width:min(620px, calc(100vw - 28px))',
    'background:linear-gradient(165deg, rgba(12,22,34,0.95), rgba(26,14,28,0.95))',
    'border:1.5px solid rgba(94,255,208,0.72)',
    'border-radius:10px',
    'padding:14px 18px',
    'box-shadow:0 18px 46px rgba(0,0,0,0.65), 0 0 26px rgba(94,255,208,0.2)',
    'backdrop-filter:blur(12px)',
    'display:none',
    'pointer-events:auto',
  ].join(';');

  const dlgTop = document.createElement('div');
  dlgTop.style.cssText = 'display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:6px;';
  const dlgIdentity = document.createElement('div');
  const dlgNameEl = document.createElement('div');
  dlgNameEl.style.cssText = 'font-size:16px;font-weight:700;color:#fff6e0;';
  const dlgRoleEl = document.createElement('div');
  dlgRoleEl.style.cssText = 'font-size:11.5px;color:#8ae8d0;';
  dlgIdentity.append(dlgNameEl, dlgRoleEl);

  const dlgRight = document.createElement('div');
  dlgRight.style.cssText = 'display:flex;align-items:center;gap:8px;';
  const dlgMoodEl = document.createElement('span');
  dlgMoodEl.style.cssText =
    'font-size:11px;font-weight:700;padding:3px 8px;border-radius:999px;background:rgba(255,220,110,0.16);border:1px solid rgba(255,220,110,0.5);color:#ffe27a;';
  const dlgCloseBtn = makeBtn('Esc', () => callbacks.onCloseDialogue?.());
  dlgRight.append(dlgMoodEl, dlgCloseBtn);
  dlgTop.append(dlgIdentity, dlgRight);

  // Reverie / Fey Mood Charge progress bar
  const revRow = document.createElement('div');
  revRow.style.cssText = 'display:flex;align-items:center;gap:8px;margin-bottom:8px;font-size:11px;color:#ffd98a;';
  const revLabel = document.createElement('span');
  const revTrack = document.createElement('div');
  revTrack.style.cssText =
    'flex:1;height:7px;background:rgba(255,255,255,0.12);border-radius:999px;overflow:hidden;';
  const revFill = document.createElement('div');
  revFill.style.cssText =
    'height:100%;width:0%;background:linear-gradient(90deg, #4effc6, #ffe169, #ff5e9c);transition:width 0.25s ease;';
  revTrack.appendChild(revFill);
  revRow.append(revLabel, revTrack);

  // Live Dwarf Fortress Mind & Preferences box
  const mindBox = document.createElement('div');
  mindBox.style.cssText =
    'font-size:11px;color:#cfdbe6;background:rgba(8,14,22,0.58);border:1px solid rgba(255,255,255,0.12);border-radius:6px;padding:7px 9px;margin-bottom:9px;display:grid;gap:3px;';
  const mindTraitsEl = document.createElement('div');
  const mindPrefsEl = document.createElement('div');
  const mindRelEl = document.createElement('div');
  const mindMemEl = document.createElement('div');
  mindMemEl.style.color = '#b6e6d4';
  mindBox.append(mindTraitsEl, mindPrefsEl, mindRelEl, mindMemEl);

  // Speech bubble reply
  const dlgReplyEl = document.createElement('div');
  dlgReplyEl.style.cssText =
    'font-size:13.5px;line-height:1.5;color:#fff5dc;background:rgba(255,224,140,0.08);border-left:3px solid #ffe169;padding:8px 11px;border-radius:0 6px 6px 0;margin-bottom:10px;';

  // 4 Interactive Dialogue Buttons
  const dlgBtnBar = document.createElement('div');
  dlgBtnBar.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;';
  const btnGossip = makeBtn('[1] Quarter News', () => callbacks.onDialogueAction?.('gossip'));
  const btnInspire = makeBtn('[2] Spark Inspiration (+Fey Mood)', () => callbacks.onDialogueAction?.('inspire'), true);
  const btnMediate = makeBtn('[3] Mediate / Rumor', () => callbacks.onDialogueAction?.('mediate'));
  const btnCase = makeBtn('[4] Ask About Case', () => callbacks.onDialogueAction?.('case'));
  dlgBtnBar.append(btnGossip, btnInspire, btnMediate, btnCase);

  dialogueCard.append(dlgTop, revRow, mindBox, dlgReplyEl, dlgBtnBar);
  container.appendChild(dialogueCard);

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
  bookTop.style.cssText =
    'display:flex;justify-content:space-between;align-items:baseline;color:#e5bd67;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;margin-bottom:5px;';
  const bookPageNumEl = document.createElement('span');
  const bookSubtitleEl = document.createElement('span');
  bookTop.append(bookPageNumEl, bookSubtitleEl);

  const bookHeadingEl = document.createElement('div');
  bookHeadingEl.style.cssText = 'font-size:16px;font-weight:700;color:#fbf4e2;margin-bottom:6px;';

  const bookProseEl = document.createElement('div');
  bookProseEl.style.cssText = 'font-size:13px;line-height:1.55;color:#e5dcc6;margin-bottom:8px;';

  const bookFootEl = document.createElement('div');
  bookFootEl.style.cssText =
    'font-size:11px;color:#9cd4be;border-top:1px solid rgba(224,187,108,0.25);padding-top:6px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;';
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

  let lastDrawerSignature = '';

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
    const grudgeCount = data.storyState.residents.filter((r) => r.grudgeAgainst).length;
    chronicleEl.textContent = `${data.storyState.latestHeadline} · Masterworks: ${artCount} · Grudges: ${grudgeCount}`;

    btnBook.textContent = data.bookWanderActive ? '[B] Stop Book' : '[B] Book-Wander';
    btnMute.textContent = data.muted ? '[N] Unmute' : '[N] Sound';
    btnChronicle.textContent = data.chronicleOpen ? '[C] Hide Sim' : '[C] Chronicle';

    // Interactive Dwarf Fortress Dialogue Card (takes priority over prompt & book card)
    if (data.activeDialogue && !data.bookWanderActive) {
      const { resident, reply } = data.activeDialogue;
      const faction = data.storyState.factions.find((f) => f.id === resident.faction);
      dialogueCard.style.display = 'block';
      talkPrompt.style.display = 'none';
      bookCard.style.display = 'none';

      dlgNameEl.textContent = resident.name;
      dlgRoleEl.textContent = `${resident.role} · ${faction?.name ?? resident.faction} (Standing ${faction && faction.standing >= 0 ? '+' : ''}${faction?.standing ?? 0})`;
      dlgMoodEl.textContent = moodBadgeText(resident);

      const revPct = Math.round(resident.reverieCharge);
      revLabel.textContent = `Fey Mood / Reverie: ${revPct}%`;
      revFill.style.width = `${Math.max(4, Math.min(100, revPct))}%`;

      mindTraitsEl.textContent = `Traits: ${resident.traits.join(' · ')} | Activity: ${resident.currentActivity}`;
      mindPrefsEl.textContent = `Likes: ${resident.likes} · Dislikes: ${resident.dislikes}`;
      mindRelEl.textContent = `Ally: ${resident.allyName ?? 'None'} · Rival/Grudge: ${resident.grudgeAgainst ?? 'None'} · Masterworks Forged: ${resident.artifactsForged}`;
      mindMemEl.textContent =
        resident.memories.length > 0 ? `Memory: ${resident.memories[0]}` : 'Memory: Watching the neon rain fall.';

      dlgReplyEl.textContent = `"${reply}"`;
      btnMediate.textContent = resident.grudgeAgainst
        ? `[3] Mediate Grudge (${resident.grudgeAgainst.split(' ')[0]})`
        : '[3] Share Street Rumor';
    } else if (data.bookWanderActive && data.activeBookPage) {
      dialogueCard.style.display = 'none';
      talkPrompt.style.display = 'none';
      bookCard.style.display = 'block';
      bookPageNumEl.textContent = `Page ${data.activeBookPage.pageNumber}`;
      bookSubtitleEl.textContent = data.activeBookPage.subtitle;
      bookHeadingEl.textContent = data.activeBookPage.title;
      bookProseEl.textContent = data.activeBookPage.body;
      bookChronicleFoot.textContent = 'A Day in the Life · move or press [B] to walk on your own';
    } else {
      dialogueCard.style.display = 'none';
      bookCard.style.display = 'none';
      if (data.nearbyResident) {
        const { resident, distanceM } = data.nearbyResident;
        talkPrompt.style.display = 'block';
        talkPrompt.textContent = `💬 [E] Talk to ${resident.name} (${resident.role}) · ${moodBadgeText(resident)} · ${Math.round(resident.reverieCharge)}% Reverie · ${distanceM.toFixed(1)}m`;
      } else {
        talkPrompt.style.display = 'none';
      }
    }

    // Live Dwarf Fortress Chronicle & Resident Roster Drawer ([C])
    if (data.chronicleOpen) {
      chronicleDrawer.style.display = 'block';
      const sig = `${data.storyState.nextPageNumber}|${data.storyState.artifacts.length}|${data.storyState.residents
        .map((r) => `${r.mood}:${Math.round(r.reverieCharge)}:${r.grudgeAgainst ?? ''}`)
        .join(',')}`;
      if (sig !== lastDrawerSignature) {
        lastDrawerSignature = sig;
        drawerBody.replaceChildren();

        // Factions summary
        const facTitle = document.createElement('div');
        facTitle.style.cssText = 'font-weight:700;color:#66ffd0;margin-bottom:4px;font-size:11px;text-transform:uppercase;';
        facTitle.textContent = 'Factions';
        drawerBody.appendChild(facTitle);

        const facGrid = document.createElement('div');
        facGrid.style.cssText = 'display:flex;flex-wrap:wrap;gap:5px;margin-bottom:9px;';
        for (const f of data.storyState.factions) {
          const pill = document.createElement('span');
          pill.style.cssText =
            'background:rgba(94,255,204,0.10);border:1px solid rgba(94,255,204,0.32);border-radius:4px;padding:2px 6px;font-size:10.5px;color:#dffaf0;';
          pill.textContent = `${f.name} (${f.standing >= 0 ? '+' : ''}${f.standing})`;
          facGrid.appendChild(pill);
        }
        drawerBody.appendChild(facGrid);

        // Residents Roster
        const resTitle = document.createElement('div');
        resTitle.style.cssText = 'font-weight:700;color:#ffd97d;margin-bottom:4px;font-size:11px;text-transform:uppercase;';
        resTitle.textContent = `Living Residents (${data.storyState.residents.length}) — Walk up & press [E] to talk`;
        drawerBody.appendChild(resTitle);

        for (const r of data.storyState.residents) {
          const row = document.createElement('div');
          row.style.cssText =
            'padding:5px 7px;margin-bottom:4px;background:rgba(8,14,24,0.62);border-left:2px solid ' +
            (r.mood === 'painterly-reverie' ? '#ffe169' : r.grudgeAgainst ? '#ff6680' : '#4effc6') +
            ';border-radius:0 4px 4px 0;';
          const top = document.createElement('div');
          top.style.cssText = 'display:flex;justify-content:space-between;gap:6px;font-weight:600;color:#fff6e2;';
          const nm = document.createElement('span');
          nm.textContent = r.name;
          const md = document.createElement('span');
          md.style.cssText = 'font-size:10.5px;color:#9ef2d8;';
          md.textContent = `${moodBadgeText(r)} · ${Math.round(r.reverieCharge)}%`;
          top.append(nm, md);
          const sub = document.createElement('div');
          sub.style.cssText = 'font-size:10.5px;color:#cbd5e1;';
          sub.textContent = `${r.currentActivity}${r.artifactsForged > 0 ? ` · 🏆 ${r.artifactsForged} Masterwork` : ''}`;
          row.append(top, sub);
          drawerBody.appendChild(row);
        }

        // Forged Masterwork Artifacts
        if (data.storyState.artifacts.length > 0) {
          const artTitle = document.createElement('div');
          artTitle.style.cssText = 'font-weight:700;color:#ffe169;margin:8px 0 4px;font-size:11px;text-transform:uppercase;';
          artTitle.textContent = `Forged Masterwork Artifacts (${data.storyState.artifacts.length})`;
          drawerBody.appendChild(artTitle);
          for (const a of data.storyState.artifacts.slice(-4).reverse()) {
            const ar = document.createElement('div');
            ar.style.cssText = 'font-size:10.5px;color:#ffefc2;margin-bottom:3px;';
            ar.textContent = `⚡ "${a.title}" by ${a.artistName} (${a.pigments})`;
            drawerBody.appendChild(ar);
          }
        }

        // Recent Chronicle Beats
        const logTitle = document.createElement('div');
        logTitle.style.cssText = 'font-weight:700;color:#ff94ba;margin:8px 0 4px;font-size:11px;text-transform:uppercase;';
        logTitle.textContent = 'Live Chronicle Events';
        drawerBody.appendChild(logTitle);
        const recentEvents = data.storyState.chroniclePages.filter((p) => p.kind !== 'chapter').slice(-5).reverse();
        if (recentEvents.length === 0) {
          const empty = document.createElement('div');
          empty.style.cssText = 'font-size:10.5px;color:#a8b8c8;font-style:italic;';
          empty.textContent = 'Simulation warming up — talk to Nora Gallagher right ahead to spark a Fey Mood!';
          drawerBody.appendChild(empty);
        } else {
          for (const p of recentEvents) {
            const ev = document.createElement('div');
            ev.style.cssText = 'font-size:10.5px;color:#e6decb;margin-bottom:4px;padding-bottom:4px;border-bottom:1px solid rgba(255,255,255,0.08);';
            ev.textContent = `[p.${p.pageNumber}] ${p.title}: ${p.body}`;
            drawerBody.appendChild(ev);
          }
        }
      }
    } else {
      chronicleDrawer.style.display = 'none';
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
