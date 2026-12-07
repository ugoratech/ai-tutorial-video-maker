import { bundle } from '@remotion/bundler';
import path from 'node:path';
await bundle({
  entryPoint: path.resolve('src/video/index.tsx'),
  outDir: path.resolve('dist/video'),
});
console.log('Remotion composition bundled.');
