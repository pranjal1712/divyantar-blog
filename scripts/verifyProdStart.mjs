import {spawn} from 'node:child_process';
import net from 'node:net';

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForHealth(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (res.ok) {
        return await res.json();
      }
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw lastErr || new Error('Timed out waiting for /api/health');
}

async function main() {
  const port = await getFreePort();
  const child = spawn('npm', ['start'], {
    cwd: process.cwd(),
    detached: true,
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'production',
      DIVTARA_TEST_DB: 'memory',
      DISABLE_LEGACY_MIGRATION: 'true',
      GEMINI_API_KEY: '',
      ANTHROPIC_API_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  let exitedEarly = null;

  child.stdout.on('data', (chunk) => {
    stdout += String(chunk);
  });
  child.stderr.on('data', (chunk) => {
    stderr += String(chunk);
  });
  child.on('exit', (code, signal) => {
    exitedEarly = {code, signal};
  });

  try {
    const health = await waitForHealth(port, 15000);
    if (exitedEarly) {
      throw new Error(`Server exited early: ${JSON.stringify(exitedEarly)}\n${stderr}`);
    }
    if (!health || typeof health !== 'object') {
      throw new Error('Invalid /api/health JSON payload');
    }
    if (!health.storageMode || !health.databaseId || !health.migration) {
      throw new Error(`Missing required /api/health fields: ${JSON.stringify(health)}`);
    }
    console.log(
      JSON.stringify({
        ok: true,
        port,
        storageMode: health.storageMode,
        databaseId: health.databaseId,
        migrationStatus: health.migration.status,
        providerMode: health.aiModels?.providerMode ?? null,
        claudeActive: health.aiModels?.claudeActive ?? null,
        hasSigninLatency: Boolean(health.latency?.signin),
      })
    );
  } catch (err) {
    console.error('Production start check FAILED:', err instanceof Error ? err.message : String(err));
    if (stdout.trim()) console.error('--- stdout ---\n' + stdout.trim());
    if (stderr.trim()) console.error('--- stderr ---\n' + stderr.trim());
    process.exitCode = 1;
  } finally {
    try {
      if (child.pid) process.kill(-child.pid, 'SIGTERM');
    } catch {
      // ignore if already exited
    }
    await new Promise((r) => setTimeout(r, 250));
    try {
      if (child.pid) process.kill(-child.pid, 'SIGKILL');
    } catch {
      // ignore if already exited
    }
    process.exit(process.exitCode ?? 0);
  }
}

await main();
