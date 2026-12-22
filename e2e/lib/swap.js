// One origin (port 4106) whose deployment can be replaced, and a profile that lives across it.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer } = require('./server');
const { open } = require('./browser');

function deployment(port) {
  const base = `http://localhost:${port}`;
  let server;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rkk-swap-'));
  let session;
  const stop = async () => {
    await server?.stop();
    server = undefined;
  };
  return {
    base,
    stop,
    async deploy(directory) {
      await stop();
      server = await startServer(directory, port);
    },
    /** A cold start of the browser with the same profile. */
    async launch() {
      await session?.context.close();
      session = await open({ profile, base });
      return session;
    },
    async dispose() {
      await session?.context.close();
      await stop();
      fs.rmSync(profile, { recursive: true, force: true });
    },
  };
}

module.exports = { deployment };
