import assert from "node:assert/strict";
import test from "node:test";
import {
  EVENT_GAME_IDS,
  EVENT_TOTAL_COIN_BUDGET,
  eventGameCoinBudget,
  eventRoundCoinCap,
  eventRoundCoins,
  formatEventScore,
} from "./eventStandings";

test("a round never pays more than its cap", () => {
  for (const game of EVENT_GAME_IDS) {
    const cap = eventRoundCoinCap(game);
    for (const place of [1, 2, 3, 4, 20]) {
      for (const performance of [0, 0.5, 1]) {
        const coins = eventRoundCoins(game, place, performance);
        assert.ok(coins >= 0, `${game} place ${place} paid ${coins}`);
        assert.ok(coins <= cap, `${game} place ${place} paid ${coins} over ${cap}`);
      }
    }
  }
});

test("a better place never pays less than a worse one", () => {
  for (const game of EVENT_GAME_IDS) {
    const first = eventRoundCoins(game, 1, 0.5);
    const fourth = eventRoundCoins(game, 4, 0.5);
    assert.ok(first >= fourth, `${game}: first ${first}, fourth ${fourth}`);
  }
});

test("the event budget is the sum of the per-game budgets", () => {
  const total = EVENT_GAME_IDS.reduce((sum, game) => sum + eventGameCoinBudget(game), 0);
  assert.equal(total, EVENT_TOTAL_COIN_BUDGET);
});

test("formatEventScore labels the unit", () => {
  assert.match(formatEventScore("dot-clash", 12), /12 points/);
  assert.match(formatEventScore("swag-sprint", 80), /80% accuracy/);
  assert.match(formatEventScore("rc-race", 61_500), /1:01.5/);
});
