/** What PM2 keeps running on the real server: pm2 start deploy/ecosystem.config.cjs */
const { join } = require('node:path')
const root = join(__dirname, '..')
const both = { interpreter: 'node', env: { NODE_ENV: 'production', REDIS_URL: 'redis://127.0.0.1:6379' }, time: true, exp_backoff_restart_delay: 200, treekill: false }

module.exports = {
  apps: [
    // The databases, the market and the chat server. run.mjs starts them in the right order and again when one ends.
    { ...both, name: 'backend', cwd: join(root, 'backend'), script: 'run.mjs', kill_timeout: 30_000 },
    { ...both, name: 'web', cwd: join(root, 'web-app'), script: 'serve.mjs', kill_timeout: 5_000, max_memory_restart: '250M' },
  ],
}
