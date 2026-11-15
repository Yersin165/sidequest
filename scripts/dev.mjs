import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const python = process.env.PYTHON || 'python3';
const api = spawn(python, ['server.py'], { cwd: root, stdio: 'inherit' });
const web = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1'], { cwd: root, stdio: 'inherit' });
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  api.kill('SIGTERM');
  web.kill('SIGTERM');
  process.exitCode = code;
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
api.on('error', (error) => { console.error(`Could not start the database server: ${error.message}`); stop(1); });
web.on('error', (error) => { console.error(`Could not start the website: ${error.message}`); stop(1); });
api.on('exit', (code) => { if (!stopping && code !== 0) { console.error('The database server stopped.'); stop(code || 1); } });
web.on('exit', (code) => { if (!stopping && code !== 0) { console.error('The website server stopped.'); stop(code || 1); } });
