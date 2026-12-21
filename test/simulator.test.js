import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateScore, deliveryFor, factualLine } from '../server/simulator.js';
import { parseSeq } from '../server/realtime.js';

test('score uses legal balls for overs and run rate', () => {
  assert.deepEqual(calculateScore({ innings: 1, team: 'A', runs: '17', wickets: '2', legalBalls: '8' }),
    { innings: 1, team: 'A', runs: 17, wickets: 2, legalBalls: 8, overs: '1.2', runRate: 12.75 });
  assert.equal(calculateScore({ innings: 1, team: 'A', runs: 2, wickets: 0, legalBalls: 0 }).runRate, 0);
});
test('delivery mix includes legal byes and illegal extras', () => {
  assert.equal(deliveryFor(5).legal, false);
  assert.equal(deliveryFor(9).legal, false);
  assert.equal(deliveryFor(12).legal, true);
  assert.equal(factualLine(deliveryFor(1)), 'Dot ball.');
  assert.equal(factualLine(deliveryFor(3)), '4 runs scored.');
  assert.equal(factualLine(deliveryFor(8)), 'Wicket falls.');
  assert.equal(factualLine(deliveryFor(5)), 'wide adds 1 run.');
});
test('cursor validation rejects malformed values', () => {
  assert.equal(parseSeq(undefined), 0);
  assert.equal(parseSeq('42'), 42);
  for (const value of ['-1', '1.2', 'abc', '9007199254740992', ['1']]) assert.equal(parseSeq(value), null);
});
