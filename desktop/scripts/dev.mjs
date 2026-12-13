import fs from 'fs';
import path from 'path';
import { createServer } from 'vite';
import { spawn } from 'child_process';
import * as esbuild from 'esbuild';
import electronPath from 'electron';
import { electronBuildOptions } from './electron-build-config.mjs';

function copyHelpers() {
  const destDir = path.resolve('dist-electron');
  if (!fs.existsSync(destDir)) {
    fs.mkdirSync(destDir, { recursive: true });
  }

  const voiceWorkerSrc = path.resolve('electron', 'voiceWorker.py');
  if (fs.existsSync(voiceWorkerSrc)) {
    fs.copyFileSync(voiceWorkerSrc, path.join(destDir, 'voiceWorker.py'));
  }

  const closerHelperSrc = path.resolve('electron', 'closeAppHelper.ps1');
  if (fs.existsSync(closerHelperSrc)) {
    fs.copyFileSync(closerHelperSrc, path.join(destDir, 'closeAppHelper.ps1'));
  }
}

async function startDev() {
  console.log('[Dev] Compiling Electron main and preload...');
  
  // Build electron using shared configuration
  await Promise.all(electronBuildOptions.map((opt) => esbuild.build(opt)));
  copyHelpers();

  console.log('[Dev] Starting Vite dev server...');
  const server = await createServer({
    configFile: './vite.config.ts',
    server: { port: 5173 },
  });

  await server.listen();
  const address = server.httpServer?.address();
  const port = typeof address === 'object' && address ? address.port : 5173;
  const devUrl = `http://localhost:${port}`;
  console.log(`[Dev] Vite dev server ready at ${devUrl}`);

  console.log('[Dev] Spawning Electron process...');
  const electronProcess = spawn(electronPath, ['.', '--dev'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: devUrl,
      NODE_ENV: 'development',
    },
  });

  electronProcess.on('close', async (code) => {
    console.log(`[Dev] Electron exited with code ${code}. Closing Vite server.`);
    await server.close();
    process.exit(code || 0);
  });
}

startDev().catch((err) => {
  console.error('[Dev] Failed to start:', err);
  process.exit(1);
});
