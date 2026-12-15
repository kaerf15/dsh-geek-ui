/** Persists the URL and title required to restore each Web app. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function defaultStatePath() {
  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
  return path.join(dshHome, 'dockbar', 'visit-state.json');
}

function isPersistableUrl(raw) {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  if (!s || s.length > 4096) return false;
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function createVisitStore(options = {}) {
  const statePath = options.statePath || defaultStatePath();
  const now = typeof options.now === 'function' ? options.now : () => Date.now();
  let cache = null;

  function load() {
    if (cache) return cache;
    try {
      if (fs.existsSync(statePath)) {
        const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
        const rawMap = parsed && typeof parsed.byAppId === 'object' && parsed.byAppId ? parsed.byAppId : {};
        const clean = {};
        for (const [id, entry] of Object.entries(rawMap)) {
          if (!id || !entry || typeof entry !== 'object') continue;
          if (!isPersistableUrl(entry.lastUrl)) continue;
          clean[id] = {
            lastUrl: String(entry.lastUrl).trim(),
            lastTitle: String(entry.lastTitle || '').trim().slice(0, 160),
            updatedAt: Number(entry.updatedAt) || now(),
          };
        }
        cache = { version: 1, byAppId: clean };
        return cache;
      }
    } catch {
      // ignore corrupted file
    }
    cache = { version: 1, byAppId: {} };
    return cache;
  }

  function save() {
    const data = load();
    try {
      const dir = path.dirname(statePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${statePath}.tmp.${process.pid}.${Date.now()}`;
      fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
      try {
        fs.renameSync(tmp, statePath);
      } catch {
        fs.copyFileSync(tmp, statePath);
        try { fs.unlinkSync(tmp); } catch { /* ignore */ }
      }
    } catch {
      // non-fatal
    }
  }

  function getAll() {
    return { ...load().byAppId };
  }

  function record(appId, { url, title } = {}) {
    const id = String(appId || '').trim();
    if (!id || !isPersistableUrl(url)) return false;
    const cleanUrl = String(url).trim();
    const cleanTitle = typeof title === 'string' ? title.trim().slice(0, 160) : '';
    const data = load();
    const prev = data.byAppId[id];
    if (prev && prev.lastUrl === cleanUrl && (!cleanTitle || prev.lastTitle === cleanTitle)) {
      return false;
    }
    data.byAppId[id] = {
      lastUrl: cleanUrl,
      lastTitle: cleanTitle || prev?.lastTitle || '',
      updatedAt: now(),
    };
    save();
    return true;
  }

  function reset(appId) {
    const id = String(appId || '').trim();
    if (!id) return false;
    const data = load();
    if (!data.byAppId[id]) return false;
    delete data.byAppId[id];
    save();
    return true;
  }

  /** Remove visit entries for deleted or non-web apps. */
  function pruneWithApps(apps = []) {
    const data = load();
    const validIds = new Set();
    for (const a of apps) {
      if (a && a.id && a.kind !== 'terminal') validIds.add(a.id);
    }
    let changed = false;
    for (const id of Object.keys(data.byAppId)) {
      if (!validIds.has(id)) {
        delete data.byAppId[id];
        changed = true;
      }
    }
    if (changed) save();
    return changed;
  }

  return {
    statePath,
    load,
    getAll,
    record,
    reset,
    pruneWithApps,
  };
}
