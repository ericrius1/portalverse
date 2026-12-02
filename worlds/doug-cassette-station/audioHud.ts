import type { CycleSnapshot, TrolleyState } from './worldState';
import { trolleyStatusLabel } from './worldState';
import type { TalkableNpc } from './characters';
import type { ActiveObjectiveSnapshot, MissionBannerEvent } from './storyEngine';

/**
 * Active-only procedural Cyberpunk Rain & Neo-Tokyo Soundscape:
 * - Dynamic pink-filtered rain ambience whose volume swells/fades smoothly with live `rainIntensity`
 * - Distant electric trolley ding & rail chime when arriving/boarding
 * - Noodle sizzle, CRT static click, vending jingle, dialogue synth blip, and Easter egg chime
 * All tuned to Portalverse's shared B major / G# minor key.
 */
export interface NeoTokyoAudio {
  unlock: () => void;
  setRainLevel: (rain01: number) => void;
  playTrolleyBell: () => void;
  playNoodleOrder: () => void;
  playVendingJingle: () => void;
  playCrtClick: () => void;
  playDialogueBlip: () => void;
  playEasterEggChime: () => void;
  playPuddleStep: () => void;
  playDematerializeWarp: () => void;
  playSignalPulse: () => void;
  playStarBells: () => void;
  playFoxChime: () => void;
  playMissionPassed: () => void;
  playSubwayRumble: () => void;
  playWantedAlert: () => void;
  playPageTurn: () => void;
  dispose: () => void;
}

