// Runs the sea server and the Vite dev server together.
import { spawn } from 'node:child_process';

const procs = [
  spawn('node', ['--env-file-if-exists=.env.local', '--watch', 'server/index.js'], { stdio: 'inherit', env: { ...process.env, PORT: '8080', DEV: '1' } }),
  spawn('npx', ['vite'], { stdio: 'inherit', shell: true }),
];
const stop = () => { for (const p of procs) p.kill(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
