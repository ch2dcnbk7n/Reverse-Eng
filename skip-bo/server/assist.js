// Server-only draw helper for the player named exactly "Z" (the first one to
// sit down with that name; nobody else ever gets it). It never ships to a
// browser and keeps nothing in the game state: the on/off setting lives beside
// the state in the server's room record.
//
// When it's on, Z's refills are still drawn by the engine as usual. Then the
// helper looks at the table and decides which of those cards to keep and
// which to trade for better ones from the same draw pile. Traded-away cards
// go back into the draw pile at random places, so the pile stays as well
// shuffled as before and nobody else's draws are steered: the next player
// doesn't inherit Z's leftovers. Card counts, reshuffle timing and the game
// log stay exactly as they would have been.
//
// What it weighs when choosing cards:
//  - Z's stock top, and the card under it when Z needs a push;
//  - every building pile, to find the shortest way up (or down) to that card;
//  - the cards Z already holds and the tops of Z's discard piles, so it never
//    hands over a card Z already has a way to play;
//  - which numbers are still in the draw pile, falling back on a Skip-Bo card
//    when a number has run out;
//  - how the race stands: far ahead it eases off so the game looks natural,
//    close or behind it pushes harder, and when someone is about to win it
//    goes all out;
//  - how a normal hand looks: Skip-Bo cards are rationed, and any slot the
//    plan doesn't need keeps the card Z actually drew.
import { TOP, HAND_SIZE, nextFor, stepAfter } from "../public/engine.js";

export const tuner = (state) => state.players.find((p) => !p.bot && p.name === "Z") || null;
export const canTune = (state, playerId) => tuner(state)?.id === playerId;

// What Z's own screen gets; nobody else's view ever has it.
export function decorate(view, state, playerId, tuned) {
  if (canTune(state, playerId)) view.tune = { on: !!tuned[playerId], label: "God" };
  return view;
}

const isN = (v) => (c) => c.kind === "n" && c.n === v;
const isWild = (c) => c.kind === "wild";

// How hard to help, from how the race stands. Z's own stock count against the
// closest opponent's; anyone down to their last few cards is a threat.
export function mood(s, p) {
  const others = s.players.filter((o) => o.id !== p.id);
  if (!others.length) return "push";
  const best = Math.min(...others.map((o) => o.stock.length));
  const lead = best - p.stock.length;
  if (best <= 3 || lead <= 1) return "push";
  if (lead <= 5) return "steady";
  return "ease";
}

const SETTINGS = {
  // goals: how many stock cards ahead to plan for; odds: chance each wanted
  // card is granted; wilds: Skip-Bo cards it may hand over in one refill.
  push: { goals: 3, odds: 1, wilds: 3 },
  steady: { goals: 1, odds: 0.9, wilds: 1 },
  ease: { goals: 1, odds: 0.55, wilds: 0 },
};

// The numbers Z still needs from the draw pile, most important first, to play
// the next `goals` stock cards. Plays the plan out on a copy of the piles,
// using Z's hand, then discard tops, then Skip-Bo cards Z holds.
export function wishlist(s, p, goals = 1) {
  const dir = s.direction || "up";
  const lengths = s.build.map((pile) => pile.length);
  const hand = p.hand.slice();
  const discards = p.discards.map((d) => d.slice());
  const wants = [];
  const stock = p.stock.slice();

  const take = (v) => {
    for (const d of discards) if (d.length && isN(v)(d.at(-1))) return d.pop();
    const i = hand.findIndex(isN(v));
    if (i >= 0) return hand.splice(i, 1)[0];
    return null;
  };
  // Cost of a path from what Z has, without using anything up.
  const cost = (path) => {
    const h = hand.slice();
    const tops = discards.map((d) => d.slice());
    let missing = 0;
    for (const v of path) {
      const t = tops.find((d) => d.length && isN(v)(d.at(-1)));
      if (t) t.pop();
      else {
        const i = h.findIndex(isN(v));
        if (i >= 0) h.splice(i, 1);
        else missing++;
      }
    }
    return missing;
  };

  for (let g = 0; g < goals && stock.length; g++) {
    const goal = stock.pop();
    if (goal.kind === "wild") {
      // Goes on whichever pile is longest; nothing to fetch.
      const i = lengths.indexOf(Math.max(...lengths));
      lengths[i] = lengths[i] + 1 === TOP ? 0 : lengths[i] + 1;
      continue;
    }
    let best = null;
    lengths.forEach((len, i) => {
      const path = [];
      for (let v = nextFor({ length: len }, dir); v !== goal.n; v = stepAfter(v, dir)) path.push(v);
      const missing = cost(path);
      if (!best || missing < best.missing || (missing === best.missing && path.length < best.path.length)) best = { i, path, missing };
    });
    for (const v of best.path) {
      if (take(v)) continue;
      const w = hand.findIndex(isWild);
      if (w >= 0) {
        hand.splice(w, 1);
        continue;
      }
      wants.push(v);
    }
    const len = dir === "down" ? TOP + 1 - goal.n : goal.n;
    lengths[best.i] = len === TOP ? 0 : len;
  }
  return wants;
}

