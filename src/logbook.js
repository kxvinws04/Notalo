// Keeps the most recent errors and warnings in memory for the admin area.
const MAX = 100;
const entries = [];

function record(level, args) {
  const text = args
    .map((a) => (a instanceof Error ? a.stack || a.message : typeof a === 'string' ? a : (() => { try { return JSON.stringify(a); } catch { return String(a); } })()))
    .join(' ')
    // Never show anything that looks like a bot token
    .replace(/[\w-]{24,}\.[\w-]{6}\.[\w-]{27,}/g, '[token]')
    .slice(0, 4000);
  entries.push({ at: Date.now(), level, text });
  if (entries.length > MAX) entries.shift();
}

/** Starts copying console.error and console.warn into the log. */
export function captureConsole() {
  for (const level of ['error', 'warn']) {
    const original = console[level].bind(console);
    console[level] = (...args) => {
      record(level, args);
      original(...args);
    };
  }
}

export const recentLogs = () => [...entries].reverse();
