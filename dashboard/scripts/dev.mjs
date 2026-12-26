// Lance le backend (4000) et Vite (5173) ensemble.
import { spawn } from 'node:child_process'
const children = [['node_modules/tsx/dist/cli.mjs', 'watch', 'server/index.ts'], ['node_modules/vite/bin/vite.js']]
  .map((args) => spawn(process.execPath, args, { stdio: 'inherit' }))
const stop = () => { children.forEach((c) => c.kill()); process.exit() }
children.forEach((c) => c.on('exit', stop))
process.on('SIGINT', stop)
