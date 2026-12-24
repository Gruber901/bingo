// Keeps Safari's speech recognition running and reports calls as they are heard.
import { parseCalls } from './calls.js';

const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
const SETTLE_MS = 700; // how long partial text must hold still before we act on it
const MAX_SESSION_MS = 45000; // Safari goes deaf after about a minute, so restart first

export const canListen = () => Boolean(Recognition);

// handlers: onCall(number), onReplace(oldNumber), onAsk(numbers, id), onDropAsk(id),
//           onStatus('listening' | 'restarting' | 'off'), onHeard(text), onBlocked(reason)
export class Listener {
  constructor(handlers) {
    this.on = handlers;
    this.wanted = false;
    this.rec = null;
    this.session = 0;
    setInterval(() => this.refresh(), 1000);
  }

  start() {
    this.wanted = true;
    this.failures = 0;
    if (!this.rec) this.open();
  }

  stop() {
    this.wanted = false;
    clearTimeout(this.retry);
    const rec = this.rec;
    this.close();
    rec?.abort();
    this.on.onStatus('off');
  }

  close() {
    this.utterances?.forEach((u) => clearTimeout(u.timer));
    this.rec = null;
  }

  open() {
    clearTimeout(this.retry);
    const rec = new Recognition();
    this.rec = rec;
    this.session++;
    this.utterances = new Map();
    this.openedAt = this.heardAt = Date.now();
    Object.assign(rec, { lang: 'en-US', continuous: true, interimResults: true, maxAlternatives: 4 });
    const live = () => this.rec === rec;

    rec.onstart = () => live() && this.on.onStatus('listening');
    rec.onresult = (e) => {
      if (!live()) return;
      this.failures = 0;
      this.heardAt = Date.now();
      for (let i = e.resultIndex; i < e.results.length; i++) this.hear(i, e.results[i]);
    };
    rec.onerror = (e) => {
      if (!live()) return;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        this.wanted = false;
        this.on.onBlocked(e.error);
      } else if (e.error !== 'no-speech' && e.error !== 'aborted') {
        this.failures++;
      }
    };
    rec.onend = () => {
      if (!live()) return;
      this.flush();
      this.close();
      if (!this.wanted) return this.on.onStatus('off');
      this.reopenSoon();
    };
    try {
      rec.start();
    } catch {
      this.close();
      this.failures++;
      this.reopenSoon();
    }
  }

  reopenSoon() {
    this.on.onStatus('restarting');
    this.retry = setTimeout(() => this.wanted && !this.rec && this.open(), Math.min(150 * 2 ** this.failures, 5000));
  }

  // Restart between calls rather than letting Safari stop in the middle of one.
  refresh() {
    if (!this.rec || !this.wanted) return;
    const now = Date.now();
    if (now - this.openedAt > MAX_SESSION_MS && now - this.heardAt > 2500) {
      const old = this.rec;
      this.flush();
      this.close();
      old.abort();
      this.reopenSoon();
    }
  }

  flush() {
    this.utterances.forEach((u) => u.pending && this.act(u));
  }

  hear(index, result) {
    let u = this.utterances.get(index);
    if (!u) this.utterances.set(index, (u = { id: `${this.session}:${index}`, seen: new Set() }));
    const texts = Array.from(result, (alt) => alt.transcript);
    if (texts[0]) this.on.onHeard(texts[0]);
    clearTimeout(u.timer);
    u.texts = texts;
    u.pending = true;
    if (result.isFinal) this.act(u);
    else u.timer = setTimeout(() => this.act(u), SETTLE_MS);
  }

  act(u) {
    clearTimeout(u.timer);
    u.pending = false;
    let calls = parseCalls(u.texts[0] ?? '');
    if (!calls.length) {
      // Another reading of the same sound may contain a call. Check with the player.
      const other = u.texts.slice(1).map(parseCalls).find((c) => c.some((x) => x.number));
      if (other) calls = other.map((c) => ({ ask: c.ask ?? [c.number] }));
    }
    if (!calls.length) return;

    const numbers = calls.filter((c) => c.number).map((c) => c.number);
    const fresh = numbers.filter((n) => !u.seen.has(n));
    if (fresh.length) {
      // "B 1" can grow into "B 12": take back what this same phrase no longer says.
      for (const old of u.seen) {
        if (!numbers.includes(old)) {
          u.seen.delete(old);
          this.on.onReplace(old, u.id);
        }
      }
    }
    fresh.forEach((n) => {
      u.seen.add(n);
      this.on.onCall(n, u.id);
    });

    const asks = calls.filter((c) => c.ask).map((c) => c.ask);
    const key = asks.join('|');
    if (key !== (u.askKey ?? '')) {
      u.askKey = key;
      this.on.onDropAsk(u.id);
      asks.forEach((a) => this.on.onAsk(a, u.id));
    }
  }
}
