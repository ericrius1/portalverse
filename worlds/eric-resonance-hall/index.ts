import * as THREE from 'three/webgpu';
import { defineRoom } from '@portalverse/core/portal/defineRoom';
import { createFloatingLabel } from '@portalverse/core/engine/signage';
import { FIRE, HALL, PIANO, PIANO_SOURCE, SPAWN, WHITE_W, KEYS_LEFT, floorHeight, hallCollider, type V3 } from './layout';
import { midiHz, stringCents } from './physics';
import { SCORE, pedalAt } from './score';
import { MAX_WAVES, createState, type HallState } from './state';
import type { HallAudio } from './audio';
import type { HallPanel } from './hud';

/**
 * RESONANCE HALL (`ericrius1`): a hall about sound in air, drawn with weft (custom WGSL passes) and heard through Web
 * Audio's HRTF.
 *
 * Its keystone is the hearth: a fire in a stone inglenook whose heat you can see in the air's shimmer, a grand piano
 * before it and a pianist (a @ericrius1/cast body played by cast's Pianist, every finger on its key on the note's
 * second) playing a nocturne written for the room. Every note leaves the soundboard as a wavefront you can watch,
 * its crests a true wavelength apart, bouncing off the walls as the image sources' spheres. The thermostat's dial sets
 * the air from −20 °C to 50 °C and everything follows it from first principles (physics.ts): the speed of sound and
 * so every path's delay and every wavelength, the air's absorption of the treble (ISO 9613-1), the hall's reverb,
 * the glass organ pipes' pitch (they go sharp in the heat while the piano's strings go a little flat), the warm
 * vault's refraction bending the wavefronts, the fire, the frost on the windows.
 */
