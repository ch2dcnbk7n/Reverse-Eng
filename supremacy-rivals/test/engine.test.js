import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../public/engine.js";
import { safeBotStep, botToMove } from "../public/bot.js";

function seeded(seed) {
  let x = seed;
  return () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
}
// Dice that roll exactly what a test asks for.
const fixed = (...values) => {
  const q = values.map((v) => (v - 0.5) / 6);
  return () => (q.length ? q.shift() : 0.1);
};

function game(n = 2, mode = "full", rng = seeded(1)) {
  let s = E.createGame("a", "Ana");
  s = E.addPlayer(s, "b", "Bo");
  if (n > 2) s = E.addPlayer(s, "c", "Cy");
  s = E.setMode(s, "a", mode);
  s = E.startGame(s, "a", rng);
  s.turn = 0;
  return s;
}
const total = (s) => s.players.reduce((t, p) => t + p.cash, 0);

test("the board has 32 spaces with six districts of three", () => {
  assert.equal(E.SPACES.length, 32);
  for (const d of Object.keys(E.DISTRICTS)) assert.equal(E.districtLots(d).length, 3);
  assert.equal(E.METROS.length, 4);
  assert.equal(E.UTILITIES.length, 2);
  assert.equal(E.SPACES[E.CELL].kind, "cell");
});

test("rolling moves you, and passing Payday pays $200", () => {
  let s = game();
  s.players[0].pos = 30;
  s = E.roll(s, "a", fixed(1, 2)); // 3 → space 1
  assert.equal(s.players[0].pos, 1);
  assert.equal(s.players[0].cash, 1700);
  assert.equal(s.phase, "buy");
});

test("buying, then rent, doubled for a whole district", () => {
  let s = game();
  s = E.roll(s, "a", fixed(1, 2)); // space 3, Pier Lane
  s = E.buy(s, "a");
  assert.equal(s.props[3].owner, "a");
  assert.equal(s.players[0].cash, 1440);
  s = E.endTurn(s, "a");
  s.players[1].pos = 0;
  s = E.roll(s, "b", fixed(1, 2));
  assert.equal(s.players[1].cash, 1500 - E.SPACES[3].rent[0]);
  s.props[1] = { owner: "a", houses: 0, mortgaged: false };
  s.props[4] = { owner: "a", houses: 0, mortgaged: false };
  assert.equal(E.rentFor(s, 3), E.SPACES[3].rent[0] * 2);
});

test("declining starts an auction; the high bidder wins", () => {
  let s = game(3);
  s = E.roll(s, "a", fixed(1, 2));
  s = E.decline(s, "a");
  assert.equal(s.phase, "auction");
  s = E.bid(s, "a", 20);
  assert.throws(() => E.bid(s, "b", 25), /at least/);
  s = E.bid(s, "b", 40);
  s = E.passBid(s, "c");
  s = E.passBid(s, "a");
  assert.equal(s.props[3].owner, "b");
  assert.equal(s.players[1].cash, 1460);
  assert.equal(s.phase, "manage");
});

test("building needs the whole district and goes evenly", () => {
  let s = game();
  for (const i of E.districtLots("harbor")) s.props[i] = { owner: "a", houses: 0, mortgaged: false };
  s = E.build(s, "a", 1);
  assert.throws(() => E.build(s, "a", 1), /evenly/);
  s = E.build(s, "a", 3);
  s = E.build(s, "a", 4);
  s = E.build(s, "a", 1);
  assert.equal(s.props[1].houses, 2);
  assert.equal(E.rentFor(s, 1), E.SPACES[1].rent[2]);
  assert.throws(() => E.mortgage(s, "a", 3), /buildings/);
  assert.throws(() => E.sell(s, "a", 3), /evenly/);
  s = E.sell(s, "a", 1);
  assert.equal(s.props[1].houses, 1);
});

