/** Uses platform-specific definitions of reclaimable memory and free space. */
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import cp from 'node:child_process';

const GIB = 1024 ** 3;
const GB_SI = 1000 ** 3;

function execFileText(file, args, timeoutMs = 1800) {
  return new Promise((resolve) => {
    cp.execFile(
      file,
      args,
      { timeout: timeoutMs, maxBuffer: 512 * 1024, windowsHide: true },
      (err, stdout) => {
        if (err) return resolve(null);
        resolve(String(stdout || ''));
      },
    );
  });
}

/**
 * Parse macOS `vm_stat` output using the Activity Monitor "Memory Used" formula:
 *   App Memory  = max(0, Anonymous pages - Pages purgeable) * pageSize
 *   Wired       = Pages wired down * pageSize
 *   Compressed  = Pages occupied by compressor * pageSize
 *   Used        = App + Wired + Compressed
 */
export function parseDarwinVmStat(text, totalBytes) {
  const src = String(text || '');
  const total = Number(totalBytes);
  if (!src || !Number.isFinite(total) || total <= 0) return null;

  const pageMatch = src.match(/page size of\s+(\d+)\s+bytes/i);
  const pageSize = pageMatch ? Number(pageMatch[1]) : 4096;
  if (!Number.isFinite(pageSize) || pageSize <= 0) return null;

  const pages = {};
  for (const line of src.split(/\r?\n/)) {
    const m = line.match(/^([^:]+):\s+(\d+)\.?/);
    if (m) pages[m[1].trim().toLowerCase()] = Number(m[2]);
  }

  const anon = pages['anonymous pages'];
  const wired = pages['pages wired down'];
  const compressor = pages['pages occupied by compressor'];
  const purgeable = pages['pages purgeable'] ?? 0;
  const fileBacked = pages['file-backed pages'] ?? 0;

  // Modern macOS (10.9+) always exposes anonymous + wired + compressor pages
  if (Number.isFinite(anon) && Number.isFinite(wired) && Number.isFinite(compressor)) {
    const appBytes = Math.max(0, anon - purgeable) * pageSize;
    const wiredBytes = Math.max(0, wired) * pageSize;
    const compressedBytes = Math.max(0, compressor) * pageSize;
    const cachedBytes = Math.max(0, fileBacked) * pageSize;
    const usedBytes = Math.min(total, appBytes + wiredBytes + compressedBytes);
    const availBytes = Math.max(0, total - usedBytes);
    const pct = Math.max(0, Math.min(100, Math.round((usedBytes / total) * 100)));
    return {
      totalBytes: total,
      usedBytes,
      availBytes,
      pct,
      breakdown: { appBytes, wiredBytes, compressedBytes, cachedBytes },
    };
  }

  // Fallback for very old macOS without "Anonymous pages"
  const active = pages['pages active'];
  if (Number.isFinite(active) && Number.isFinite(wired)) {
    const usedBytes = Math.min(total, (active + wired + (compressor || 0)) * pageSize);
    const availBytes = Math.max(0, total - usedBytes);
    const pct = Math.max(0, Math.min(100, Math.round((usedBytes / total) * 100)));
    return { totalBytes: total, usedBytes, availBytes, pct, breakdown: null };
  }

  return null;
}

/**
 * Parse Linux `/proc/meminfo` text (values in KiB).
 * Uses `MemAvailable` when present (Linux 3.14+), else falls back to
 * `MemFree + Buffers + Cached + SReclaimable - Shmem`.
 */
export function parseLinuxMemInfo(text) {
  const src = String(text || '');
  if (!src) return null;
  const kb = {};
  for (const line of src.split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9_()]+):\s+(\d+)\s*kB/i);
    if (m) kb[m[1]] = Number(m[2]);
  }
  const totalKb = kb.MemTotal;
  if (!Number.isFinite(totalKb) || totalKb <= 0) return null;

  let availKb;
  if (Number.isFinite(kb.MemAvailable)) {
    availKb = kb.MemAvailable;
  } else if (Number.isFinite(kb.MemFree)) {
    availKb =
      kb.MemFree +
      (kb.Buffers || 0) +
      (kb.Cached || 0) +
      (kb.SReclaimable || 0) -
      (kb.Shmem || 0);
  } else {
    return null;
  }

  const totalBytes = totalKb * 1024;
  const availBytes = Math.max(0, Math.min(totalBytes, availKb * 1024));
  const usedBytes = Math.max(0, totalBytes - availBytes);
  const pct = Math.max(0, Math.min(100, Math.round((usedBytes / totalBytes) * 100)));
  return { totalBytes, usedBytes, availBytes, pct, breakdown: null };
}