export default defineRoom('eric-resonance-hall', {
  async mount(ctx) {
    const state: HallState = createState();

    // ---- players lit to match: the fire, the moon through the windows, a little fill
    const fireLight = new THREE.PointLight('#ff9a52', 6, 28, 1.6);
    fireLight.position.set(FIRE[0] + 0.6, FIRE[1] + 0.4, FIRE[2]);
    const moon = new THREE.DirectionalLight('#9fb6ff', 0.35);
    moon.position.set(40, 22, -8);
    const fill = new THREE.HemisphereLight('#4a5068', '#3a2418', 0.45);
    ctx.scene.add(fireLight, moon, fill);

    ctx.configureSpawn({ position: SPAWN, yaw: 0, pitch: 0 });
    ctx.setTerrainHeight((x, z) => floorHeight(x, z));
    ctx.setCollider(hallCollider);
    ctx.setWalkBounds({ minX: -HALL.halfW + 0.5, maxX: HALL.halfW - 0.5, minZ: -HALL.halfL + 0.5, maxZ: HALL.halfL - 0.5 });

    const gpu = ctx.gpu;
    if (!gpu) {
      // (no WebGPU: a plain floor and a note, so the loop still walks through)
      ctx.scene.background = new THREE.Color('#1a1210');
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(26, 77).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#5a3a22' }));
      const label = createFloatingLabel({ title: 'RESONANCE HALL', subtitle: 'This room needs WebGPU', accentColor: '#ffb36b' });
      label.sprite.position.set(0, 3, 20);
      ctx.scene.add(ground, label.sprite);
      ctx.onDispose(() => {
        ground.geometry.dispose();
        (ground.material as THREE.Material).dispose();
        label.dispose();
      });
      return;
    }

    const [{ hallRenderer }, { createSoundWaves }] = await Promise.all([import('./renderer'), import('./soundWaves')]);
    const hall = hallRenderer(gpu);
    if (!hall.state || ctx.mode === 'active') hall.state = state;
    ctx.onDispose(() => {
      if (hall.state === state) hall.state = null;
    });

    // ---- the score's clock (the audio's when it's playing, else the room's) and the waves its notes leave
    let audio: HallAudio | null = null;
    let panel: HallPanel | null = null;
    let audioModule: typeof import('./audio') | null = null;
    let lastScore = -1;
    let lastNote: number | null = null;
    const keyX = (n: number) => PIANO.x + KEYS_LEFT + (n - 21) * (52 / 88) * WHITE_W;
    const emit = (s: number, elapsed: number) => {
      if (lastScore < 0) { lastScore = s; return; }
      const wrapped = s < lastScore;
      const cents = stringCents(state.air.temperature);
      for (const n of SCORE.notes) {
        const inSpan = wrapped ? n.t0 > lastScore || n.t0 <= s : n.t0 > lastScore && n.t0 <= s;
        if (!inSpan) continue;
        const ago = wrapped && n.t0 > lastScore ? (s + SCORE.duration - n.t0) : s - n.t0;
        const t0 = elapsed - ago;
        let off = n.t1;
        if (pedalAt(n.t1)) {
          const lift = SCORE.pedal.find(p => p.t > n.t1 && !p.down);
          if (lift) off = lift.t;
        }
        const src: V3 = [PIANO_SOURCE[0] + (keyX(n.note) - PIANO.x) * 0.6, PIANO_SOURCE[1], PIANO_SOURCE[2]];
        state.waves.push({ t0, freq: midiHz(n.note) * Math.pow(2, cents / 1200), amp: 0.15 + 0.75 * n.vel * n.vel, release: t0 + (off - n.t0), src, hue: Math.min(1, Math.max(0, (n.note - 33) / 56)) });
        lastNote = n.note;
      }
      lastScore = s;
      if (state.waves.length > MAX_WAVES * 3) state.waves.splice(0, state.waves.length - MAX_WAVES * 3);
    };

    const ear = new THREE.Vector3();
    const fwd = new THREE.Vector3();
    ctx.onUpdate((_dt, elapsed) => {
      state.time = elapsed;
      const playing = audio?.running ?? false;
      const s = playing && audio ? audio.scoreNow() : elapsed % SCORE.duration;
      state.score = s;
      emit(s, elapsed);
      const player = ctx.player;
      if (!player) {
        state.listener = null;
        return;
      }
      ear.copy(player.position);
      ear.y += 1.62;
      state.listener = [ear.x, ear.y, ear.z];
      player.camera.getWorldDirection(fwd);
      fwd.y = Math.max(-0.6, Math.min(0.6, fwd.y));
      fwd.normalize();
      // the fire's crackles leave little white wavefronts from the hearth
      if (audio && playing) {
        audio.update(state, state.listener, [fwd.x, fwd.y, fwd.z], [0, 1, 0]);
        for (const d of audio.crackles) {
          if (Math.random() < 0.6) state.waves.push({ t0: elapsed + d, freq: 2400 + Math.random() * 2000, amp: 0.18 + 0.15 * state.fire, release: elapsed + d + 0.02, src: [FIRE[0] + 0.2, FIRE[1] + 0.2, FIRE[2] + (Math.random() - 0.5)], hue: 1 });
        }
      }
      fireLight.intensity = 3 + 5 * state.fire;
      if (panel) {
        const distance = Math.hypot(ear.x - PIANO_SOURCE[0], ear.y - PIANO_SOURCE[1], ear.z - PIANO_SOURCE[2]);
        panel.update({
          listening: playing,
          distance,
          azimuth: audioModule ? audioModule.azimuthOf(PIANO_SOURCE, state.listener, [fwd.x, fwd.y, fwd.z]) : null,
          lastNote,
          paths: audio?.pathsInfo ?? [],
          rt60: audio?.rt60 ?? [],
        });
      }
    });

    // ---- active only: the sound and the panel
    ctx.onActivate(() => {
      hall.state = state;
      let gone = false;
      const listen = () => {
        if (gone) return;
        if (!audio && audioModule) {
          audio = new audioModule.HallAudio();
          if (import.meta.env.DEV) (window as unknown as { resonanceAudio: HallAudio }).resonanceAudio = audio;
        }
        audio?.resume();
      };
      // (any touch or key brings the sound back: first visit, and after the phone paused it for another app)
      const onGesture = () => { if (!audio || !audio.running) listen(); };
      const onVisible = () => { if (document.visibilityState === 'visible') listen(); };
      window.addEventListener('pointerdown', onGesture);
      window.addEventListener('keydown', onGesture);
      document.addEventListener('visibilitychange', onVisible);
      void Promise.all([import('./audio'), import('./hud')]).then(([a, h]) => {
        if (gone) return;
        audioModule = a;
        panel = new h.HallPanel(state, listen);
        listen();
      });
      return () => {
        gone = true;
        window.removeEventListener('pointerdown', onGesture);
        window.removeEventListener('keydown', onGesture);
        document.removeEventListener('visibilitychange', onVisible);
        audio?.pause();
        panel?.dispose();
        panel = null;
        state.listener = null;
      };
    });
    ctx.onDispose(() => {
      audio?.dispose();
      audio = null;
      panel?.dispose();
      panel = null;
    });

    const crests = createSoundWaves();
    ctx.scene.add(crests.mesh);
    ctx.onUpdate(() => crests.update(state, ctx.mode === 'active'));
    ctx.onDispose(crests.dispose);

    await hall.ready.catch(error => console.warn('[resonance-hall] partly loaded', error));
    ctx.addGpuLayer(hall.layer);
  },
});
