import { WalkSession } from './walkSession';
import { extensions, maxWalkSpeed, presets, profiles, renderScales, walkSettings, worlds, type WalkExportSettings } from '../packages/core/src/walk/walkSettings';
import { buildWalkPlan } from '../packages/core/src/walk/walkPaths';
import { headBobble } from '../packages/core/src/walk/walkCamera';

type Scalar = 'eyeHeight' | 'fov' | 'pathSmoothing' | 'headingSmoothing' | 'surfaceSmoothing' | 'lookAhead';
type Bob = Exclude<keyof WalkExportSettings['bobble'], 'enabled'>;
const title = (id: string) => worlds.find(w => w.id === id)?.name ?? id;
const routeNames = { milestone: 'Two-room loop', scenic: 'Scenic trio', rotation: 'Main rotation', catalog: 'Full catalog', custom: 'Custom' };

export function studio(viewport: HTMLElement) {
  let initialError = '';
  let settings = walkSettings();
  try {
    const config = new URLSearchParams(location.hash.slice(1)).get('config');
    if (config) settings = walkSettings(JSON.parse(config));
  } catch (error) { initialError = String(error); }
  let session: WalkSession | undefined;
  let playing = true, busy = false, needsInit = true, needsRedraw = false;
  let target: number | undefined;
  let due = 0, measuredFps = 0, lastTick = 0;
  document.body.insertAdjacentHTML('beforeend', `
    <header class="lab-topbar"><span class="lab-pill"><strong>Walk export</strong><span id="room"></span></span>
      <nav id="routes" aria-label="Route presets"></nav>
      <span class="lab-pill" id="telemetry">Loading preview…</span><button class="lab-pill" id="hide">Hide controls (H)</button></header>
    <aside class="lab-panel" id="panel">
      <label>Show control tips <input id="tips" type="checkbox"></label>
      <label>Route <select id="preset"></select></label>
      <details><summary>Room order</summary><div id="rooms"></div></details>
      <details open><summary>Camera</summary><div id="camera">
        <div class="slider speed-control"><label for="speed">Speed (m/s)</label>
          <input id="speed" type="range" min="2" max="${maxWalkSpeed}" step="0.01">
          <input id="speedValue" type="number" min="2" max="${maxWalkSpeed}" step="any" required inputmode="decimal" aria-label="Exact speed (m/s)" aria-describedby="speed-help">
        </div>
      </div></details>
      <details><summary>Head bobble</summary><label>Enabled <input type="checkbox" id="bob"></label><div id="wave"></div><canvas id="waveform" width="260" height="34"></canvas></details>
      <section><label>Match scene at loop <input type="checkbox" id="matchScene"></label>
      <label>Resolution <select id="size"></select></label><label>Export antialiasing <select id="aa"></select></label>
      <label>Frame rate <select id="fps"></select></label>
      <label>Codec <select id="codec"></select></label><label class="slider" id="quality">Quality (CRF) <input id="crf" type="range" min="0" max="51"><output id="crfValue"></output></label>
      <label id="pro">Profile <select id="profile"></select></label>
      <label>Output in out/ <input id="filename" type="text" spellcheck="false"></label>
      <div class="walk-actions"><button class="lab-btn primary" id="render">Render video</button><button class="lab-btn" id="cancel" disabled>Cancel</button>
      <button class="lab-btn" id="copy">Copy CLI</button><button class="lab-btn" id="json">Copy JSON</button></div>
      <progress id="progress" max="100" value="0"></progress><output id="job" aria-live="polite"></output></section>
    </aside>
    <footer id="transport"><div class="walk-actions"><button id="play">Pause</button><button id="back" aria-label="Previous frame">−1</button><button id="next" aria-label="Next frame">+1</button><button id="cross">Next crossing −2s</button><button id="seam">Seam −2s</button></div>
    <div id="track"><input id="scrub" type="range" min="0" value="0" aria-label="Frame"><div id="ticks"></div></div><output id="time"></output></footer>
    <div id="notice" role="status"></div>`);
  const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const select = (id: string, choices: Record<string, string>, value: string) => {
    const node = el<HTMLSelectElement>(id);
    node.replaceChildren(...Object.entries(choices).map(([key, text]) => new Option(text, key)));
    node.value = value;
    return node;
  };
  const notice = (text: string) => { el('notice').textContent = text; };
  const tips = el<HTMLInputElement>('tips');
  tips.onchange = () => el('panel').classList.toggle('show-tips', tips.checked);
  function describe(input: HTMLElement, text: string) {
    const line = input.closest<HTMLElement>('label, .slider')!;
    const hint = document.createElement('small');
    hint.id = input.id + '-help'; hint.className = 'control-help'; hint.textContent = text;
    input.setAttribute('aria-describedby', hint.id);
    line.title = text;
    line.after(hint);
  }
  function persist() {
    const params = new URLSearchParams({ config: JSON.stringify(settings) });
    history.replaceState(null, '', '#' + params);
  }
  function changeRoute(ids: string[], preset: WalkExportSettings['preset']) {
    if (ids.length < 2) { notice('Select at least two rooms.'); listRooms(); return; }
    settings.rooms = ids; settings.preset = preset;
    el<HTMLSelectElement>('preset').value = preset;
    for (const button of el('routes').querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.value === preset));
    }
    listRooms();
    restart();
  }
  function listRooms() {
    const rows = el('rooms'); rows.replaceChildren();
    const lengths = buildWalkPlan(settings).segments;
    for (const id of [...settings.rooms, ...worlds.map(w => w.id).filter(id => !settings.rooms.includes(id))]) {
      const i = settings.rooms.indexOf(id);
      const row = document.createElement('div'); row.className = 'room-row';
      const label = document.createElement('label'), check = document.createElement('input');
      check.type = 'checkbox'; check.checked = i >= 0;
      const segment = lengths.find(s => s.id === id);
      const kind = id.startsWith('jp-warp-') ? 'Warp' : id === 'jp-night-train' ? 'Train' : ['jp-jungle-path','jp-abyss','eric-palace-lagoon','eric-ember-havens'].includes(id) ? 'Curved' : 'Straight';
      label.append(check, document.createTextNode(title(id)));
      row.append(label);
      if (segment) {
        const desc = document.createElement('small'); desc.textContent = `${kind} · ${Math.round(segment.length)} m`; row.append(desc);
      }
      check.onchange = () => changeRoute(check.checked ? [...settings.rooms, id] : settings.rooms.filter(r => r !== id), 'custom');
      if (i >= 0) for (const step of [-1, 1]) {
        const b = document.createElement('button'); b.textContent = step < 0 ? '↑' : '↓';
        b.setAttribute('aria-label', `Move ${title(id)} ${step < 0 ? 'up' : 'down'}`);
        b.disabled = i + step < 0 || i + step >= settings.rooms.length;
        b.onclick = () => { const ids = [...settings.rooms]; [ids[i], ids[i+step]] = [ids[i+step], ids[i]]; changeRoute(ids, 'custom'); };
        row.append(b);
      }
      rows.append(row);
    }
  }
  function restart() {
    persist(); target = undefined; needsInit = true; notice('Preparing walk…');
  }
  function tune() {
    if (!session && !busy) needsInit = true;
    needsRedraw = true;
  }
  const speed = el<HTMLInputElement>('speed'), speedValue = el<HTMLInputElement>('speedValue');
  speed.value = speedValue.value = String(settings.speed);
  describe(speed, 'Distance traveled each second. Drag the slider or enter an exact speed. Higher speeds shorten the lap.');
  speed.oninput = () => {
    speedValue.value = speed.value;
    settings.speed = speed.valueAsNumber;
    tune();
  };
  speed.onchange = persist;
  speedValue.onblur = () => {
    if (speedValue.validity.valid && speedValue.valueAsNumber !== settings.speed) {
      settings.speed = speedValue.valueAsNumber;
      speed.value = String(settings.speed);
      tune();
      persist();
    }
    speedValue.value = String(settings.speed);
  };
  speedValue.onkeydown = event => {
    if (event.key === 'Enter' && speedValue.reportValidity()) speedValue.blur();
  };
  function range(parent: string, key: string, label: string, hint: string, value: number, min: number, max: number, step: number, set: (v: number) => void) {
    const line = document.createElement('label'), input = document.createElement('input'), out = document.createElement('output');
    line.className = 'slider'; input.type = 'range'; input.min = String(min); input.max = String(max); input.step = String(step); input.value = String(value);
    out.value = input.value;
    input.oninput = () => { out.value = input.value; set(input.valueAsNumber); };
    input.onchange = persist;
    input.id = key;
    line.append(label, input, out); el(parent).append(line);
    describe(input, hint);
  }
  const controls: [Scalar,string,string,number,number,number][] = [
    ['eyeHeight','Eye height (m)','Height of the camera above the walking surface.',1.2,2.2,.01],
    ['fov','Vertical FOV (°)','How much of the scene fits vertically. Larger angles give a wider view.',50,80,1],
    ['pathSmoothing','Path smoothing','Rounds bends in the route the camera follows.',0,1,.01],
    ['lookAhead','Look ahead (m)','How far down the path the camera aims. Increase it to see turns earlier.',3,20,.25],
    ['headingSmoothing','Heading smoothing','Blends recent viewing directions. Increase it for gentler turns.',0,1,.01],
    ['surfaceSmoothing','Surface smoothing','Softens camera height changes over uneven ground. Higher values ease over bumps.',0,1,.01],
  ];
  for (const [key, label, hint, min, max, step] of controls) range('camera', key, label, hint, settings[key], min, max, step, v => {
    settings[key] = v;
    tune();
  });
  const waveControls: [Bob,string,string,number,number,number][] = [
    ['wavelength','Wavelength (m)','Distance per head-bob cycle. Longer wavelengths space the bobs farther apart.',6,40,.5],
    ['verticalAmplitude','Vertical (m)','How far the camera rises and dips with each bob. 0.05 m is 5 cm.',0,.14,.005],
    ['lateralAmplitude','Sway (m)','How far the camera shifts left and right while walking.',0,.08,.005],
    ['rollDegrees','Roll (°)','How far the horizon tilts from side to side.',0,1.5,.05],
    ['pitchDegrees','Pitch (°)','How far the view nods up and down with each bob.',0,1.5,.05],
  ];
  for (const [key,label,hint,min,max,step] of waveControls) range('wave',key,label,hint,settings.bobble[key],min,max,step,v => {
    settings.bobble[key] = v; tune();
  });
  const bob = el<HTMLInputElement>('bob'); bob.checked = settings.bobble.enabled;
  bob.onchange = () => { settings.bobble.enabled = bob.checked; tune(); persist(); };
  const preset = select('preset', routeNames, settings.preset);
  describe(preset, 'Main rotation visits each active local room once in catalog order. Full catalog also includes archived rooms. Warp junctions use the forward doors for capture.');
  for (const key of Object.keys(presets) as (keyof typeof presets)[]) {
    const button = document.createElement('button');
    button.type = 'button'; button.value = key; button.textContent = routeNames[key];
    button.setAttribute('aria-pressed', String(key === settings.preset));
    button.onclick = () => changeRoute([...presets[key]],key);
    el('routes').append(button);
  }
  preset.onchange = () => {
    const key = preset.value as WalkExportSettings['preset'];
    changeRoute(key === 'custom' ? settings.rooms : [...presets[key]], key);
  };
  listRooms();
  const matchScene = el<HTMLInputElement>('matchScene');
  matchScene.checked = settings.matchLoopScene;
  matchScene.onchange = () => { settings.matchLoopScene = matchScene.checked; restart(); };
  describe(matchScene, 'Blend into a replay of the opening approach so creatures, portals and camera motion line up across the cut.');
  const aa = select('aa', Object.fromEntries(renderScales.map(s => [s, s === 1 ? '1× · Native' : s + '× · Supersampling'])), String(settings.renderScale));
  aa.onchange = () => { settings.renderScale = Number(aa.value) as WalkExportSettings['renderScale']; persist(); };
  describe(aa, 'Render each frame larger, then reduce it to the selected resolution. 2× uses four times as many pixels to smooth fine edges.');
  const size = select('size', {'1280x720':'720p', '1920x1080':'1080p','2560x1440':'1440p','3840x2160':'4K'}, `${settings.width}x${settings.height}`);
  size.onchange = () => { [settings.width,settings.height] = size.value.split('x').map(Number); persist(); };
  const fps = select('fps', {24:'24 fps',30:'30 fps',60:'60 fps'}, String(settings.fps));
  fps.onchange = () => { settings.fps = Number(fps.value) as WalkExportSettings['fps']; tune(); persist(); };
  const filename = el<HTMLInputElement>('filename'), crf = el<HTMLInputElement>('crf');
  describe(crf, 'Lower CRF keeps more image detail and increases file size.');
  filename.value = settings.outputFile; filename.onchange = () => { settings.outputFile = filename.value.trim(); persist(); };
  const codec = select('codec',{h264:'H.264 · MP4', prores:'ProRes · MOV', vp9:'VP9 · WebM'},settings.codec);
  const profile = select('profile',Object.fromEntries(profiles.map(p => [p,p])),settings.proresProfile);
  profile.onchange = () => { settings.proresProfile = profile.value as WalkExportSettings['proresProfile']; persist(); };
  function encoding() {
    el('pro').hidden = settings.codec !== 'prores'; el('quality').hidden = settings.codec === 'prores';
    crf.max = settings.codec === 'vp9' ? '63' : '51'; crf.value = String(settings.crf);
    el<HTMLOutputElement>('crfValue').value = crf.value;
  }
  codec.onchange = () => {
    settings.codec = codec.value as WalkExportSettings['codec'];
    settings.outputFile = settings.outputFile.replace(/\.[^/.]+$/, '') + extensions[settings.codec];
    filename.value = settings.outputFile; settings.crf = settings.codec === 'vp9' ? 24 : 18; encoding(); persist();
  };
  crf.oninput = () => { settings.crf = crf.valueAsNumber; el<HTMLOutputElement>('crfValue').value = crf.value; };
  crf.onchange = persist; encoding();
  const play = el<HTMLButtonElement>('play');
  function toggle(on: boolean) { playing = on; play.textContent = on ? 'Pause' : 'Play'; }
  play.onclick = () => {
    if (!playing && !session) needsInit = true;
    toggle(!playing);
  };
  const scrub = el<HTMLInputElement>('scrub');
  function seek(frame: number) {
    if (!session) return;
    toggle(false); target = Math.max(0,Math.min(session.plan.totalFrames - 1, frame));
  }
  scrub.oninput = () => seek(scrub.valueAsNumber);
  el('next').onclick = () => seek((target ?? session?.frame ?? 0) + 1);
  el('back').onclick = () => seek((target ?? session?.frame ?? 0) - 1);
  function twoSecondsBefore(frame: number, totalFrames: number) {
    return ((frame - 2 * settings.fps) % totalFrames + totalFrames) % totalFrames;
  }
  el('cross').onclick = () => {
    if (!session) return;
    const { crossings,totalFrames } = session.plan;
    const markers = crossings.map(f => twoSecondsBefore(f, totalFrames)).sort((a, b) => a - b);
    const current = target ?? session.frame;
    seek(markers.find(f => f > current) ?? markers[0]);
  };
  el('seam').onclick = () => { if (session) seek(twoSecondsBefore(0, session.plan.totalFrames)); };
  el('hide').onclick = () => {
    const hidden = document.body.classList.toggle('hide-controls');
    el('hide').textContent = hidden ? 'Show controls (H)' : 'Hide controls (H)';
  };
  window.addEventListener('keydown', e => {
    if (e.target instanceof HTMLElement && (e.target.closest('input,select,textarea') || (e.code === 'Space' && e.target.closest('button')))) return;
    const id = ({ Space:'play', KeyH:'hide', BracketLeft:'back', BracketRight:'next' } as Record<string,string>)[e.code];
    if (id) { e.preventDefault(); el(id).click(); }
  });
  async function copy(cli: boolean) {
    const config = JSON.stringify(walkSettings(settings), null, cli ? 0 : 2);
    const quoted = "'" + config.replaceAll("'", "'\\''") + "'";
    await navigator.clipboard.writeText(cli ? 'pnpm run export:walk --settings ' + quoted : config);
    notice(cli ? 'Copied CLI command' : 'Copied settings');
  }
  el('copy').onclick = () => void copy(true).catch(e => notice(String(e)));
  el('json').onclick = () => void copy(false).catch(e => notice(String(e)));
  type Job = { status: string; percent: number; frame: number; totalFrames: number; outputFile: string; error?: string };
  async function job(action: string) {
    const response = await fetch('/__walk-export/' + action, action === 'status' ? {} : {
      method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(action === 'start' ? walkSettings(settings) : {}),
    });
    const state: Job = await response.json();
    if (!response.ok) throw new Error(state.error);
    const active = ['running','cancelling'].includes(state.status);
    el<HTMLButtonElement>('render').disabled = active; el<HTMLButtonElement>('cancel').disabled = !active;
    el<HTMLProgressElement>('progress').value = state.percent;
    el('job').textContent = state.error || (state.status === 'idle' ? '' : state.status === 'done' ? 'Saved out/' + state.outputFile :
      state.status === 'running' && !state.totalFrames ? 'Preparing renderer…' :
      `${state.status} · ${state.frame}/${state.totalFrames} frames`);
  }
  for (const [id,action] of [['render','start'], ['cancel','cancel']]) el(id).onclick = () => void job(action).catch(e => notice(String(e)));
  const poll = window.setInterval(() => void job('status').catch(e => { el('job').textContent = String(e); }), 1200);
  window.addEventListener('pagehide', () => clearInterval(poll), { once:true });
  function showFrame(walk: WalkSession) {
    scrub.value = String(walk.frame); el('room').textContent = title(walk.roomId);
    el('telemetry').textContent = `${walk.backend.backendName} · ${Math.round(measuredFps)} fps`;
    el('time').textContent = `${walk.frame} / ${walk.plan.totalFrames} frames · ${(walk.frame / walk.settings.fps).toFixed(1)} / ${walk.plan.durationSec.toFixed(1)} s`;
    const canvas = el<HTMLCanvasElement>('waveform'), ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const channel of ['vertical','lateral'] as const) {
      ctx.beginPath(); ctx.strokeStyle = channel === 'vertical' ? '#e0b678' : '#83c7bb';
      for (let x = 0; x < canvas.width; x++) {
        const wave = headBobble(x / canvas.width * walk.plan.totalDistance, walk.plan.totalDistance, settings.bobble);
        ctx.lineTo(x, 17 - wave[channel] * 105);
      }
      ctx.stroke();
    }
    ctx.fillStyle = '#fff'; ctx.fillRect(canvas.width * walk.frame / walk.plan.totalFrames, 0, 1, canvas.height);
  }
  function showTimeline(walk: WalkSession) {
    scrub.max = String(walk.plan.totalFrames - 1);
    el('ticks').replaceChildren(...walk.plan.crossings.map(f => {
      const marker = document.createElement('i');
      marker.style.left = 100 * f / walk.plan.totalFrames + '%';
      return marker;
    }));
  }
  async function tick(now: number) {
    requestAnimationFrame(tick);
    if (busy || (!session && !needsInit)) return;
    if (!needsInit && !needsRedraw && target === undefined && (!playing || now < due)) return;
    busy = true;
    try {
      if (needsInit) {
        needsInit = false;
        needsRedraw = false;
        await session?.dispose();
        session = undefined;
        const next = new WalkSession(viewport, walkSettings(settings), { requireWebGPU:false }, false);
        notice('Preparing rooms…'); await next.init();
        session = next;
        showTimeline(session);
        notice(initialError); initialError = '';
      } else if (needsRedraw && session) {
        needsRedraw = false;
        const previousPlan = session.plan;
        await session.tune(settings);
        if (previousPlan !== session.plan) { showTimeline(session); listRooms(); }
        await session.redraw();
      } else if (session) {
        const jumped = target !== undefined;
        const next = target ?? session.frame + 1; target = undefined;
        await session.seek(next, jumped);
        if (session.frame === session.plan.totalFrames) session.wrap();
      }
      if (session) showFrame(session);
      if (lastTick && now - lastTick < 1000) measuredFps += (1000 / (now - lastTick) - measuredFps) * .15;
      lastTick = now;
      due = Math.max(now, due) + 1000 / settings.fps - 1;
    } catch (error) {
      const failed = session;
      session = undefined;
      target = undefined;
      toggle(false);
      notice(String(error));
      await failed?.dispose().catch(cleanupError => console.error(cleanupError));
    }
    finally { busy = false; }
  }
  requestAnimationFrame(tick);
}
