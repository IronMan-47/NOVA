export const electronBuildOptions = [
  {
    entryPoints: ['electron/main.ts'],
    bundle: true,
    platform: 'node',
    target: 'node20',
    outfile: 'dist-electron/main.cjs',
    external: ['electron'],
    format: 'cjs',
    sourcemap: true,
  },
  {
    entryPoints: ['electron/preload.ts'],
    bundle: true,
    platform: 'node',
    target: 'node20',
    outfile: 'dist-electron/preload.cjs',
    external: ['electron'],
    format: 'cjs',
    sourcemap: true,
  },
];
