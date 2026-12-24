// Card and win logic. A card is 25 numbers, row by row; the centre is 0 (free).
export const LETTERS = ['B', 'I', 'N', 'G', 'O'];
export const FREE = 12;

export const columnOf = (n) => Math.floor((n - 1) / 15);
export const letterOf = (n) => LETTERS[columnOf(n)];
export const inColumn = (n, col) => Number.isInteger(n) && n >= 1 && n <= 75 && columnOf(n) === col;

const LINES = [];
for (let i = 0; i < 5; i++) {
  LINES.push([0, 1, 2, 3, 4].map((c) => i * 5 + c));
  LINES.push([0, 1, 2, 3, 4].map((r) => r * 5 + i));
}
LINES.push([0, 6, 12, 18, 24], [4, 8, 12, 16, 20]);

// Every completed line, each as a list of square indexes.
export function winningLines(card, called) {
  const has = new Set(called);
  return LINES.filter((line) => line.every((i) => i === FREE || has.has(card[i])));
}

// Indexes of squares that cannot be right: wrong range for the column, or repeated.
export function badSquares(card) {
  const bad = new Set();
  card.forEach((n, i) => {
    if (i === FREE) return;
    if (!inColumn(n, i % 5) || card.indexOf(n) !== card.lastIndexOf(n)) bad.add(i);
  });
  return bad;
}
