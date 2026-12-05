import { spawn } from 'node:child_process';

const processes = [
  spawn('npm', ['run', 'dev:server'], { stdio: 'inherit', shell: false }),
  spawn('npm', ['run', 'dev:client'], { stdio: 'inherit', shell: false }),
];

let exiting = false;
function shutdown(signal) {
  if (exiting) return;
  exiting = true;
  for (const child of processes) {
    if (!child.killed) {
      child.kill(signal);
    }
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

for (const child of processes) {
  child.on('exit', (code) => {
    if (!exiting) {
      shutdown('SIGTERM');
      process.exit(code ?? 0);
    }
  });
}
