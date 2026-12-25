import { defineConfig } from 'vite';

// base './' - щоб сайт працював і локально, і за адресою nazyxxs.github.io/play-w-s/
export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 2500 },
});