/**
 * Format storage size concisely for the compact bottom bar pill.
 * Uses SI GB (`1000^3`) on macOS to match Finder/System Settings, and binary GiB (`1024^3`)
 * on Windows/Linux to match Explorer/`df -h`.
 */
export function formatStorageShort(bytes, { platform = process.platform } = {}) {
  const b = Number(bytes);
  if (!Number.isFinite(b) || b < 0) return '--';
  const base = platform === 'darwin' ? 1000 : 1024;
  const gb = b / (base ** 3);
  if (gb >= base) {
    const tb = gb / base;
    return `${tb >= 10 ? Math.round(tb) : tb.toFixed(1)}T`;
  }
  if (gb >= 10) return `${Math.round(gb)}G`;
  if (gb >= 0.1) return `${gb.toFixed(1)}G`;
  const mb = b / (base ** 2);
  return `${Math.max(0, Math.round(mb))}M`;
}

export function formatStorageDetailGB(bytes, { platform = process.platform } = {}) {
  const b = Number(bytes);
  if (!Number.isFinite(b) || b < 0) return '--';
  const unit = platform === 'darwin' ? GB_SI : GIB;
  const gb = b / unit;
  return gb >= 100 ? gb.toFixed(0) : gb.toFixed(1);
}

export function formatMemoryGB(bytes) {
  const b = Number(bytes);
  if (!Number.isFinite(b) || b < 0) return '--';
  const gb = b / GIB;
  return gb >= 100 ? gb.toFixed(0) : gb.toFixed(1);
}

export function resolveDiskTargetPath({ platform = process.platform, homedir = os.homedir(), existsSync = fs.existsSync } = {}) {
  if (platform === 'darwin') {
    if (existsSync('/System/Volumes/Data')) return '/System/Volumes/Data';
    return homedir || '/';
  }
  if (platform === 'win32') {
    try {
      const root = path.win32.parse(homedir || 'C:\\').root;
      return root || 'C:\\';
    } catch {
      return 'C:\\';
    }
  }
  return homedir || '/';
}

async function readMemoryMetrics({ platform = process.platform } = {}) {
  const total = os.totalmem();
  if (!Number.isFinite(total) || total <= 0) return null;

  if (platform === 'darwin') {
    const vmOut = await execFileText('/usr/bin/vm_stat', [], 1500);
    const parsed = parseDarwinVmStat(vmOut, total);
    if (parsed) return parsed;
  } else if (platform === 'linux') {
    try {
      const meminfo = await fs.promises.readFile('/proc/meminfo', 'utf8');
      const parsed = parseLinuxMemInfo(meminfo);
      if (parsed) return parsed;
    } catch {
      // fall back to os.freemem()
    }
  }

  // Windows `os.freemem()` calls GlobalMemoryStatusEx().ullAvailPhys (accurate, matches Task Manager).
  // Also serves as safe fallback on other OSes.
  const free = os.freemem();
  const availBytes = Math.max(0, Math.min(total, free));
  const usedBytes = Math.max(0, total - availBytes);
  const pct = Math.max(0, Math.min(100, Math.round((usedBytes / total) * 100)));
  return { totalBytes: total, usedBytes, availBytes, pct, breakdown: null };
}

export function parsePosixDfOutput(text) {
  const lines = String(text || '').trim().split(/\r?\n/);
  if (lines.length < 2) return null;
  const cols = lines[lines.length - 1].trim().split(/\s+/);
  // POSIX `df -kP`: Filesystem 1024-blocks Used Available Capacity Mounted-on
  if (cols.length < 4) return null;
  const totalKb = Number(cols[1]);
  const availKb = Number(cols[3]);
  if (!Number.isFinite(totalKb) || !Number.isFinite(availKb) || totalKb <= 0) return null;
  return {
    totalBytes: totalKb * 1024,
    availBytes: Math.max(0, availKb * 1024),
  };
}

