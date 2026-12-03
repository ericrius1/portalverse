import React, { useLayoutEffect, useRef, useState } from 'react';
import { useCurrentFrame, useDelayRender } from 'remotion';
import type { WalkExportSettings } from '../packages/core/src/walk/walkSettings';

export type WalkProps = {
  settings: WalkExportSettings; totalFrames: number; totalDistance: number; viteOrigin: string; requireWebGPU: boolean;
  loadDelayMs?: number; stallFrame?: number; stallMs?: number;
};
export function WalkComposition(props: WalkProps) {
  const frame = useCurrentFrame();
  const { delayRender, continueRender, cancelRender } = useDelayRender();
  const iframe = useRef<HTMLIFrameElement>(null);
  const initialized = useRef(false);
  const requestFrame = useRef<(() => void) | null>(null);
  const [boot] = useState(() => delayRender('Initializing walk'));
  const bootReleased = useRef(false);
  const previousRoom = useRef('');
  const origin = props.viteOrigin;
  const { settings, totalFrames, totalDistance, requireWebGPU } = props;
  const query = new URLSearchParams({ capture: '1' });
  for (const key of ['loadDelayMs', 'stallFrame', 'stallMs'] as const) {
    if (props[key] !== undefined) query.set(key, String(props[key]));
  }
  useLayoutEffect(() => {
    function receive(event: MessageEvent) {
      if (event.origin !== origin || event.source !== iframe.current?.contentWindow) return;
      const msg = event.data;
      if (msg.type === 'walk:host') {
        initialized.current = false;
        iframe.current.contentWindow!.postMessage({ settings, requireWebGPU, request: 'init', type: 'walk:init',
          expectedTotalFrames: totalFrames, expectedTotalDistance: totalDistance }, origin);
      }
      if (msg.type === 'walk:error') cancelRender(new Error(msg.message));
      if (msg.type === 'walk:inited') {
        console.info('Walk capture backend', JSON.stringify(msg.backend));
        initialized.current = true;
        // Vite can reload its iframe during dependency optimization. Replay the
        // outstanding frame on the fresh engine before releasing the screenshot.
        requestFrame.current?.();
      }
    }
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [settings, totalFrames, totalDistance, requireWebGPU, origin, cancelRender]);

  useLayoutEffect(() => {
    const handle = delayRender(`Walking frame ${frame}`);
    if (!bootReleased.current) {
      continueRender(boot);
      bootReleased.current = true;
    }
    let pending = true;
    function release() {
      if (!pending) return;
      pending = false;
      continueRender(handle);
    }
    const request = `frame-${frame}`;
    const receive = (event: MessageEvent) => {
      if (event.source !== iframe.current?.contentWindow || event.origin !== origin ||
          event.data?.type !== 'walk:ready' || event.data.request !== request || event.data.frame !== frame) return;
      const pose = event.data.pose;
      if (previousRoom.current !== pose.room || frame === props.totalFrames - 1) {
        console.info('Walk capture pose', JSON.stringify(pose));
        previousRoom.current = pose.room;
      }
      release();
    };
    window.addEventListener('message', receive);
    requestFrame.current = () => iframe.current?.contentWindow?.postMessage({ type: 'walk:frame', request, frame }, origin);
    if (initialized.current) requestFrame.current();
    return () => {
      requestFrame.current = null;
      window.removeEventListener('message', receive);
      release();
    };
  }, [frame, origin, boot, delayRender, continueRender, props.totalFrames]);
  return <iframe ref={iframe} src={origin + '/labs/walk-export.html?' + query}
    style={{ position: 'absolute', inset: 0, border: 0, width: '100%', height: '100%' }} />;
}
