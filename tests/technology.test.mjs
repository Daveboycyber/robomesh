import assert from "node:assert/strict";
import { test } from "node:test";
import { splitOf } from "../server/mesh/mesh.service.ts";
import { bidValue as serverValue, newProfile, reputationOf } from "../server/mesh/reputation.ts";
import { bidValue, scoreOf, split } from "../src/lib/technology.ts";

test("the technology page ranks bids and splits money as the server does", () => {
  for (const amount of [0.5, 0.82, 1.2]) {
    for (const score of [0, 40, 60, 95, 100]) assert.equal(bidValue(amount, score), serverValue(amount, score));
    for (const refund of [0, amount / 2, amount]) {
      const { owner, refund: back, fee } = splitOf(amount, refund, 300);
      assert.deepEqual(split(amount, refund), { owner, refund: back, fee });
    }
  }
});

test("the whitepaper's scores come from the server's formula", () => {
  for (const [awarded, completed, settled, disputed, refunded] of [[1, 1, 1, 0, 0], [10, 10, 9, 1, 1], [10, 8, 8, 0, 0], [50, 50, 50, 2, 1]]) {
    const record = { awarded, completed, settled, disputed, refunded };
    assert.equal(scoreOf(record), reputationOf({ ...newProfile("ag_test", null).stats, ...record }).score);
  }
});
