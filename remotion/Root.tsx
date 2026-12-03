import React from 'react';
import { Composition } from 'remotion';
import { WalkComposition, type WalkProps } from './WalkComposition';
import { defaults } from '../packages/core/src/walk/walkSettings';

const initial: WalkProps = { settings: defaults, totalFrames: 1, totalDistance: 0, viteOrigin: '', requireWebGPU: true };
export function Root() {
  return <Composition id="WalkLoop" component={WalkComposition} durationInFrames={1} width={1920} height={1080}
    fps={30} defaultProps={initial} calculateMetadata={({ props }) => ({
      width: props.settings.width, height: props.settings.height, fps: props.settings.fps, durationInFrames: props.totalFrames,
    })} />;
}
