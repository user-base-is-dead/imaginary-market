import type { Plugin } from 'vite'
/** Keeps the wallet's signing code from looking for Node's "require" in the browser. */
export function walletProto(): Plugin
