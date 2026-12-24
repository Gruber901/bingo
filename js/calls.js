// Turns a speech transcript into bingo calls.
//
// Speech recognition writes "N 42" as "and 42", "B 4" as "before" and so on.
// A clear letter counts wherever it appears. A sound-alike only counts by itself
// when nothing but other calls surrounds it; in a longer sentence we ask instead.
import { LETTERS, columnOf, inColumn } from './game.js';

const SOUNDS_LIKE = {
  B: ['be', 'bee', 'bea', 'beat', 'd', 'p', 'v', 'e', 't', 'c', 'z'],
  I: ['eye', 'aye', 'hi', 'i\'m', 'y'],
  N: ['and', 'in', 'an', 'en', 'end', 'm', 'when'],
  G: ['gee', 'ji', 'jee', 'j', 'g\'s', 'd', 'p', 'v', 'e', 't', 'c', 'z'],
  O: ['oh', 'owe', 'ooh', 'whoa', '0', 'zero'],
};
const ONES = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy'];
const WORDS = new Map([
  ...ONES.map((w, i) => [w, i + 1]),
  ...TEENS.map((w, i) => [w, i + 10]),
  ...TENS.map((w, i) => [w, (i + 2) * 10]),
  ['fourty', 40],
]);
const WEAK_WORDS = new Map([
  ['won', 1], ['to', 2], ['too', 2], ['free', 3], ['tree', 3], ['for', 4], ['fore', 4], ['ate', 8],
]);
const WHOLE = { before: ['be', 'for'], benign: ['be', 'nine'], bait: ['be', 'ate'], beaten: ['be', 'ten'], into: ['in', 'to'] };

function tokenise(text) {
  return text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[^a-z0-9']+/g, ' ')
    .replace(/\b([bingo])(\d{1,2})\b/g, '$1 $2')
    .replace(/\b0(\d{2})\b/g, 'o $1') // "O 62" is often written "062"
    .trim()
    .split(' ')
    .filter(Boolean)
    .flatMap((t) => WHOLE[t] ?? [t]);
}

function word(token) {
  if (token === undefined) return null;
  if (/^\d{1,2}$/.test(token) && +token > 0) return { n: +token, weak: false };
  if (WORDS.has(token)) return { n: WORDS.get(token), weak: false };
  if (WEAK_WORDS.has(token)) return { n: WEAK_WORDS.get(token), weak: true };
  return null;
}

// Reads a number starting at `i`: "12", "forty two", "40 2", or digits "one two".
function readNumber(tokens, i) {
  const a = word(tokens[i]);
  if (!a) return null;
  const b = word(tokens[i + 1]);
  if (b && b.n < 10) {
    if (a.n >= 20 && a.n % 10 === 0 && !b.weak) return { options: [a.n + b.n], next: i + 2, weak: a.weak };
    if (a.n < 10 && !b.weak) return { options: [a.n * 10 + b.n, a.n], next: i + 2, weak: a.weak };
  }
  return { options: [a.n], next: i + 1, weak: a.weak };
}

// "fifteen" and "fifty" sound the same; the letter tells them apart.
function teenTwin(n) {
  if (n >= 13 && n <= 19) return (n - 10) * 10;
  if (n % 10 === 0 && n >= 30 && n <= 90) return n / 10 + 10;
  return null;
}

function resolve(cols, options) {
  for (const col of cols) {
    const fits = options.filter((n) => inColumn(n, col));
    if (fits.length > 1 && options[0] % 11 === 0) return { ask: fits }; // "B 1 1": 11, or 1 said twice
    if (fits.length) return { number: fits[0] };
  }
  for (const col of cols) {
    const twin = teenTwin(options[0]);
    if (twin && inColumn(twin, col)) return { number: twin };
  }
  return null;
}

// Returns [{ number }] for clear calls and [{ ask: [numbers] }] for unclear ones.
export function parseCalls(text) {
  const tokens = tokenise(text);
  const found = [];
  let i = 0;
  while (i < tokens.length) {
    const letter = LETTERS.indexOf(tokens[i].toUpperCase());
    const similar = LETTERS.map((l, c) => (SOUNDS_LIKE[l].includes(tokens[i]) ? c : -1)).filter((c) => c >= 0);
    const strong = letter >= 0;
    let at = i + 1;
    if (tokens[at] === 'number') at++;
    const num = strong || similar.length ? readNumber(tokens, at) : null;
    if (!num) { i++; continue; }

    let result = resolve(strong ? [letter] : similar, num.options);
    if (!result && strong) {
      // Letter and number disagree, so one was misheard.
      const n = num.options[0];
      const guesses = [n, n % 10, 10 + (n % 10), 20 + (n % 10)].filter((g, k) =>
        k === 0 ? g >= 1 && g <= 75 : inColumn(g, letter));
      if (guesses.length && !num.weak) result = { ask: [...new Set(guesses)] };
    }
    if (result) found.push({ ...result, start: i, end: num.next, strong, weakNumber: num.weak });
    i = result ? num.next : i + 1;
  }

  const isEdge = (index, dir) => {
    const t = tokens[index];
    if (t === undefined || word(t)) return true;
    return found.some((f) => (dir < 0 ? f.end === index + 1 : f.start === index));
  };
  const out = [];
  for (const f of found) {
    const alone = isEdge(f.start - 1, -1) && isEdge(f.end, 1);
    if (f.ask) {
      if (f.strong || alone) out.push({ ask: f.ask });
    } else if (alone || (f.strong && !f.weakNumber)) {
      out.push({ number: f.number });
    } else if (!f.weakNumber) {
      out.push({ ask: [f.number] });
    }
  }
  const seen = new Set();
  return out.filter((c) => {
    const key = c.number ?? c.ask.join();
    return seen.has(key) ? false : seen.add(key);
  });
}

export const callName = (n) => `${LETTERS[columnOf(n)]} ${n}`;
