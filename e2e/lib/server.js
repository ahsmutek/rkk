// `next start` for one build directory. Only processes started here are stopped.
const { spawn } = require('child_process');
const net = require('net');
const path = require('path');

const isBusy = port =>
  new Promise(resolve => {
    const socket = net.connect(port, 'localhost');
    socket.once('connect', () => (socket.destroy(), resolve(true)));
    socket.once('error', () => resolve(false));
  });

async function startServer(directory, port) {
  if (await isBusy(port)) throw new Error(`Port ${port} is already in use`);
  const child = spawn(
    process.execPath,
    [
      path.join(directory, 'node_modules/next/dist/bin/next'),
      'start',
      '-p',
      String(port),
    ],
    { cwd: directory, stdio: 'ignore' },
  );
  const deadline = Date.now() + 30_000;
  while (!(await isBusy(port))) {
    if (child.exitCode !== null || Date.now() > deadline) {
      child.kill();
      throw new Error(`Server for ${directory} did not start`);
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return {
    stop: () =>
      new Promise(resolve => {
        if (child.exitCode !== null) return resolve();
        child.once('exit', () => resolve());
        child.kill();
      }),
  };
}

module.exports = { startServer };
