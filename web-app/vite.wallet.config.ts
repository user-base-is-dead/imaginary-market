import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { hoverForMouse } from './vite.hover.js'
import { walletProto } from './vite.walletProto.js'
import { lightWaves } from './vite.waves.js'

/** The wallet alone, as the Android app carries it. The app's own build runs this. */
export default defineConfig({
  plugins: [react(), lightWaves],
  css: { postcss: { plugins: [hoverForMouse] } },
  worker: { plugins: () => [walletProto()] },
  publicDir: false,
  build: { outDir: 'dist-wallet', rollupOptions: { input: 'android-wallet.html' } },
})