async function readDiskMetrics({ platform = process.platform, targetPath } = {}) {
  const target = targetPath || resolveDiskTargetPath({ platform });
  if (typeof fs.promises.statfs === 'function') {
    try {
      const st = await fs.promises.statfs(target);
      const bsize = Number(st.bsize);
      const blocks = Number(st.blocks);
      const bavail = Number(st.bavail);
      if (Number.isFinite(bsize) && bsize > 0 && Number.isFinite(blocks) && blocks > 0 && Number.isFinite(bavail)) {
        return {
          target,
          totalBytes: blocks * bsize,
          availBytes: Math.max(0, bavail * bsize),
        };
      }
    } catch {
      // fall through to CLI fallback
    }
  }

  if (platform !== 'win32') {
    const out = await execFileText('df', ['-kP', target], 1500);
    const parsed = parsePosixDfOutput(out);
    if (parsed) return { target, ...parsed };
  }
  return null;
}

/**
 * Format memory + disk metrics into the Dockbar telemetry payload:
 * `{ level, text, detail, memPct, memUsedGB, memTotalGB, diskAvailGB, diskTotalGB, updatedAt }`
 */
export function formatSystemTelemetry(mem, disk, { platform = process.platform, now = () => Date.now() } = {}) {
  if (!mem && !disk) return null;

  const parts = [];
  const details = [];
  let warn = false;

  let memPct;
  let memUsedGB;
  let memTotalGB;
  if (mem) {
    memPct = mem.pct;
    memUsedGB = Number((mem.usedBytes / GIB).toFixed(1));
    memTotalGB = Number((mem.totalBytes / GIB).toFixed(1));
    parts.push(`内存 ${mem.pct}%`);
    if (mem.pct >= 88) warn = true;

    const totalStr = (mem.totalBytes / GIB) >= 16 ? Math.round(mem.totalBytes / GIB) : formatMemoryGB(mem.totalBytes);
    if (mem.breakdown) {
      const b = mem.breakdown;
      details.push(
        `内存 ${formatMemoryGB(mem.usedBytes)} / ${totalStr} GB (${mem.pct}% · 应用 ${formatMemoryGB(b.appBytes)} / 联动 ${formatMemoryGB(b.wiredBytes)} / 压缩 ${formatMemoryGB(b.compressedBytes)} · 缓存 ${formatMemoryGB(b.cachedBytes)} GB)`,
      );
    } else {
      details.push(
        `内存 ${formatMemoryGB(mem.usedBytes)} / ${totalStr} GB (${mem.pct}% · 可用 ${formatMemoryGB(mem.availBytes)} GB)`,
      );
    }
  }

  let diskAvailGB;
  let diskTotalGB;
  if (disk) {
    const diskBase = platform === 'darwin' ? GB_SI : GIB;
    diskAvailGB = Number((disk.availBytes / diskBase).toFixed(1));
    diskTotalGB = Number((disk.totalBytes / diskBase).toFixed(0));
    parts.push(`余 ${formatStorageShort(disk.availBytes, { platform })}`);
    if (diskAvailGB < 10) warn = true;

    const mountHint = platform === 'win32' && disk.target ? ` (${disk.target})` : '';
    details.push(
      `存储剩余 ${formatStorageDetailGB(disk.availBytes, { platform })} / ${formatStorageDetailGB(disk.totalBytes, { platform })} GB${mountHint}`,
    );
  }

  return {
    level: warn ? 'warn' : 'ok',
    text: parts.join(' · '),
    detail: details.join(' · '),
    memPct,
    memUsedGB,
    memTotalGB,
    diskAvailGB,
    diskTotalGB,
    updatedAt: now(),
  };
}

export async function collectSystemMetrics(opts = {}) {
  const platform = opts.platform || process.platform;
  const now = opts.now || (() => Date.now());
  const [mem, disk] = await Promise.all([
    readMemoryMetrics({ platform }).catch(() => null),
    readDiskMetrics({ platform, targetPath: opts.targetPath }).catch(() => null),
  ]);
  return formatSystemTelemetry(mem, disk, { platform, now });
}
