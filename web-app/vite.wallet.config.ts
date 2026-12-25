import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { walletProto } from './vite.walletProto.js'

/** The wallet alone, as the Android app carries it. The app's own build runs this. */
export default defineConfig({
  plugins: [react()],
  worker: { plugins: () => [walletProto()] },
  publicDir: false,
  build: { outDir: 'dist-wallet', rollupOptions: { input: 'android-wallet.html' } },
})
