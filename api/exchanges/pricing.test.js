const test = require('node:test');
const assert = require('node:assert/strict');
const { learningCost } = require('./helpers');
const { pointCost } = require('../points/pricing');

test('new learning prices scale at 30 points/hour while teaching stays at 15', () => {
  for (const [minutes, learning, teaching] of [[30,15,7.5],[60,30,15],[90,45,22.5],[240,120,60]]) {
    assert.equal(learningCost(minutes), learning);
    assert.equal(pointCost(minutes), teaching);
  }
});