// Puts each card into the pile at a uniformly random place, which keeps a
// shuffled pile exactly as shuffled.
function tuckIn(pile, cards, rng) {
  for (const c of cards) pile.splice(Math.floor(rng() * (pile.length + 1)), 0, c);
}

// Removes and returns a random card matching `test` from the pile.
function pull(pile, test, rng) {
  const at = [];
  pile.forEach((c, i) => test(c) && at.push(i));
  if (!at.length) return null;
  return pile.splice(at[Math.floor(rng() * at.length)], 1)[0];
}

// Re-chooses `fresh`, the cards Z just drew, given the table. Returns the
// cards Z ends up with (same count) and changes the draw pile in place.
export function choose(s, p, fresh, rng = Math.random) {
  const cfg = SETTINGS[mood(s, p)];
  const wants = wishlist(s, p, cfg.goals).slice(0, fresh.length);
  const spare = fresh.slice();
  const keep = [];
  let wilds = 0;
  let pulled = 0;
  for (const v of wants) {
    if (keep.length >= fresh.length) break;
    // Drew it anyway: keep it, no trade needed.
    const own = spare.findIndex(isN(v));
    if (own >= 0) {
      keep.push(spare.splice(own, 1)[0]);
      continue;
    }
    if (rng() >= cfg.odds) continue;
    const card = pull(s.drawPile, isN(v), rng);
    if (card) {
      keep.push(card);
      pulled++;
      continue;
    }
    // That number has run out of the draw pile: a Skip-Bo stands in.
    const ownWild = spare.findIndex(isWild);
    if (ownWild >= 0) keep.push(spare.splice(ownWild, 1)[0]);
    else if (wilds < cfg.wilds) {
      const wild = pull(s.drawPile, isWild, rng);
      if (wild) {
        keep.push(wild);
        wilds++;
        pulled++;
      }
    }
  }
  // The rest of the hand is what Z really drew. Each card brought in from the
  // pile sends one drawn card back, to a random place in it.
  const back = spare.splice(spare.length - pulled, pulled);
  tuckIn(s.drawPile, back, rng);
  const hand = [...keep, ...spare];
  // Shuffle so the helped cards don't always sit in the same spots.
  for (let i = hand.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [hand[i], hand[j]] = [hand[j], hand[i]];
  }
  return hand;
}

// After any change to the game, re-chooses the cards a turned-on Z just drew.
// `after` is a fresh state from the engine and is changed in place.
export function retouch(before, after, tuned, rng = Math.random) {
  const z = tuner(after);
  if (!z || !tuned[z.id]) return after;
  const drawn = after.moves
    .filter((m) => m.m > (before ? before.moveNo : 0) && m.player === z.id && m.draw)
    .reduce((t, m) => t + m.draw, 0);
  if (!drawn || drawn > HAND_SIZE) return after;
  // A refill always adds its cards to the end of the hand.
  const fresh = z.hand.splice(z.hand.length - drawn, drawn);
  z.hand.push(...choose(after, z, fresh, rng));
  return after;
}
