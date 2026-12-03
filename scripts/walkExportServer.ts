import type { Plugin } from 'vite';
import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { walkSettings } from '../packages/core/src/walk/walkSettings';
import { walkOutput } from './walkExportFiles';

export function isLocalRequest(remote: string | undefined, host: string | undefined, origin: string | undefined) {
  if (!remote || !['::1', '127.0.0.1', '::ffff:127.0.0.1'].includes(remote) || !host) return false;
  try {
    const server = new URL('http://' + host);
    return ['localhost', '127.0.0.1', '[::1]'].includes(server.hostname) &&
      (!origin || new URL(origin).host === server.host);
  } catch { return false; }
}
export function walkExportServer(): Plugin {
  return { name: 'walk-export', apply: 'serve', configureServer(server) {
    let active: ChildProcess | undefined;
    let starting = false;
    let state = { status: 'idle', frame: 0, totalFrames: 0, percent: 0, outputFile: '', error: '' };
    server.httpServer?.once('close', () => active?.kill('SIGTERM'));
    server.middlewares.use('/__walk-export', async (req, res) => {
      const send = (code: number, data: unknown) => {
        res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(data));
      };
      if (!isLocalRequest(req.socket.remoteAddress, req.headers.host, req.headers.origin)) return send(403, { error: 'Use localhost to control exports' });
      if (req.method === 'GET' && req.url === '/status') return send(200, state);
      if (req.method === 'POST' && req.url === '/cancel') {
        if (active) { state.status = 'cancelling'; active.kill('SIGTERM'); }
        return send(200, state);
      }
      if (req.method !== 'POST' || req.url !== '/start') return send(404, {});
      if (!req.headers['content-type']?.startsWith('application/json')) return send(415, { error: 'Expected JSON' });
      if (active || starting) return send(409, { error: 'A render is already running' });
      starting = true;
      try {
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 32768) return send(413, { error: 'Settings too large' });
        }
        const settings = walkSettings(JSON.parse(body));
        const root = server.config.root;
        await walkOutput(root, settings.outputFile);
        const address = server.httpServer?.address();
        if (!address || typeof address === 'string') throw new Error('Missing Vite port');
        const host = address.address === '::1' ? '[::1]' : '127.0.0.1';
        const child = spawn(process.execPath, ['--import', 'tsx', join(root, 'scripts/render-walk-video.ts'),
          '--vite-url', `http://${host}:${address.port}`, '--settings', JSON.stringify(settings), '--json-progress'],
        { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
        active = child;
        state = { status: 'running', frame: 0, totalFrames: 0, percent: 0, outputFile: settings.outputFile, error: '' };
        let diagnostic = '';
        child.stderr.on('data', data => { diagnostic = (diagnostic + data).slice(-4000); });
        createInterface({ input: child.stdout }).on('line', line => {
          if (!line.startsWith('{')) return;
          try {
            const { frame, totalFrames, percent, outputFile } = JSON.parse(line);
            if (Number.isInteger(frame) && Number.isInteger(totalFrames) && frame >= 0 && frame <= totalFrames &&
                Number.isInteger(percent) && percent >= 0 && percent <= 100) {
              state.frame = frame;
              state.totalFrames = totalFrames;
              state.percent = percent;
            }
            if (typeof outputFile === 'string') state.outputFile = outputFile;
          } catch { /* Non-progress renderer output. */ }
        });
        child.on('error', err => { diagnostic = err.message; });
        // Node also emits close after a failed spawn. A failed kill leaves the child active.
        child.once('close', code => {
          state.status = state.status === 'cancelling' ? 'cancelled' : code === 0 ? 'done' : 'error';
          if (state.status === 'error') state.error = diagnostic || 'Renderer exited with code ' + code;
          active = undefined;
        });
        send(202, state);
      } catch (error) { send(400, { error: String(error) }); }
      finally { starting = false; }
    });
  } };
}
