/** Restarts local services without terminating SSH port forwards. */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import net from 'node:net';
import cp from 'node:child_process';

const IS_WIN = process.platform === 'win32';
const PIWEB_BIN = IS_WIN ? 'pi-web.cmd' : 'pi-web';
const NPM_BIN = IS_WIN ? 'npm.cmd' : 'npm';
const PIWEB_TOKEN = /([/\\\s]|^)pi-web(\.cmd|\.js)?(\s|$)/;
const DEFAULT_PIWEB_PORT = 30141;

export function isLocalWebUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ''));
    const h = u.hostname.toLowerCase();
    return (
      h === '127.0.0.1' ||
      h === 'localhost' ||
      h === '::1' ||
      h === '[::1]' ||
      h === '0.0.0.0' ||
      h.endsWith('.local')
    );
  } catch {
    return false;
  }
}

export function extractPortFromUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ''));
    if (u.port) {
      const p = Number(u.port);
      if (Number.isInteger(p) && p > 0 && p <= 65535) return p;
    }
    return u.protocol === 'https:' ? 443 : 80;
  } catch {
    return 0;
  }
}

export function classifyPiWebCommand(cmd, parentCmd) {
  const c = String(cmd || '').replace(/["']/g, '');
  const p = String(parentCmd || '').replace(/["']/g, '');
  if (/\bnext dev\b/.test(c) || /\bnext dev\b/.test(p)) return 'dev';
  if (/next-server/.test(c) && (PIWEB_TOKEN.test(p) || /\bnext start\b/.test(p))) return 'piweb';
  if (PIWEB_TOKEN.test(c) || /\bnext start\b/.test(c)) return 'piweb';
  return 'other';
}

export function isSshTunnelCommand(cmd, parentCmd) {
  const check = (s) => /(^|[/\\\s])(ssh|autossh)(\.exe)?(\s|$)/i.test(String(s || '').replace(/["']/g, ''));
  return check(cmd) || check(parentCmd);
}

/**
 * Distinguish a short-lived restart/control command (script, service manager, chained command)
 * from a long-running foreground server launch command (e.g., `node server.js`, `pi-web --no-open`).
 */
export function isControlCommand(cmd) {
  const s = String(cmd || '').trim();
  if (!s) return true;
  if (/(\.sh|\.bash|\.zsh|\.bat|\.cmd|\.ps1)(\s|$)/i.test(s)) return true;
  if (/(^|\s)(nohup|launchctl|systemctl|service|pm2|supervisorctl|docker|podman|brew\s+services|pkill|killall|kill|taskkill)\b/i.test(s)) return true;
  if (/\b(restart|reload|stop)\b/i.test(s)) return true;
  if (/(&&|\|\||[;|]|&\s*$|\bstart\s+\/b\b)/i.test(s)) return true;
  return false;
}

function buildExecEnv() {
  if (IS_WIN) return { ...process.env };
  const basePath = process.env.PATH || '/usr/bin:/bin:/usr/sbin:/sbin';
  const extras = ['/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local', 'bin')];
  const parts = basePath.split(':').filter(Boolean);
  for (const dir of extras) {
    if (!parts.includes(dir)) parts.push(dir);
  }
  return { ...process.env, PATH: parts.join(':') };
}

function quoteWinCmd(cmd) {
  const s = String(cmd || '');
  if (!s) return s;
  if (s.startsWith('"') && s.endsWith('"')) return s;
  return /[\s&()<>^|!]/.test(s) ? `"${s}"` : s;
}

function runCommand(cmd, args, { timeoutMs = 12000, shell = IS_WIN } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = cp.spawn(shell ? quoteWinCmd(cmd) : cmd, args, {
        shell,
        windowsHide: true,
        env: buildExecEnv(),
      });
    } catch (err) {
      return resolve({ code: -1, stdout: '', stderr: String(err?.message || err) });
    }
    let stdout = '';
    let stderr = '';
    let done = false;
    let exitDrainTimer = null;
    const finish = (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (exitDrainTimer) clearTimeout(exitDrainTimer);
      resolve({ code, stdout, stderr });
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      finish(-1);
    }, timeoutMs);
    timer.unref?.();
    child.on('error', (err) => {
      stderr += String(err?.message || err);
      finish(-1);
    });
    // Resolve shortly after `exit` even if a detached grandchild inherited stdout/stderr pipes
    child.on('exit', (code) => {
      if (done) return;
      exitDrainTimer = setTimeout(() => finish(code ?? -1), 150);
      exitDrainTimer.unref?.();
    });
    child.on('close', (code) => finish(code ?? -1));
    child.stdout?.on('data', (d) => { stdout += d; });
    child.stderr?.on('data', (d) => { stderr += d; });
  });
}

function isPortOpen(host, port, timeoutMs = 300) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const done = (open) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch { /* ignore */ }
      resolve(open);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

async function waitPortFree(port, timeoutMs = 4000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (!(await isPortOpen('127.0.0.1', port, 250))) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

async function waitHttpReady(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        signal: AbortSignal.timeout(1200),
      });
      if (res.status >= 200 && res.status < 500) return true;
    } catch {
      // keep polling until ready
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  return false;
}

async function isPiWebOnPort(port, timeoutMs = 1500) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/sessions`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = await res.json().catch(() => null);
    return Boolean(res.ok && body && Array.isArray(body.runningSessionIds));
  } catch {
    return false;
  }
}

async function verifyPiWebBin(bin) {
  const r = await runCommand(bin, ['--help'], { timeoutMs: 8000 });
  return r.code === 0 && /Usage: pi-web/.test(r.stdout || '');
}

let cachedPiWebBin = undefined;
async function resolvePiWebBin() {
  if (cachedPiWebBin !== undefined) return cachedPiWebBin;
  if (await verifyPiWebBin(PIWEB_BIN)) {
    cachedPiWebBin = PIWEB_BIN;
    return cachedPiWebBin;
  }
  const home = os.homedir();
  const candidates = IS_WIN
    ? [
        path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'npm', 'pi-web.cmd'),
        path.join(process.env.ProgramFiles || 'C:\\Program Files', 'nodejs', 'pi-web.cmd'),
      ]
    : [
        '/opt/homebrew/bin/pi-web',
        '/usr/local/bin/pi-web',
        path.join(home, '.local', 'bin', 'pi-web'),
      ];
  for (const p of candidates) {
    if (!fs.existsSync(p)) continue;
    if (await verifyPiWebBin(p)) {
      cachedPiWebBin = p;
      return cachedPiWebBin;
    }
  }
  const pr = await runCommand(NPM_BIN, ['prefix', '-g'], { timeoutMs: 12000 });
  const prefix = String(pr.stdout || '').trim().split('\n')[0]?.trim() || '';
  if (pr.code === 0 && prefix) {
    const npmCandidates = IS_WIN
      ? [path.join(prefix, 'pi-web.cmd'), path.join(prefix, 'bin', 'pi-web.cmd')]
      : [path.join(prefix, 'bin', 'pi-web')];
    for (const p of npmCandidates) {
      if (fs.existsSync(p) && (await verifyPiWebBin(p))) {
        cachedPiWebBin = p;
        return cachedPiWebBin;
      }
    }
  }
  cachedPiWebBin = null;
  return null;
}

async function listListenersOnPort(port) {
  if (IS_WIN) {
    const r = cp.spawnSync('netstat', ['-ano'], { encoding: 'utf8', windowsHide: true });
    if (r.status !== 0 || !r.stdout) return [];
    const pids = new Set();
    const re = new RegExp(`:(${port})\\s+.*LISTENING\\s+(\\d+)`, 'i');
    for (const line of r.stdout.split('\n')) {
      const m = line.match(re);
      if (m) pids.add(Number(m[2]));
    }
    const out = [];
    for (const pid of pids) {
      const ps = await runCommand(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          `$p = Get-CimInstance Win32_Process -Filter "ProcessId=${pid}"; if ($p) { $pp = Get-CimInstance Win32_Process -Filter "ProcessId=$($p.ParentProcessId)"; @{ command = $p.CommandLine; parentPid = $p.ParentProcessId; parentCommand = $pp.CommandLine } | ConvertTo-Json -Compress }`,
        ],
        { timeoutMs: 6000, shell: false }
      );
      let parsed = null;
      try { parsed = JSON.parse(String(ps.stdout || '').trim()); } catch { /* ignore */ }
      out.push({
        pid,
        parentPid: Number(parsed?.parentPid) || 0,
        command: String(parsed?.command || ''),
        parentCommand: String(parsed?.parentCommand || ''),
      });
    }
    return out;
  }

  const r = cp.spawnSync('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' });
  if (r.status !== 0 || !r.stdout) return [];
  const out = [];
  for (const pidText of r.stdout.trim().split('\n')) {
    const pid = Number(pidText.trim());
    if (!pid) continue;
    const cmd = String(cp.spawnSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).stdout || '').trim();
    const ppidRaw = String(cp.spawnSync('ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8' }).stdout || '').trim();
    const ppid = Number(ppidRaw);
    let parentCommand = '';
    if (ppid > 1) {
      parentCommand = String(cp.spawnSync('ps', ['-o', 'command=', '-p', String(ppid)], { encoding: 'utf8' }).stdout || '').trim();
    }
    out.push({ pid, parentPid: ppid > 1 ? ppid : 0, command: cmd, parentCommand });
  }
  return out;
}

function killPids(pids) {
  const killed = [];
  const seen = new Set();
  for (const pid of pids) {
    if (!pid || pid <= 1 || seen.has(pid)) continue;
    seen.add(pid);
    try {
      if (IS_WIN) {
        cp.spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
      } else {
        process.kill(pid, 'SIGTERM');
      }
      killed.push(pid);
    } catch {
      // already exited
    }
  }
  return killed;
}

export function createLocalServiceManager(opts = {}) {
  const dshHome = opts.dshHome || process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
  const log = opts.log || console;
  const inflight = new Set();

  async function spawnPiWeb(port, appLabel = '本地服务') {
    const bin = await resolvePiWebBin();
    if (!bin) return { ok: false, message: `未找到「${appLabel}」对应的本地服务启动程序，可在应用设置中填写自定义重启命令` };

    const logDir = path.join(dshHome, 'dockbar');
    fs.mkdirSync(logDir, { recursive: true });
    const logPath = path.join(logDir, 'local-service.log');

    return new Promise((resolve) => {
      let logFd = null;
      let child = null;
      try {
        logFd = fs.openSync(logPath, 'a');
        child = cp.spawn(IS_WIN ? quoteWinCmd(bin) : bin, ['--port', String(port), '--no-open'], {
          shell: IS_WIN,
          detached: !IS_WIN,
          windowsHide: true,
          stdio: ['ignore', logFd, logFd],
          env: buildExecEnv(),
        });
        fs.closeSync(logFd);
        logFd = null;
      } catch (err) {
        if (logFd !== null) {
          try { fs.closeSync(logFd); } catch { /* ignore */ }
        }
        return resolve({ ok: false, message: `拉起「${appLabel}」失败：${err?.message || err}` });
      }
      child.once('error', (err) => {
        resolve({ ok: false, message: `拉起「${appLabel}」失败：${err?.message || err}` });
      });
      child.once('spawn', () => {
        if (!IS_WIN) child.unref();
        log.log?.(`[dsh-dockbar] spawned local service --port ${port} (pid ${child.pid}, log: ${logPath})`);
        resolve({ ok: true, pid: child.pid });
      });
    });
  }

  async function stopPiWebOnPort(port, listeners) {
    const bin = await resolvePiWebBin();
    if (bin) {
      await runCommand(bin, ['stop', '--port', String(port)], { timeoutMs: 6000 });
      if (await waitPortFree(port, 3500)) return true;
    }
    const targets = [];
    for (const l of listeners) {
      targets.push(l.pid);
      if (l.parentPid && PIWEB_TOKEN.test(String(l.parentCommand || '').replace(/["']/g, ''))) {
        targets.push(l.parentPid);
      }
    }
    killPids(targets);
    return waitPortFree(port, 4000);
  }

  async function restartPiWeb(app) {
    const appLabel = app?.name || '本地服务';
    const port = extractPortFromUrl(app.url) || DEFAULT_PIWEB_PORT;
    const listeners = await listListenersOnPort(port);

    if (listeners.length > 0) {
      let sawPiweb = false;
      for (const l of listeners) {
        const cls = classifyPiWebCommand(l.command, l.parentCommand);
        if (cls === 'dev') {
          return {
            ok: false,
            message: `当前「${appLabel}」运行在开发模式（dev），为防中断调试已取消自动重启，请在原终端操作`,
          };
        }
        if (cls === 'piweb') sawPiweb = true;
      }
      if (!sawPiweb) {
        return {
          ok: false,
          message: `端口 ${port} 的监听进程不是本机托管服务（可能是端口转发或其它服务），已取消重启`,
        };
      }
      await stopPiWebOnPort(port, listeners);
    }

    if (await isPortOpen('127.0.0.1', port, 300)) {
      return { ok: false, message: `端口 ${port} 仍被占用，请稍后重试` };
    }

    const spawned = await spawnPiWeb(port, appLabel);
    if (!spawned.ok) return spawned;

    const ready = await waitHttpReady(`http://127.0.0.1:${port}/`, 15000);
    if (!ready) {
      return { ok: false, message: `${appLabel} 启动超时，请查看 ~/.dsh/dockbar/local-service.log` };
    }
    return { ok: true, message: `${appLabel} 已重启就绪（:${port}）`, url: `http://127.0.0.1:${port}/` };
  }

  async function spawnDetachedForegroundCmd(app, cmd) {
    const appLabel = app?.name || '本地服务';
    const port = extractPortFromUrl(app.url);
    if (port > 0) {
      const listeners = await listListenersOnPort(port);
      if (listeners.length > 0) {
        for (const l of listeners) {
          if (isSshTunnelCommand(l.command, l.parentCommand)) {
            return { ok: false, message: `端口 ${port} 正在被 SSH 隧道占用，已取消自动重启` };
          }
          if (classifyPiWebCommand(l.command, l.parentCommand) === 'dev') {
            return {
              ok: false,
              message: `当前「${appLabel}」运行在开发模式（dev），为防中断调试已取消自动重启，请在原终端操作`,
            };
          }
        }
        const hasPiweb = listeners.some((l) => classifyPiWebCommand(l.command, l.parentCommand) === 'piweb');
        if (hasPiweb) {
          await stopPiWebOnPort(port, listeners);
        } else {
          const targets = listeners.map((l) => l.pid);
          killPids(targets);
          await waitPortFree(port, 4500);
        }
      }
      if (await isPortOpen('127.0.0.1', port, 300)) {
        return { ok: false, message: `端口 ${port} 仍被占用，请先停止原进程或改用完整重启脚本` };
      }
    }

    const logDir = path.join(dshHome, 'dockbar');
    fs.mkdirSync(logDir, { recursive: true });
    const logPath = path.join(logDir, 'local-service.log');

    let earlyExit = null;
    const spawned = await new Promise((resolve) => {
      let logFd = null;
      let child = null;
      try {
        logFd = fs.openSync(logPath, 'a');
        child = cp.spawn(
          IS_WIN ? 'cmd.exe' : '/bin/sh',
          IS_WIN ? ['/c', cmd] : ['-lc', cmd],
          {
            shell: false,
            detached: !IS_WIN,
            windowsHide: true,
            stdio: ['ignore', logFd, logFd],
            env: buildExecEnv(),
          },
        );
        fs.closeSync(logFd);
        logFd = null;
      } catch (err) {
        if (logFd !== null) {
          try { fs.closeSync(logFd); } catch { /* ignore */ }
        }
        return resolve({ ok: false, message: `启动「${appLabel}」失败：${err?.message || err}` });
      }
      child.once('error', (err) => {
        earlyExit = { code: -1, message: String(err?.message || err) };
        resolve({ ok: false, message: `启动「${appLabel}」失败：${err?.message || err}` });
      });
      child.once('exit', (code) => {
        if (code !== 0) earlyExit = { code: code ?? -1 };
      });
      child.once('spawn', () => {
        if (!IS_WIN) child.unref();
        log.log?.(`[dsh-dockbar] spawned detached local app "${appLabel}" (pid ${child.pid}, log: ${logPath})`);
        resolve({ ok: true, pid: child.pid });
      });
    });

    if (!spawned.ok) return spawned;

    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      if (earlyExit) {
        return {
          ok: false,
          message: `「${appLabel}」启动进程异常退出（退出码 ${earlyExit.code}），请查看 ~/.dsh/dockbar/local-service.log`,
        };
      }
      try {
        const res = await fetch(app.url, { method: 'GET', signal: AbortSignal.timeout(1200) });
        if (res.status >= 200 && res.status < 500) {
          return {
            ok: true,
            message: port > 0 ? `${appLabel} 已重启就绪（:${port}）` : `${appLabel} 已重启就绪`,
          };
        }
      } catch {
        // keep polling
      }
      await new Promise((r) => setTimeout(r, 350));
    }

    return { ok: false, message: `${appLabel} 启动超时，请查看 ~/.dsh/dockbar/local-service.log` };
  }

  async function restartCustomCommand(app) {
    const cmd = String(app.restartCmd || '').trim();
    if (!cmd) {
      return {
        ok: false,
        code: 'missing-cmd',
        message: '该本地应用尚未配置重启命令，可在应用设置中填写重启脚本或命令',
      };
    }

    // Long-running foreground launch command (e.g. `node server.js`, `pi-web --no-open`):
    // stop previous listener safely and spawn detached so it survives workbench restarts.
    if (!isControlCommand(cmd)) {
      return spawnDetachedForegroundCmd(app, cmd);
    }

    const logDir = path.join(dshHome, 'dockbar');
    fs.mkdirSync(logDir, { recursive: true });
    const r = await runCommand(IS_WIN ? 'cmd.exe' : '/bin/sh', IS_WIN ? ['/c', cmd] : ['-lc', cmd], {
      timeoutMs: 25000,
      shell: false,
    });
    if (r.code !== 0) {
      const detail = (r.stderr || r.stdout || '').trim().slice(0, 180);
      return { ok: false, message: detail ? `重启命令执行失败：${detail}` : `重启命令退出码 ${r.code}` };
    }
    const ready = await waitHttpReady(app.url, 12000);
    if (!ready) {
      return { ok: false, message: `${app.name} 重启脚本已执行，但端口尚未就绪` };
    }
    return { ok: true, message: `${app.name} 已重启` };
  }

  async function restartApp(app) {
    if (!app || !app.url) return { ok: false, message: '无效的应用配置' };
    if (!isLocalWebUrl(app.url)) {
      return { ok: false, message: '仅本地 Web 服务支持重启' };
    }
    if (inflight.has(app.id)) {
      return { ok: false, message: '正在重启中，请稍候…' };
    }
    inflight.add(app.id);
    try {
      // Explicit user command always wins
      if (String(app.restartCmd || '').trim()) {
        return await restartCustomCommand(app);
      }
      // Built-in pi-web detection (by kind or live HTTP fingerprint)
      const port = extractPortFromUrl(app.url);
      if (app.kind === 'piweb' || (port > 0 && (await isPiWebOnPort(port, 1000)))) {
        return await restartPiWeb(app);
      }
      return {
        ok: false,
        code: 'missing-cmd',
        message: '请在应用设置中填写「重启命令」后再执行重启',
      };
    } finally {
      inflight.delete(app.id);
    }
  }

  return {
    isLocalWebUrl,
    restartApp,
  };
}
