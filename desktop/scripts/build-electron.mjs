import * as esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';
import { electronBuildOptions } from './electron-build-config.mjs';

const isWatch = process.argv.includes('--watch');

function copyHelpers() {
  const destDir = path.resolve('dist-electron');
  if (!fs.existsSync(destDir)) {
    fs.mkdirSync(destDir, { recursive: true });
  }

  const voiceWorkerSrc = path.resolve('electron', 'voiceWorker.py');
  if (fs.existsSync(voiceWorkerSrc)) {
    fs.copyFileSync(voiceWorkerSrc, path.join(destDir, 'voiceWorker.py'));
    console.log('[build] Copied voiceWorker.py to dist-electron');
  }

  const closerHelperSrc = path.resolve('electron', 'closeAppHelper.ps1');
  if (fs.existsSync(closerHelperSrc)) {
    fs.copyFileSync(closerHelperSrc, path.join(destDir, 'closeAppHelper.ps1'));
    console.log('[build] Copied closeAppHelper.ps1 to dist-electron');
  }

  const shortcutHelperSrc = path.resolve('electron', 'resolveShortcutHelper.ps1');
  if (fs.existsSync(shortcutHelperSrc)) {
    fs.copyFileSync(shortcutHelperSrc, path.join(destDir, 'resolveShortcutHelper.ps1'));
    console.log('[build] Copied resolveShortcutHelper.ps1 to dist-electron');
  }

  const scanHelperSrc = path.resolve('electron', 'scanAppsHelper.ps1');
  if (fs.existsSync(scanHelperSrc)) {
    fs.copyFileSync(scanHelperSrc, path.join(destDir, 'scanAppsHelper.ps1'));
    console.log('[build] Copied scanAppsHelper.ps1 to dist-electron');
  }

  const activeWindowHelperSrc = path.resolve('electron', 'activeWindowHelper.ps1');
  if (fs.existsSync(activeWindowHelperSrc)) {
    fs.copyFileSync(activeWindowHelperSrc, path.join(destDir, 'activeWindowHelper.ps1'));
    console.log('[build] Copied activeWindowHelper.ps1 to dist-electron');
  }

  const ocrHelperSrc = path.resolve('electron', 'ocrHelper.ps1');
  if (fs.existsSync(ocrHelperSrc)) {
    fs.copyFileSync(ocrHelperSrc, path.join(destDir, 'ocrHelper.ps1'));
    console.log('[build] Copied ocrHelper.ps1 to dist-electron');
  }

  const iconSrc = path.resolve('build', 'icon.ico');
  if (fs.existsSync(iconSrc)) {
    fs.copyFileSync(iconSrc, path.join(destDir, 'icon.ico'));
    console.log('[build] Copied icon.ico to dist-electron');
  }
}

async function run() {
  if (isWatch) {
    copyHelpers();
    const contexts = await Promise.all(electronBuildOptions.map((opt) => esbuild.context(opt)));
    await Promise.all(contexts.map((ctx) => ctx.watch()));
    console.log('[esbuild] Watching electron main and preload...');
  } else {
    await Promise.all(electronBuildOptions.map((opt) => esbuild.build(opt)));
    copyHelpers();
    console.log('[esbuild] Electron main & preload built successfully.');
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