export function createNeoTokyoAudio(): NeoTokyoAudio {
  let ctx: AudioContext | null = null;
  let rainSource: AudioBufferSourceNode | null = null;
  let rainGain: GainNode | null = null;
  let desiredRain = 0.8;
  let disposed = false;

  const ensureContext = (): AudioContext | null => {
    if (disposed || typeof window === 'undefined') return null;
    if (!ctx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      try {
        ctx = new Ctor();
      } catch {
        return null;
      }
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (ctx.state === 'running' && !rainSource) {
      try {
        const len = ctx.sampleRate * 3;
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buf.getChannelData(0);
        let b0 = 0, b1 = 0, b2 = 0;
        for (let i = 0; i < len; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.996 * b0 + white * 0.03;
          b1 = 0.984 * b1 + white * 0.033;
          b2 = 0.945 * b2 + white * 0.05;
          data[i] = (b0 + b1 + b2 + white * 0.015) * 0.42;
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 1050;
        filter.Q.value = 0.5;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, ctx.currentTime);
        gain.gain.linearRampToValueAtTime(Math.max(0.002, desiredRain * 0.03), ctx.currentTime + 1.0);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        src.start();
        rainSource = src;
        rainGain = gain;
      } catch {
        // Ignore constrained Web Audio environments
      }
    }
    return ctx.state === 'running' ? ctx : null;
  };

  const unlock = () => {
    ensureContext();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('touchend', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  const playTone = (freq: number, dur: number, vol: number, type: OscillatorType = 'sine', delay = 0) => {
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(vol, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  };

  return {
    unlock() {
      ensureContext();
    },
    setRainLevel(rain01: number) {
      desiredRain = Math.max(0, Math.min(1, rain01));
      if (rainGain && ctx && ctx.state === 'running') {
        rainGain.gain.setTargetAtTime(Math.max(0.001, desiredRain * 0.032), ctx.currentTime, 0.35);
      }
    },
    playTrolleyBell() {
      // Classic metallic twin streetcar ding in B major
      playTone(987.77, 0.9, 0.06, 'triangle', 0);
      playTone(1479.98, 0.7, 0.03, 'sine', 0.01);
      playTone(987.77, 1.1, 0.06, 'triangle', 0.28);
    },
    playNoodleOrder() {
      playTone(554.37, 0.45, 0.045, 'sine', 0);
      playTone(739.99, 0.55, 0.045, 'sine', 0.1);
      playTone(987.77, 0.75, 0.05, 'triangle', 0.2);
    },
    playVendingJingle() {
      playTone(622.25, 0.25, 0.045, 'triangle', 0);
      playTone(739.99, 0.25, 0.045, 'triangle', 0.09);
      playTone(987.77, 0.55, 0.05, 'sine', 0.18);
    },
    playCrtClick() {
      playTone(165, 0.07, 0.05, 'square', 0);
      playTone(1244.5, 0.2, 0.025, 'sine', 0.04);
    },
    playDialogueBlip() {
      playTone(622.25, 0.14, 0.03, 'sine', 0);
      playTone(830.61, 0.18, 0.024, 'triangle', 0.05);
    },
    playEasterEggChime() {
      playTone(493.88, 1.1, 0.055, 'sine', 0);
      playTone(622.25, 1.1, 0.05, 'sine', 0.09);
      playTone(739.99, 1.2, 0.05, 'sine', 0.18);
      playTone(987.77, 1.4, 0.055, 'triangle', 0.27);
    },
    playPuddleStep() {
      playTone(370, 0.15, 0.022, 'sine', 0);
      playTone(554.37, 0.2, 0.015, 'sine', 0.04);
    },
    playDematerializeWarp() {
      // Sci-fi polygon deconstruction & neon reconstruction chord
      playTone(880, 0.22, 0.06, 'sawtooth', 0);
      playTone(622.25, 0.35, 0.055, 'triangle', 0.07);
      playTone(493.88, 0.55, 0.06, 'sine', 0.16);
      playTone(987.77, 0.75, 0.05, 'triangle', 0.24);
    },
    playSignalPulse() {
      // Deep Blade Runner rooftop pirate transmission swell
      playTone(123.47, 1.4, 0.07, 'sawtooth', 0);
      playTone(246.94, 1.3, 0.055, 'triangle', 0.08);
      playTone(739.99, 1.1, 0.045, 'sine', 0.18);
    },
    playStarBells() {
      // The Little Prince "500 Million Laughing Little Bells" — delicate celestial B-major music-box chime!
      playTone(987.77, 1.3, 0.042, 'sine', 0.0);
      playTone(1244.51, 1.2, 0.036, 'sine', 0.09);
      playTone(1479.98, 1.35, 0.038, 'triangle', 0.18);
      playTone(1975.53, 1.5, 0.032, 'sine', 0.28);
      playTone(1479.98, 1.1, 0.025, 'sine', 0.42);
    },
    playFoxChime() {
      // Warm golden desert-fox B-major harmonic shimmer
      playTone(622.25, 0.7, 0.04, 'triangle', 0.0);
      playTone(739.99, 0.85, 0.042, 'sine', 0.11);
      playTone(987.77, 1.1, 0.045, 'sine', 0.22);
    },
    playMissionPassed() {
      // Iconic warm synth-brass GTA-inspired B-major triumph chord
      playTone(246.94, 1.4, 0.055, 'triangle', 0.0);
      playTone(369.99, 1.35, 0.05, 'triangle', 0.09);
      playTone(493.88, 1.5, 0.055, 'sine', 0.18);
      playTone(622.25, 1.65, 0.05, 'triangle', 0.28);
      playTone(739.99, 1.8, 0.045, 'sine', 0.36);
    },
    playSubwayRumble() {
      // Deep resonant underground maglev rumble + dual Tokyo Metro arrival chime
      playTone(61.74, 1.35, 0.065, 'sine', 0.0);
      playTone(92.5, 1.1, 0.04, 'triangle', 0.08);
      playTone(739.99, 0.45, 0.032, 'sine', 0.22);
      playTone(987.77, 0.65, 0.034, 'sine', 0.40);
    },
    playWantedAlert() {
      // Cyber-scanner Precinct 09 radar chirp
      playTone(880, 0.14, 0.04, 'sawtooth', 0.0);
      playTone(659.25, 0.18, 0.038, 'sawtooth', 0.14);
    },
    playPageTurn() {
      // Soft book-page turn chime in high B-major
      playTone(1244.51, 0.28, 0.022, 'sine', 0.0);
      playTone(1479.98, 0.36, 0.02, 'triangle', 0.06);
    },
    dispose() {
      disposed = true;
      if (typeof window !== 'undefined') {
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('touchend', unlock);
        window.removeEventListener('keydown', unlock);
      }
      if (rainSource) {
        try { rainSource.stop(); } catch { /* ignore */ }
        rainSource = null;
      }
      if (ctx) {
        ctx.close().catch(() => {});
        ctx = null;
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Sleek Active-Only Neo-Tokyo Street HUD:
// - Compact Status Pill (Clock • Weather • Trolley Countdown • Easter Eggs)
// - Floating NPC Dialogue Terminal Card (with [F] Next Line cycling)
// - Auto-fading Lore / Easter Egg Discovery Toast
// ---------------------------------------------------------------------------

export interface NeoTokyoHudOptions {
  iphoneMode?: boolean;
  touchControls?: boolean;
  onTalk?: () => void;
  onToggleWeather?: () => string;
  onShiftTime?: () => string;
  onToggleEco?: () => boolean;
  onCycleMission?: () => void;
  onToggleBookWander?: () => void;
}

export interface BookWanderOverlay {
  pageIndex: number;
  pageTotal: number;
  chapterTitle: string;
  district: string;
  chronicleNote: string;
  emergentTitle?: string;
  emergentBody?: string;
}

export interface NeoTokyoHud {
  updateStatus: (
    cycle: CycleSnapshot,
    trolley: TrolleyState,
    eggsFound: number,
    eggsTotal: number,
    fps?: number,
  ) => void;
  updateMission: (snap: ActiveObjectiveSnapshot, bookWanderActive: boolean) => void;
  showMissionBanner: (banner: MissionBannerEvent) => void;
  setBookWanderPage: (page: BookWanderOverlay | null) => void;
  setDialogue: (npc: TalkableNpc | null, routine: string, lineText: string, lineIdx: number, lineTotal: number) => void;
  setOverheardChatter: (text: string | null) => void;
  setDematerializeOverlay: (intensity01: number, flash01: number) => void;
  setNearbyInteractLabel: (label: string | null) => void;
  showToast: (text: string) => void;
  dispose: () => void;
}

export function createNeoTokyoHud(options: NeoTokyoHudOptions = {}): NeoTokyoHud {
  if (typeof document === 'undefined') {
    return {
      updateStatus() {},
      updateMission() {},
      showMissionBanner() {},
      setBookWanderPage() {},
      setDialogue() {},
      setOverheardChatter() {},
      setDematerializeOverlay() {},
      setNearbyInteractLabel() {},
      showToast() {},
      dispose() {},
    };
  }

  const isIPhone = Boolean(options.iphoneMode);
  const useTouchUI = Boolean(options.touchControls || isIPhone);

  // 1. Compact Street Clock / Weather / Trolley Chip (clears wrapped 2-row mobile toolbar + Dynamic Island!)
  const chip = document.createElement('div');
  Object.assign(chip.style, {
    position: 'fixed',
    left: useTouchUI ? 'max(10px, env(safe-area-inset-left))' : '16px',
    top: useTouchUI ? 'max(98px, calc(90px + env(safe-area-inset-top)))' : '116px',
    padding: useTouchUI ? '5px 10px' : '6px 12px',
    borderRadius: '999px',
    background: 'rgba(10, 14, 28, 0.74)',
    backdropFilter: 'blur(10px)',
    webkitBackdropFilter: 'blur(10px)',
    border: isIPhone ? '1px solid rgba(56, 189, 248, 0.55)' : '1px solid rgba(34, 211, 238, 0.35)',
    color: '#e0f2fe',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: useTouchUI ? '10.5px' : '11.5px',
    letterSpacing: useTouchUI ? '0.02em' : '0.04em',
    pointerEvents: 'none',
    zIndex: '40',
    boxShadow: '0 4px 16px rgba(0, 0, 0, 0.35)',
    maxWidth: useTouchUI ? 'calc(100vw - 118px)' : 'none',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  });
  document.body.appendChild(chip);

  // 2. NPC Cyberpunk Dialogue Card (on iPhone, docks cleanly below the status pill & clears thumb controls!)
  const dialog = document.createElement('div');
  Object.assign(dialog.style, {
    position: 'fixed',
    left: useTouchUI ? 'max(10px, env(safe-area-inset-left))' : '50%',
    top: useTouchUI ? 'max(134px, calc(126px + env(safe-area-inset-top)))' : 'auto',
    bottom: useTouchUI ? 'auto' : '128px',
    transform: useTouchUI ? 'translateY(10px)' : 'translateX(-50%) translateY(10px)',
    maxWidth: useTouchUI ? 'calc(100vw - 116px)' : '520px',
    width: useTouchUI ? 'calc(100vw - 116px)' : 'calc(100% - 32px)',
    padding: useTouchUI ? '10px 13px' : '12px 16px',
    borderRadius: '14px',
    background: 'rgba(9, 13, 26, 0.86)',
    backdropFilter: 'blur(14px)',
    webkitBackdropFilter: 'blur(14px)',
    border: '1px solid rgba(244, 114, 182, 0.52)',
    color: '#f8fafc',
    fontFamily: 'system-ui, -apple-system, sans-serif',
    fontSize: useTouchUI ? '12.5px' : '13.5px',
    lineHeight: '1.4',
    boxShadow: '0 10px 32px rgba(0, 0, 0, 0.45)',
    pointerEvents: 'none',
    touchAction: 'manipulation',
    opacity: '0',
    transition: 'opacity 220ms ease, transform 220ms ease',
    zIndex: '44',
  });
  const onDialogTap = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
    options.onTalk?.();
  };
  if (useTouchUI) {
    dialog.addEventListener('click', onDialogTap);
  }

  const dHeader = document.createElement('div');
  Object.assign(dHeader.style, {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: '8px',
    marginBottom: '4px',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: useTouchUI ? '10.5px' : '11.5px',
  });
  const dName = document.createElement('span');
  dName.style.color = '#22d3ee';
  dName.style.fontWeight = '700';
  const dRoutine = document.createElement('span');
  dRoutine.style.color = '#f472b6';
  dHeader.append(dName, dRoutine);

  const dBody = document.createElement('div');
  dBody.style.color = '#f1f5f9';
  const dHint = document.createElement('div');
  Object.assign(dHint.style, {
    marginTop: '6px',
    fontSize: '11px',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    color: useTouchUI ? '#f472b6' : '#94a3b8',
    fontWeight: useTouchUI ? '600' : '400',
  });
  dialog.append(dHeader, dBody, dHint);
  document.body.appendChild(dialog);

  // 3. Discovery / Lore Toast (clears 2-row top toolbar, status pill & right-side iPhone buttons)
  const toast = document.createElement('div');
  toast.setAttribute('aria-live', 'polite');
  Object.assign(toast.style, {
    position: 'fixed',
    left: useTouchUI ? 'max(10px, env(safe-area-inset-left))' : '50%',
    top: useTouchUI ? 'max(134px, calc(126px + env(safe-area-inset-top)))' : '74px',
    transform: useTouchUI ? 'translateY(-8px)' : 'translateX(-50%) translateY(-8px)',
    maxWidth: useTouchUI ? 'calc(100vw - 116px)' : '540px',
    padding: useTouchUI ? '8px 12px' : '9px 16px',
    borderRadius: '14px',
    background: 'rgba(12, 18, 34, 0.88)',
    backdropFilter: 'blur(12px)',
    webkitBackdropFilter: 'blur(12px)',
    border: '1px solid rgba(250, 204, 21, 0.55)',
    color: '#fefce8',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: useTouchUI ? '11px' : '12.5px',
    textAlign: useTouchUI ? 'left' : 'center',
    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.4)',
    pointerEvents: 'none',
    opacity: '0',
    transition: 'opacity 280ms ease, transform 280ms ease',
    zIndex: '46',
  });
  document.body.appendChild(toast);

  // 4. Dedicated iPhone Sector 9 Control Dock (clears wrapped 2-row top bar & bottom thumb-arc!)
  let iphoneDock: HTMLDivElement | null = null;
  let btnTalk: HTMLButtonElement | null = null;
  let btnSky: HTMLButtonElement | null = null;
  let btnTime: HTMLButtonElement | null = null;
  let btnEco: HTMLButtonElement | null = null;

  if (useTouchUI) {
    iphoneDock = document.createElement('div');
    iphoneDock.setAttribute('aria-label', 'Sector 9 iPhone Controls');
    Object.assign(iphoneDock.style, {
      position: 'fixed',
      right: 'max(10px, env(safe-area-inset-right))',
      top: 'max(98px, calc(90px + env(safe-area-inset-top)))',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'flex-end',
      gap: '8px',
      zIndex: '45',
      pointerEvents: 'auto',
      touchAction: 'manipulation',
    });

    const makeIPhoneBtn = (label: string, accentBorder: string): HTMLButtonElement => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      Object.assign(btn.style, {
        appearance: 'none',
        webkitAppearance: 'none',
        minHeight: '38px',
        minWidth: '84px',
        padding: '7px 11px',
        borderRadius: '999px',
        border: `1px solid ${accentBorder}`,
        background: 'rgba(9, 14, 28, 0.78)',
        backdropFilter: 'blur(12px)',
        webkitBackdropFilter: 'blur(12px)',
        color: '#f8fafc',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: '11.5px',
        fontWeight: '700',
        letterSpacing: '0.02em',
        boxShadow: '0 6px 18px rgba(0, 0, 0, 0.36)',
        cursor: 'pointer',
        touchAction: 'manipulation',
        webkitTapHighlightColor: 'transparent',
        transition: 'transform 100ms ease, background 150ms ease, border-color 150ms ease',
      });
      btn.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        btn.style.transform = 'scale(0.94)';
      });
      const resetScale = () => {
        btn.style.transform = 'scale(1)';
      };
      btn.addEventListener('pointerup', resetScale);
      btn.addEventListener('pointercancel', resetScale);
      return btn;
    };

    btnTalk = makeIPhoneBtn('💬 Talk', 'rgba(244, 114, 182, 0.75)');
    btnTalk.style.background = 'linear-gradient(135deg, rgba(244, 63, 94, 0.36), rgba(34, 211, 238, 0.32))';
    btnTalk.style.display = 'none';
    btnTalk.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      options.onTalk?.();
    });

    btnSky = makeIPhoneBtn('🌧️ Auto', 'rgba(34, 211, 238, 0.45)');
    btnSky.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const next = options.onToggleWeather?.();
      if (btnSky && next) btnSky.textContent = next;
    });

    btnTime = makeIPhoneBtn('🌙 Time', 'rgba(250, 204, 21, 0.45)');
    btnTime.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const next = options.onShiftTime?.();
      if (btnTime && next) btnTime.textContent = next;
    });

    btnEco = makeIPhoneBtn('⚡ Eco', 'rgba(52, 211, 153, 0.45)');
    btnEco.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const ecoOn = options.onToggleEco?.() ?? false;
      if (btnEco) {
        btnEco.textContent = ecoOn ? '🔋 Eco ON' : '⚡ Eco';
        btnEco.style.borderColor = ecoOn ? 'rgba(52, 211, 153, 0.9)' : 'rgba(52, 211, 153, 0.45)';
        btnEco.style.background = ecoOn ? 'rgba(16, 185, 129, 0.32)' : 'rgba(9, 14, 28, 0.78)';
      }
    });

    iphoneDock.append(btnTalk, btnSky, btnTime, btnEco);
    document.body.appendChild(iphoneDock);
  }

  // 5. Overheard Ambient Sims Street Chatter Pill (when standing near two chatting NPCs!)
  const chatter = document.createElement('div');
  Object.assign(chatter.style, {
    position: 'fixed',
    left: '50%',
    bottom: useTouchUI ? '210px' : '192px',
    transform: 'translateX(-50%)',
    maxWidth: useTouchUI ? 'calc(100vw - 32px)' : '560px',
    padding: '7px 13px',
    borderRadius: '12px',
    background: 'rgba(15, 23, 42, 0.78)',
    backdropFilter: 'blur(10px)',
    webkitBackdropFilter: 'blur(10px)',
    border: '1px solid rgba(56, 189, 248, 0.42)',
    color: '#bae6fd',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: useTouchUI ? '10.5px' : '11.5px',
    lineHeight: '1.35',
    textAlign: 'center',
    pointerEvents: 'none',
    opacity: '0',
    transition: 'opacity 220ms ease',
    zIndex: '41',
  });
  document.body.appendChild(chatter);

  // 6. Block 32 Polygon Dematerialization Screen Vignette & Re-Materialization Flash
  const dematOverlay = document.createElement('div');
  Object.assign(dematOverlay.style, {
    position: 'fixed',
    inset: '0',
    pointerEvents: 'none',
    zIndex: '42',
    opacity: '0',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background:
      'radial-gradient(circle at center, rgba(34,211,238,0.04) 22%, rgba(34,211,238,0.34) 76%, rgba(244,63,94,0.52) 100%), ' +
      'repeating-linear-gradient(60deg, rgba(34,211,238,0.16) 0 1px, transparent 1px 28px), ' +
      'repeating-linear-gradient(-60deg, rgba(244,114,182,0.14) 0 1px, transparent 1px 28px)',
    transition: 'opacity 90ms linear',
  });
  const dematLabel = document.createElement('div');
  dematLabel.textContent = '⬡ BLOCK 32 BOUNDARY — DEMATERIALIZING INTO POLYGONS';
  Object.assign(dematLabel.style, {
    padding: '8px 16px',
    borderRadius: '999px',
    background: 'rgba(6, 12, 24, 0.84)',
    border: '1px solid rgba(34, 211, 238, 0.72)',
    color: '#67e8f9',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: useTouchUI ? '10.5px' : '12.5px',
    letterSpacing: '0.06em',
    boxShadow: '0 0 24px rgba(34, 211, 238, 0.45)',
  });
  dematOverlay.appendChild(dematLabel);
  document.body.appendChild(dematOverlay);

  let toastTimer: number | null = null;
  let bannerTimer: number | null = null;
  let lastStatusStr = '';
  let lastMissionKey = '';
  let lastBookPageKey = '';
  let lastNpcId: string | null = null;
  let lastLineIdx = -1;
  let lastInteractLabel: string | null = null;
  let lastChatterText: string | null = null;
  let lastDematOp = -1;

  // 7. GTA 6–Style Mission Tracker, Wanted Heat Stars & Dwarf Fortress Chronicle Card (top-right!)
  const missionCard = document.createElement('div');
  Object.assign(missionCard.style, {
    position: 'fixed',
    right: useTouchUI ? 'max(10px, env(safe-area-inset-right))' : '16px',
    top: useTouchUI ? 'max(128px, calc(120px + env(safe-area-inset-top)))' : '116px',
    width: useTouchUI ? '210px' : '286px',
    padding: useTouchUI ? '8px 10px' : '10px 13px',
    borderRadius: '12px',
    background: 'rgba(8, 12, 24, 0.78)',
    backdropFilter: 'blur(12px)',
    webkitBackdropFilter: 'blur(12px)',
    border: '1px solid rgba(250, 204, 21, 0.36)',
    color: '#e2e8f0',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: useTouchUI ? '10px' : '11px',
    lineHeight: '1.38',
    zIndex: '40',
    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.42)',
    pointerEvents: 'auto',
  });
  const mHeader = document.createElement('div');
  Object.assign(mHeader.style, {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '6px',
    marginBottom: '4px',
  });
  const mTitle = document.createElement('span');
  Object.assign(mTitle.style, { fontWeight: '700', color: '#facc15', letterSpacing: '0.04em' });
  const mStars = document.createElement('span');
  Object.assign(mStars.style, { fontWeight: '700', letterSpacing: '0.08em', color: '#fb7185' });
  mHeader.append(mTitle, mStars);

  const mObj = document.createElement('div');
  Object.assign(mObj.style, { color: '#f8fafc', marginBottom: '4px' });

  const mMeta = document.createElement('div');
  Object.assign(mMeta.style, { color: '#67e8f9', fontSize: useTouchUI ? '9.5px' : '10.5px', marginBottom: '5px' });

  const mChronicle = document.createElement('div');
  Object.assign(mChronicle.style, {
    borderTop: '1px solid rgba(148, 163, 184, 0.22)',
    paddingTop: '5px',
    marginTop: '4px',
    color: '#cbd5e1',
    fontSize: useTouchUI ? '9px' : '10px',
    fontStyle: 'italic',
  });

  const mActions = document.createElement('div');
  Object.assign(mActions.style, {
    display: 'flex',
    gap: '6px',
    marginTop: '7px',
  });
  const makeMiniBtn = (label: string, border: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    Object.assign(b.style, {
      flex: '1',
      padding: '4px 6px',
      borderRadius: '8px',
      background: 'rgba(15, 23, 42, 0.85)',
      border: `1px solid ${border}`,
      color: '#f8fafc',
      fontFamily: 'inherit',
      fontSize: useTouchUI ? '9.5px' : '10px',
      fontWeight: '700',
      cursor: 'pointer',
    });
    return b;
  };
  const btnCycleStory = makeMiniBtn('📜 Story [M]', 'rgba(34, 211, 238, 0.5)');
  btnCycleStory.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    options.onCycleMission?.();
  });
  const btnBookWander = makeMiniBtn('📖 Wander [B]', 'rgba(250, 204, 21, 0.55)');
  btnBookWander.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    options.onToggleBookWander?.();
  });
  mActions.append(btnCycleStory, btnBookWander);
  missionCard.append(mHeader, mObj, mMeta, mChronicle, mActions);
  document.body.appendChild(missionCard);

  // 8. Cinematic GTA-Style "MISSION PASSED / CHAPTER COMPLETE" Banner
  const missionBanner = document.createElement('div');
  Object.assign(missionBanner.style, {
    position: 'fixed',
    left: '50%',
    top: useTouchUI ? '18%' : '20%',
    transform: 'translateX(-50%) scale(0.95)',
    padding: '14px 26px',
    borderRadius: '14px',
    background: 'linear-gradient(135deg, rgba(6, 10, 24, 0.92), rgba(20, 14, 34, 0.88))',
    backdropFilter: 'blur(12px)',
    webkitBackdropFilter: 'blur(12px)',
    border: '1.5px solid rgba(250, 204, 21, 0.8)',
    textAlign: 'center',
    pointerEvents: 'none',
    opacity: '0',
    transition: 'opacity 320ms ease, transform 320ms ease',
    zIndex: '46',
    boxShadow: '0 12px 42px rgba(0, 0, 0, 0.65)',
  });
  const mbHead = document.createElement('div');
  Object.assign(mbHead.style, {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: useTouchUI ? '15px' : '21px',
    fontWeight: '800',
    letterSpacing: '0.12em',
    color: '#fde047',
    textShadow: '0 0 18px rgba(250, 204, 21, 0.55)',
  });
  const mbSub = document.createElement('div');
  Object.assign(mbSub.style, {
    marginTop: '5px',
    fontFamily: 'ui-sans-serif, system-ui, sans-serif',
    fontSize: useTouchUI ? '11.5px' : '13px',
    color: '#e2e8f0',
  });
  missionBanner.append(mbHead, mbSub);
  document.body.appendChild(missionBanner);

  // 9. Illustrated Book-Page Overlay for Idle / Chronicle Wander Mode ("turning pages like a book")
  const bookPageEl = document.createElement('div');
  Object.assign(bookPageEl.style, {
    position: 'fixed',
    left: '50%',
    bottom: useTouchUI ? '84px' : '28px',
    transform: 'translateX(-50%) translateY(14px)',
    width: useTouchUI ? 'calc(100vw - 28px)' : '560px',
    padding: '15px 20px',
    borderRadius: '14px',
    background: 'linear-gradient(160deg, rgba(16, 13, 22, 0.90), rgba(10, 14, 28, 0.88))',
    backdropFilter: 'blur(14px)',
    webkitBackdropFilter: 'blur(14px)',
    border: '1px solid rgba(251, 191, 36, 0.55)',
    boxShadow: '0 12px 36px rgba(0, 0, 0, 0.58)',
    color: '#fef3c7',
    pointerEvents: 'none',
    opacity: '0',
    transition: 'opacity 360ms ease, transform 360ms ease',
    zIndex: '44',
  });
  const bpKicker = document.createElement('div');
  Object.assign(bpKicker.style, {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: '10.5px',
    letterSpacing: '0.1em',
    color: '#fbbf24',
    marginBottom: '4px',
  });
  const bpTitle = document.createElement('div');
  Object.assign(bpTitle.style, {
    fontFamily: 'Georgia, "Times New Roman", serif',
    fontSize: useTouchUI ? '16px' : '19px',
    fontWeight: '700',
    color: '#ffffff',
    marginBottom: '6px',
  });
  const bpBody = document.createElement('div');
  Object.assign(bpBody.style, {
    fontFamily: 'Georgia, "Times New Roman", serif',
    fontSize: useTouchUI ? '12.5px' : '14px',
    lineHeight: '1.5',
    color: '#e2e8f0',
  });
  const bpFoot = document.createElement('div');
  Object.assign(bpFoot.style, {
    marginTop: '8px',
    paddingTop: '6px',
    borderTop: '1px solid rgba(251, 191, 36, 0.25)',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: '10px',
    color: '#94a3b8',
    display: 'flex',
    justifyContent: 'space-between',
  });
  bookPageEl.append(bpKicker, bpTitle, bpBody, bpFoot);
  document.body.appendChild(bookPageEl);

  return {
    updateStatus(cycle, trolley, eggsFound, eggsTotal, fps) {
      const wLabel = cycle.weather === 'DOWNPOUR' ? 'RAIN' : cycle.weather === 'DRIZZLE' ? 'DRIZZLE' : 'STATIC';
      const tLabel = trolleyStatusLabel(trolley);
      const nextStr = useTouchUI
        ? `${isIPhone ? '⚡iPhone' : 'TOUCH'}${fps ? ` ${fps}fps` : ''} • ${cycle.clockLabel} • ${wLabel} • ${eggsFound}/${eggsTotal}`
        : `${cycle.clockLabel} ${cycle.period} • ${wLabel === 'STATIC' ? 'STATIC SKY' : wLabel} • ${tLabel} • SECRETS ${eggsFound}/${eggsTotal}`;
      if (nextStr !== lastStatusStr) {
        lastStatusStr = nextStr;
        chip.textContent = nextStr;
      }
    },
    updateMission(snap, bookWanderActive) {
      const stars = snap.heatStars > 0 ? '★'.repeat(snap.heatStars) + '☆'.repeat(3 - snap.heatStars) : '☆☆☆';
      const key = `${snap.storylineId}|${snap.actIndex}|${snap.completed}|${snap.distanceMeters}|${snap.bearingLabel}|${stars}|${snap.latestPage.pageNumber}|${bookWanderActive}`;
      if (key === lastMissionKey) return;
      lastMissionKey = key;
      mTitle.textContent = snap.storylineName;
      mTitle.style.color = snap.accentColor;
      missionCard.style.borderColor = snap.heatStars >= 2 ? 'rgba(244, 63, 94, 0.72)' : 'rgba(250, 204, 21, 0.36)';
      mStars.textContent = stars;
      mStars.style.color = snap.heatStars > 0 ? '#fb7185' : 'rgba(148, 163, 184, 0.45)';
      mObj.textContent = `${snap.actTitle}: ${snap.objective}`;
      mMeta.textContent = snap.completed
        ? `✓ COMPLETE • ${snap.totalPages} Chronicle Pages`
        : `⌖ ${snap.target.floorLabel} • ${snap.distanceMeters}m ${snap.bearingLabel}`;
      mChronicle.textContent = `📖 Pg.${snap.latestPage.pageNumber} · ${snap.latestPage.title}`;
      btnBookWander.textContent = bookWanderActive ? '⏹ Stop Wander [B]' : '📖 Wander [B]';
      btnBookWander.style.borderColor = bookWanderActive ? 'rgba(244, 63, 94, 0.85)' : 'rgba(250, 204, 21, 0.55)';
    },
    showMissionBanner(banner) {
      mbHead.textContent = banner.headline;
      mbHead.style.color = banner.accentColor;
      mbSub.textContent = banner.subline;
      missionBanner.style.borderColor = banner.accentColor;
      missionBanner.style.opacity = '1';
      missionBanner.style.transform = 'translateX(-50%) scale(1)';
      if (bannerTimer !== null) window.clearTimeout(bannerTimer);
      bannerTimer = window.setTimeout(() => {
        missionBanner.style.opacity = '0';
        missionBanner.style.transform = 'translateX(-50%) scale(0.95)';
        bannerTimer = null;
      }, 4800);
    },
    setBookWanderPage(page) {
      if (!page) {
        if (lastBookPageKey !== '') {
          lastBookPageKey = '';
          bookPageEl.style.opacity = '0';
          bookPageEl.style.transform = 'translateX(-50%) translateY(14px)';
        }
        return;
      }
      const key = `${page.pageIndex}|${page.chapterTitle}|${page.emergentTitle ?? ''}`;
      if (key === lastBookPageKey) return;
      lastBookPageKey = key;
      bpKicker.textContent = `📖 CHRONICLE WANDER · PAGE ${page.pageIndex + 1} / ${page.pageTotal} · ${page.district.toUpperCase()}`;
      bpTitle.textContent = page.chapterTitle;
      bpBody.textContent = page.emergentBody
        ? `${page.chronicleNote} — [${page.emergentTitle}: ${page.emergentBody}]`
        : page.chronicleNote;
      bpFoot.innerHTML = '<span>WOVEN THREAD · TURNING PAGES</span><span>Move or press [B] to resume</span>';
      bookPageEl.style.opacity = '1';
      bookPageEl.style.transform = 'translateX(-50%) translateY(0)';
    },
    setDialogue(npc, routine, lineText, lineIdx, lineTotal) {
      if (!npc) {
        if (lastNpcId !== null) {
          lastNpcId = null;
          lastLineIdx = -1;
          dialog.style.opacity = '0';
          dialog.style.pointerEvents = 'none';
          dialog.style.transform = useTouchUI ? 'translateY(10px)' : 'translateX(-50%) translateY(10px)';
        }
        return;
      }
      if (lastNpcId !== npc.id || lastLineIdx !== lineIdx) {
        lastNpcId = npc.id;
        lastLineIdx = lineIdx;
        dName.textContent = `${npc.name} · ${npc.speciesLabel}`;
        dRoutine.textContent = routine;
        dBody.textContent = `"${lineText}"`;
        dHint.textContent = useTouchUI
          ? (lineTotal > 1 ? `Tap card or 💬 Talk (${lineIdx + 1}/${lineTotal}) ›` : npc.role)
          : (lineTotal > 1 ? `[T] Talk more (${lineIdx + 1}/${lineTotal}) • ${npc.role}` : npc.role);
      }
      dialog.style.opacity = '1';
      dialog.style.pointerEvents = useTouchUI ? 'auto' : 'none';
      dialog.style.cursor = useTouchUI ? 'pointer' : 'default';
      dialog.style.transform = useTouchUI ? 'translateY(0)' : 'translateX(-50%) translateY(0)';
    },
    setOverheardChatter(text) {
      if (text === lastChatterText) return;
      lastChatterText = text;
      if (text) {
        chatter.textContent = `🗣️ ${text}`;
        chatter.style.opacity = '1';
      } else {
        chatter.style.opacity = '0';
      }
    },
    setDematerializeOverlay(intensity01, flash01) {
      const op = Math.max(0, Math.min(1, Math.max(intensity01 * 0.96, flash01)));
      if (Math.abs(op - lastDematOp) < 0.015 && op < 0.05) return;
      lastDematOp = op;
      dematOverlay.style.opacity = op.toFixed(2);
      if (op > 0.06) {
        const jx = (Math.sin(performance.now() * 0.045) * 6 * op).toFixed(1);
        const jy = (Math.cos(performance.now() * 0.037) * 3 * op).toFixed(1);
        dematLabel.style.transform = `translate(${jx}px, ${jy}px)`;
      } else {
        dematLabel.style.transform = 'translate(0, 0)';
      }
      dematLabel.textContent = flash01 > 0.22
        ? '⬡ POLYGON COLLAPSE — RE-MATERIALIZED AT SECTOR 09 CROSSWALK'
        : `⬡ BLOCK 32 BOUNDARY — MATTER DECONSTRUCTING (${Math.round(intensity01 * 100)}%)`;
    },
    setNearbyInteractLabel(label) {
      if (!btnTalk || label === lastInteractLabel) return;
      lastInteractLabel = label;
      if (label) {
        btnTalk.textContent = label;
        btnTalk.style.display = 'inline-flex';
        btnTalk.style.alignItems = 'center';
        btnTalk.style.justifyContent = 'center';
      } else {
        btnTalk.style.display = 'none';
      }
    },
    showToast(text) {
      toast.textContent = text;
      toast.style.opacity = '1';
      toast.style.transform = useTouchUI ? 'translateY(0)' : 'translateX(-50%) translateY(0)';
      if (toastTimer !== null) window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = useTouchUI ? 'translateY(-8px)' : 'translateX(-50%) translateY(-8px)';
        toastTimer = null;
      }, 4200);
    },
    dispose() {
      if (toastTimer !== null) window.clearTimeout(toastTimer);
      if (bannerTimer !== null) window.clearTimeout(bannerTimer);
      if (useTouchUI) dialog.removeEventListener('click', onDialogTap);
      chip.remove();
      dialog.remove();
      toast.remove();
      chatter.remove();
      dematOverlay.remove();
      missionCard.remove();
      missionBanner.remove();
      bookPageEl.remove();
      iphoneDock?.remove();
    },
  };
}
