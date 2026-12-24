import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCalls } from '../js/calls.js';
import { winningLines, badSquares } from '../js/game.js';
import { unitToQuad, isConvex } from '../js/geometry.js';

const cases = {
  'B 12': [12], 'B12': [12], 'b twelve': [12], 'be 12': [12], 'Before': [4], 'B for': [4], 'benign': [9],
  'I 22': [22], 'eye twenty-two': [22], 'and 42': [42], 'N forty two': [42], 'in 31': [31],
  'G 50': [50], 'G 15': [50], 'B 50': [15], 'I 13': [30], 'N 14': [40], 'O 17': [70],
  'O 62': [62], 'oh 62': [62], '062': [62], 'd 7': [7], 'D 52': [52],
  'B one two': [12], 'I 2 2': [22], 'N 40 2': [42],
  'B 12 G 50': [12, 50], 'and 42 oh 70': [42, 70], 'B 12 B 12': [12],
  'okay next up is B 12 everyone': [12], 'the next number is N 44': [44], 'under the O number 75': [75],
  'B 12 12': [12], 'B 12 one two': [12],
  'I went to 20 shops': [], 'there were 42 people': [], '42': [], 'I want to be for it': [],
  'come before me': [], 'go in to town': [], '': [],
};
for (const [said, want] of Object.entries(cases)) {
  test(`hears "${said}"`, () => assert.deepEqual(parseCalls(said), want.map((number) => ({ number }))));
}

test('asks when unclear', () => {
  assert.deepEqual(parseCalls('mum and 40 people came'), [{ ask: [40] }]);
  assert.deepEqual(parseCalls('B 52'), [{ ask: [52, 2, 12] }]);
  assert.deepEqual(parseCalls('B 1 1'), [{ ask: [11, 1] }]);
});

test('every letter and number is understood', () => {
  for (let n = 1; n <= 75; n++) {
    assert.deepEqual(parseCalls(`${'BINGO'[Math.floor((n - 1) / 15)]} ${n}`), [{ number: n }]);
  }
});

const card = [1, 16, 31, 46, 61, 2, 17, 32, 47, 62, 3, 18, 0, 48, 63, 4, 19, 34, 49, 64, 5, 20, 35, 50, 65];
test('finds lines', () => {
  assert.equal(winningLines(card, []).length, 0);
  assert.equal(winningLines(card, [1, 16, 31, 46]).length, 0);
  assert.equal(winningLines(card, [1, 16, 31, 46, 61]).length, 1);
  assert.equal(winningLines(card, [3, 18, 48, 63]).length, 1); // through the free centre
  assert.equal(winningLines(card, [31, 32, 34, 35]).length, 1);
  assert.equal(winningLines(card, [1, 17, 49, 65]).length, 1);
  assert.equal(winningLines(card, [61, 47, 19, 5]).length, 1);
});

test('flags impossible cards', () => {
  assert.equal(badSquares(card).size, 0);
  assert.deepEqual([...badSquares(card.with(0, 40))], [0]);
  assert.deepEqual([...badSquares(card.with(0, 2))], [0, 5]);
  assert.deepEqual([...badSquares(card.with(3, null))], [3]);
});

test('perspective map hits the corners', () => {
  const q = [{ x: 1, y: 1 }, { x: 8, y: 2 }, { x: 10, y: 9 }, { x: 0, y: 8 }];
  const at = unitToQuad(q);
  [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], i) => {
    assert.ok(Math.hypot(at(u, v).x - q[i].x, at(u, v).y - q[i].y) < 1e-9);
  });
  assert.ok(isConvex(q));
  assert.ok(!isConvex([q[1], q[0], q[2], q[3]]));
});
