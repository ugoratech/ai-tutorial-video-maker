import React from 'react';
import { Composition, registerRoot } from 'remotion';
import { Tutorial } from './Tutorial';
import { examplePlan } from '../shared/example';
import { defaultStyle, dimensions, totalFrames } from '../shared/types';
registerRoot(() => (
  <Composition
    id="Tutorial"
    component={Tutorial}
    width={1920}
    height={1080}
    fps={30}
    durationInFrames={720}
    defaultProps={{ plan: examplePlan, style: defaultStyle }}
    calculateMetadata={({ props }) => ({
      ...dimensions(props.style.format),
      fps: props.style.fps,
      durationInFrames: totalFrames(props.plan, props.style.fps),
    })}
  />
));
