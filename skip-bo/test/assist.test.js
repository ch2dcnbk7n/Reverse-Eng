import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../public/engine.js";
import { safeBotStep } from "../public/bot.js";
import { createHandler } from "../server/handler.js";
import { createMemoryStore } from "../server/memory-store.js";
import { retouch } from "../server/assist.js";

function seeded(seed) {
  let x = seed;
  return () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
}
const total = (s) =>
  s.drawPile.length + s.completed.length + s.build.reduce((t, p) => t + p.length, 0) +
  s.players.reduce((t, p) => t + p.stock.length + p.hand.length + p.discards.reduce((u, d) => u + d.length, 0), 0);

function client() {
  const store = createMemoryStore();
  const handle = createHandler(store, { botDelayMs: 0 });
  const call = async (path, body) => {
    const res = await handle(new Request(`http://x/api/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {}));
    return { status: res.status, text: await res.clone().text(), data: await res.json() };
  };
  return { call, store };
}

test("a joined friend can't see, detect or use the switch", async () => {
  const { call } = client();
  const z = (await call("create", { name: "Z" })).data;
  const bo = (await call("join", { code: z.code, name: "Bo" })).data;
  const boTexts = [];
  const boPoll = async (seq = -1) => {
    const r = await call(`state?code=${z.code}&token=${bo.token}&seq=${seq}`);
    boTexts.push(r.text);
    return r.data;
  };

  // In the lobby Z sees the switch, Bo doesn't.
  let zv = (await call(`state?code=${z.code}&token=${z.token}&seq=-1`)).data.view;
  assert.deepEqual(zv.tune, { on: false, label: "God" });
  const before = (await boPoll()).view;
  assert.equal(before.tune, undefined);

  // Turning it on changes nothing anyone else can see: not even the version number.
  const on = await call("act", { code: z.code, token: z.token, action: { type: "tune", on: true } });
  assert.equal(on.data.view.tune.on, true);
  assert.equal(on.data.view.seq, before.seq, "no game update is sent out");
  assert.deepEqual(await boPoll(before.seq), { unchanged: true });

  // Bo trying the same action gets the same answer as any made-up action.
  const boTry = await call("act", { code: z.code, token: bo.token, action: { type: "tune", on: true } });
  const madeUp = await call("act", { code: z.code, token: bo.token, action: { type: "whatever" } });
  assert.equal(boTry.status, 400);
  assert.deepEqual(boTry.data, madeUp.data);

  // Play a few turns; nothing Bo ever receives mentions it.
  await call("act", { code: z.code, token: z.token, action: { type: "start" } });
  for (let i = 0; i < 6; i++) {
    const v = (await boPoll()).view;
    const turnToken = v.players[v.turn].id === v.me ? bo.token : z.token;
    const view = (await call(`state?code=${z.code}&token=${turnToken}&seq=-1`)).data.view;
    const me = view.players.find((p) => p.id === view.me);
    await call("act", { code: z.code, token: turnToken, action: { type: "discard", cardId: me.hand[0].id, pile: 0 } });
  }
  const everything = boTexts.join("\n");
  for (const word of ["tune", "God", "god", "assist", "tuned"]) assert.ok(!everything.includes(word), `Bo never receives "${word}"`);
  const log = (await boPoll()).view.log.join(" ");
  assert.ok(!/shuffled/.test(log), "no early reshuffle shows up in the log");
});

test("Z can turn it off at any point, including mid-game and on someone else's turn", async () => {
  const { call, store } = client();
  const z = (await call("create", { name: "Z" })).data;
  const bo = (await call("join", { code: z.code, name: "Bo" })).data;
  await call("act", { code: z.code, token: z.token, action: { type: "tune", on: true } });
  let v = (await call("act", { code: z.code, token: z.token, action: { type: "start" } })).data.view;
  // Off whenever: check both on Z's turn and on Bo's.
  for (let i = 0; i < 4; i++) {
    const off = await call("act", { code: z.code, token: z.token, action: { type: "tune", on: false } });
    assert.equal(off.status, 200);
    assert.equal(off.data.view.tune.on, false);
    const doc = (await store.getWithMetadata(z.code)).data;
    assert.equal(doc.tuned[off.data.view.me], false);
    const back = await call("act", { code: z.code, token: z.token, action: { type: "tune", on: true } });
    assert.equal(back.data.view.tune.on, true);
    v = back.data.view;
    const turnToken = v.players[v.turn].id === v.me ? z.token : bo.token;
    const view = (await call(`state?code=${z.code}&token=${turnToken}&seq=-1`)).data.view;
    const me = view.players.find((p) => p.id === view.me);
    await call("act", { code: z.code, token: turnToken, action: { type: "discard", cardId: me.hand[0].id, pile: 1 } });
  }
  // With it off, Z's draws are left exactly as the engine dealt them.
  await call("act", { code: z.code, token: z.token, action: { type: "tune", on: false } });
  const before = (await store.getWithMetadata(z.code)).data.state;
  const after = retouch(before, structuredClone(before), {});
  assert.deepEqual(after, before);
});

// Plays Z the way a person chasing their stock would: from hand or discard
// tops, the card that brings a pile closest to the stock card, and at the end
// of the turn discards the card least likely to help.
function greedyStep(s) {
  const z = s.players[s.turn];
  const top = z.stock.at(-1);
  const dir = s.direction;
  const fit = (card) => s.build.findIndex((pile) => E.fits(card, pile, dir));
  if (top && fit(top) >= 0) return E.play(s, z.id, { type: "stock" }, fit(top));
  // Steps a pile still needs after this play before the stock card fits it.
  const gap = (pile) => {
    if (top.kind === "wild") return 0;
    let steps = 0;
    for (let v = E.stepAfter(E.nextFor(pile, dir), dir); v !== top.n && steps < 13; v = E.stepAfter(v, dir)) steps++;
    return steps;
  };
  const sources = [
    ...z.discards.map((d, index) => d.length && { card: d.at(-1), from: { type: "discard", index } }),
    ...z.hand.map((card) => ({ card, from: { type: "hand", cardId: card.id } })),
  ].filter(Boolean);
  let best = null;
  for (const src of sources) {
    s.build.forEach((pile, i) => {
      if (!E.fits(src.card, pile, dir)) return;
      const score = gap(pile) + (src.card.kind === "wild" ? 0.5 : 0) - (src.from.type === "discard" ? 0.25 : 0);
      if (!best || score < best.score) best = { ...src, i, score };
    });
  }
  if (best) return E.play(s, z.id, best.from, best.i);
  if (!z.hand.length) return E.pass(s, z.id);
  // Discard the number farthest from what any pile needs; keep Skip-Bo cards.
  const far = (c) => (c.kind === "wild" ? -1 : Math.min(...s.build.map((pile) => {
    let d = 0;
    for (let v = E.nextFor(pile, dir); v !== c.n && d < 13; v = E.stepAfter(v, dir)) d++;
    return d;
  })));
  const card = z.hand.reduce((a, b) => (far(b) > far(a) ? b : a));
  return E.discard(s, z.id, card.id, 0);
}

// Plays whole games of Z (played by greedyStep) against bots.
function games(bots, on, count = 40) {
  let wins = 0, turns = 0, scored = 0;
  for (let seed = 1; seed <= count; seed++) {
    const rng = seeded(seed * 7 + bots);
    const tuned = on ? { z: true } : {};
    let s = E.createGame("z", "Z");
    for (let b = 0; b < bots; b++) s = E.addBot(s, "z");
    s = retouch(s, E.startGame(s, "z", rng), tuned, rng);
    let steps = 0;
    while (s.status === "playing" && steps++ < 20000) {
      if (s.players[s.turn].id !== "z") {
        s = retouch(s, safeBotStep(s, rng), tuned, rng);
        continue;
      }
      const before = s.players[0].stock.length;
      do {
        const prev = s;
        s = retouch(prev, greedyStep(prev), tuned, rng);
        assert.equal(total(s), 162);
        assert.ok(s.players.every((p) => p.hand.length <= 5));
      } while (s.status === "playing" && s.players[s.turn].id === "z");
      turns++;
      if (s.players[0].stock.length < before) scored++;
    }
    if (s.winners.includes("z")) wins++;
  }
  return { win: wins / count, rate: scored / turns };
}

test("switched on, Z wins nearly every game without playing a stock card every single turn", () => {
  for (const bots of [1, 3]) {
    const on = games(bots, true);
    const off = games(bots, false);
    console.log(`# ${bots} bot(s): Z wins ${(on.win * 100).toFixed(0)}% on, ${(off.win * 100).toFixed(0)}% off; stock card on ${(on.rate * 100).toFixed(0)}% of turns on, ${(off.rate * 100).toFixed(0)}% off`);
    assert.ok(on.win >= 0.85, "Z wins");
    assert.ok(on.rate < 0.9, "but doesn't hit the stock every turn, which would look rigged");
    assert.ok(on.rate > off.rate + 0.2);
  }
});

test("counting down works too", () => {
  const rng = seeded(5);
  let s = E.setDirection(E.addBot(E.createGame("z", "Z"), "z"), "z", "down");
  s = retouch(s, E.startGame(s, "z", rng), { z: true }, rng);
  let steps = 0;
  while (s.status === "playing" && steps++ < 20000) {
    const prev = s;
    s = retouch(prev, s.players[s.turn].id === "z" ? greedyStep(prev) : safeBotStep(prev, rng), { z: true }, rng);
    assert.equal(total(s), 162);
  }
  assert.equal(s.status, "finished");
});

test("cards Z trades away go back to random places, so other players' draws stay fair", () => {
  // Where in the draw pile each traded-away card lands (0 = bottom, 1 = top),
  // and how often one lands where the next player draws from.
  const spots = [];
  let nearTop = 0, slots = 0;
  for (let seed = 1; spots.length < 1500 && seed < 5000; seed++) {
    const rng = seeded(seed);
    let s = E.addBot(E.createGame("z", "Z"), "z");
    const dealt = E.startGame(s, "z", rng);
    if (dealt.players[dealt.turn].id !== "z") continue;
    const fresh = dealt.players[0].hand.map((c) => c.id);
    const after = retouch(s, structuredClone(dealt), { z: true }, rng);
    const kept = new Set(after.players[0].hand.map((c) => c.id));
    const pile = after.drawPile;
    for (const id of fresh) {
      if (kept.has(id)) continue;
      const at = pile.findIndex((c) => c.id === id);
      assert.ok(at >= 0, "traded cards go back into the draw pile");
      spots.push(at / (pile.length - 1));
      if (at >= pile.length - 5) nearTop++;
    }
    slots += 5;
  }
  const mean = spots.reduce((a, b) => a + b, 0) / spots.length;
  assert.ok(spots.length > 300);
  assert.ok(mean > 0.45 && mean < 0.55, `average spot ${mean.toFixed(2)} is mid-pile`);
  // A pile of ~100 cards: a card lands in the top 5 about 5% of the time.
  assert.ok(nearTop / spots.length < 0.09, `only ${((nearTop / spots.length) * 100).toFixed(1)}% land on top`);
});

test("only the first person named Z gets the switch; a second Z and bots never do", async () => {
  const { call } = client();
  const z = (await call("create", { name: "Z" })).data;
  const z2 = (await call("join", { code: z.code, name: "Z" })).data;
  await call("act", { code: z.code, token: z.token, action: { type: "addBot" } });
  const v1 = (await call(`state?code=${z.code}&token=${z.token}&seq=-1`)).data.view;
  const v2 = (await call(`state?code=${z.code}&token=${z2.token}&seq=-1`)).data.view;
  assert.ok(v1.tune);
  assert.equal(v2.tune, undefined);
  const tryIt = await call("act", { code: z.code, token: z2.token, action: { type: "tune", on: true } });
  assert.equal(tryIt.status, 400);
});

test("with the switch off, or for anyone but Z, nothing changes", () => {
  const rng = seeded(9);
  let s = E.addBot(E.addPlayer(E.createGame("a", "Ana"), "z", "Z"), "a");
  const dealt = E.startGame(s, "a", rng);
  assert.deepEqual(retouch(s, structuredClone(dealt), {}, rng), dealt);
  assert.deepEqual(retouch(s, structuredClone(dealt), { a: true }, rng), dealt, "turning it on for someone else does nothing");
});