test("three doubles in a row, or Busted!, send you to the Holding Cell", () => {
  let s = game();
  s = E.roll(s, "a", fixed(1, 1));
  if (s.phase === "buy") s = E.decline(s, "a"), (s = E.passBid(s, "a")), (s = E.passBid(s, "b"));
  s = E.roll(s, "a", fixed(2, 2));
  if (s.phase === "buy") s = E.decline(s, "a"), (s = E.passBid(s, "a")), (s = E.passBid(s, "b"));
  s = E.roll(s, "a", fixed(3, 3));
  assert.equal(s.players[0].pos, E.CELL);
  assert.ok(s.players[0].inCell);
  assert.equal(s.again, false);

  let t = game();
  t.players[0].pos = 20;
  t = E.roll(t, "a", fixed(1, 3));
  assert.equal(t.players[0].pos, E.CELL);
  assert.ok(t.players[0].inCell);
});

test("in the Holding Cell: doubles get you out, the third miss costs bail", () => {
  let s = game();
  Object.assign(s.players[0], { pos: E.CELL, inCell: true });
  s = E.roll(s, "a", fixed(1, 2));
  assert.ok(s.players[0].inCell);
  s = E.endTurn(s, "a");
  s.turn = 0;
  s.phase = "roll";
  assert.equal(s.players[0].cellTries, 1);
  s.players[0].cellTries = 2;
  s = E.roll(s, "a", fixed(1, 2));
  assert.equal(s.players[0].inCell, false);
  assert.equal(s.players[0].cash, 1450);
  assert.equal(s.players[0].pos, E.CELL + 3);
});

test("rent you can't pay: raise cash or go bankrupt to the owner", () => {
  let s = game();
  s.props[31] = { owner: "b", houses: 5, mortgaged: false };
  s.props[29] = { owner: "b", houses: 5, mortgaged: false };
  s.props[27] = { owner: "b", houses: 5, mortgaged: false };
  s.props[1] = { owner: "a", houses: 0, mortgaged: false };
  s.players[0].pos = 28;
  s = E.roll(s, "a", fixed(1, 2));
  assert.equal(s.phase, "debt");
  assert.throws(() => E.payDebt(s, "a"), /need/);
  s = E.mortgage(s, "a", 1);
  s = E.bankrupt(s, "a");
  assert.equal(s.status, "finished");
  assert.deepEqual(s.winners, ["b"]);
  assert.equal(s.props[1].owner, "b");
  assert.ok(s.props[1].mortgaged);
});

test("trades swap cash and properties once accepted", () => {
  let s = game();
  s.props[1] = { owner: "a", houses: 0, mortgaged: false };
  s.props[3] = { owner: "b", houses: 0, mortgaged: false };
  s = E.proposeTrade(s, "a", "b", { cash: 100, spaces: [1] }, { spaces: [3] });
  assert.throws(() => E.roll(s, "a"), /trade/);
  s = E.answerTrade(s, "b", true);
  assert.equal(s.props[1].owner, "b");
  assert.equal(s.props[3].owner, "a");
  assert.equal(s.players[0].cash, 1400);
  assert.equal(s.players[1].cash, 1600);
});

test("fast game: properties dealt at the start, richest after the last round wins", () => {
  let s = game(2, "fast", seeded(4));
  assert.equal(Object.keys(s.props).length, 4);
  for (const p of s.players) assert.equal(Object.values(s.props).filter((x) => x.owner === p.id).length, 2);
  s.round = E.FAST_ROUNDS;
  s.turn = 1;
  s.phase = "manage";
  s.players[0].cash = 5000;
  s = E.endTurn(s, "b");
  assert.equal(s.status, "finished");
  assert.deepEqual(s.winners, ["a"]);
});

test("bots play whole games to the end without breaking a rule", () => {
  for (const mode of ["full", "fast"]) {
    for (let seed = 1; seed <= 12; seed++) {
      const rng = seeded(seed);
      let s = E.createGame("h", "Host");
      s = E.addBot(E.addBot(E.addBot(s, "h"), "h"), "h");
      s = E.removePlayer(s, "h", "h");
      s.host = s.players[0].id;
      s = E.setMode(s, s.host, mode);
      s = E.startGame(s, s.host, rng);
      let steps = 0;
      while (s.status === "playing" && steps++ < 60000) {
        assert.ok(botToMove(s));
        const before = s.seq;
        s = safeBotStep(s, rng);
        assert.notEqual(s.seq, before, `stuck in ${s.phase}`);
        for (const p of s.players) assert.ok(p.cash >= 0, "cash never goes negative");
      }
      assert.equal(s.status, "finished", `${mode} game ${seed} finished`);
      assert.ok(s.winners.length >= 1);
    }
  }
});
