// Computer players. A bot makes one move at a time through the same engine
// actions a person uses, so others can follow along and a bot can never break
// a rule. It buys what it can afford while keeping a cash cushion, chases
// whole districts, builds when it can, raises cash sensibly when it owes, and
// accepts trades that leave it better off.
import {
  SPACES, DISTRICTS, applyAction, actorOf, ownsDistrict, districtLots, rentFor, unmortgageCost, MIN_RAISE,
} from "./engine.js";

export const BOT_DELAY_MS = 750;

export function botToMove(state) {
  const id = actorOf(state);
  return !!id && !!state.players.find((p) => p.id === id)?.bot;
}

const me = (s, id) => s.players.find((p) => p.id === id);
const mine = (s, id) => Object.keys(s.props).map(Number).filter((i) => s.props[i].owner === id);

// Cash a bot likes to keep in hand: enough to survive a bad rent.
function cushion(s, id) {
  const threats = Object.keys(s.props).map(Number).filter((i) => s.props[i].owner !== id).map((i) => rentFor(s, i));
  return Math.min(400, Math.max(100, ...threats.map((r) => r * 0.6)));
}

// How much a property is worth to `id`: its price, more if it completes or
// nearly completes a district they're collecting.
export function worthTo(s, id, i) {
  const sp = SPACES[i];
  let v = sp.price;
  if (sp.kind === "lot") {
    const lots = districtLots(sp.district);
    const have = lots.filter((k) => s.props[k]?.owner === id).length;
    if (have === lots.length - 1) v *= 2.2;
    else if (have >= 1) v *= 1.4;
  } else {
    const same = Object.keys(s.props).filter((k) => s.props[k].owner === id && SPACES[k].kind === sp.kind).length;
    v *= 1 + same * 0.3;
  }
  return v;
}

function chooseAction(s, id) {
  const p = me(s, id);

  if (s.trade && s.trade.to === id) {
    const t = s.trade;
    const gain = t.give.cash + t.give.spaces.reduce((a, i) => a + worthTo(s, id, i), 0);
    // Giving away a lot hurts more if it completes the other player's district.
    const loss = t.get.cash + t.get.spaces.reduce((a, i) => a + Math.max(worthTo(s, id, i), worthTo(s, t.from, i) * 0.85), 0);
    return { type: gain >= loss * 1.1 && p.cash - t.get.cash >= 50 ? "acceptTrade" : "declineTrade" };
  }

  if (s.phase === "auction") {
    const a = s.auction;
    const limit = Math.min(p.cash - 50, worthTo(s, id, a.space) * 0.9);
    const next = a.leader ? a.bid + MIN_RAISE : Math.max(MIN_RAISE, Math.round(SPACES[a.space].price * 0.4 / 10) * 10);
    return next <= limit ? { type: "bid", amount: next } : { type: "pass" };
  }

  if (s.phase === "debt") {
    if (p.cash >= s.debt.amount) return { type: "payDebt" };
    return raiseCash(s, id) || { type: "bankrupt" };
  }

  if (s.phase === "buy") {
    const sp = SPACES[s.offer];
    const keen = worthTo(s, id, s.offer) > sp.price * 1.5;
    if (p.cash >= sp.price && (p.cash - sp.price >= cushion(s, id) * 0.5 || keen)) return { type: "buy" };
    return { type: "decline" };
  }

  if (s.phase === "roll") {
    if (p.inCell) {
      if (p.freeCards) return { type: "useCard" };
      // Early on, buying freedom is worth it; later, sitting in the cell is safer.
      const unowned = s.players.length && 24 - Object.keys(s.props).length;
      if (unowned > 8 && p.cash >= 50 + cushion(s, id)) return { type: "bail" };
    }
    return improve(s, id) || dealFor(s, id) || { type: "roll" };
  }

  if (s.phase === "manage") {
    return improve(s, id) || dealFor(s, id) || { type: s.again ? "roll" : "endTurn" };
  }
  return null;
}

// Builds or pays off a mortgage when there's cash to spare.
function improve(s, id) {
  const p = me(s, id);
  const spare = p.cash - cushion(s, id);
  for (const i of mine(s, id).filter((k) => s.props[k].mortgaged)) {
    if (spare - unmortgageCost(i) > 200) return { type: "unmortgage", space: i };
  }
  const options = mine(s, id)
    .filter((i) => SPACES[i].kind === "lot" && ownsDistrict(s, id, SPACES[i].district))
    .filter((i) => {
      const lots = districtLots(SPACES[i].district);
      const pr = s.props[i];
      return pr.houses < 5 && !lots.some((k) => s.props[k].mortgaged) && pr.houses === Math.min(...lots.map((k) => s.props[k].houses));
    })
    .sort((a, b) => SPACES[b].price - SPACES[a].price);
  for (const i of options) {
    if (spare >= DISTRICTS[SPACES[i].district].house) return { type: "build", space: i };
  }
  return null;
}

// When a bot holds all but one lot of a district, it offers cash (and a
// property it doesn't need) for the missing lot. One offer per turn.
function dealFor(s, id) {
  if (s.offers) return null;
  const p = me(s, id);
  for (const d of Object.keys(DISTRICTS)) {
    const lots = districtLots(d);
    const missing = lots.filter((k) => s.props[k]?.owner !== id);
    if (missing.length !== 1) continue;
    const i = missing[0];
    const holder = s.props[i]?.owner;
    if (!holder || lots.some((k) => s.props[k]?.houses)) continue;
    const price = SPACES[i].price;
    const spare = p.cash - cushion(s, id) * 0.5;
    // Throw in a lone property the bot isn't collecting, if it has one.
    const extra = mine(s, id).find((k) => SPACES[k].kind === "lot" && SPACES[k].district !== d && !s.props[k].mortgaged &&
      districtLots(SPACES[k].district).filter((x) => s.props[x]?.owner === id).length === 1 &&
      !districtLots(SPACES[k].district).some((x) => s.props[x]?.houses));
    let cash = Math.round((price * 2.6 - (extra ? SPACES[extra].price : 0)) / 10) * 10;
    cash = Math.max(0, cash);
    if (cash > spare) continue;
    return { type: "trade", to: holder, give: { cash, spaces: extra ? [extra] : [] }, get: { spaces: [i] } };
  }
  return null;
}

// Sells buildings first (highest first, evenly), then mortgages the least
// useful property.
function raiseCash(s, id) {
  const owned = mine(s, id);
  const built = owned.filter((i) => s.props[i].houses > 0);
  if (built.length) {
    const tallest = Math.max(...built.map((i) => s.props[i].houses));
    return { type: "sell", space: built.find((i) => s.props[i].houses === tallest) };
  }
  const free = owned.filter((i) => !s.props[i].mortgaged).sort((a, b) => worthTo(s, id, a) - worthTo(s, id, b));
  return free.length ? { type: "mortgage", space: free[0] } : null;
}

export function botStep(state, rng = Math.random) {
  const id = actorOf(state);
  const action = chooseAction(state, id);
  if (!action) return state;
  return applyAction(state, id, action, rng);
}

// Never lets a bot wedge the game: if its first choice is refused, fall back
// to the simplest legal move.
export function safeBotStep(state, rng = Math.random) {
  try {
    return botStep(state, rng);
  } catch {
    const id = actorOf(state);
    for (const type of ["payDebt", "pass", "decline", "declineTrade", "roll", "endTurn", "bankrupt"]) {
      try {
        return applyAction(state, id, { type }, rng);
      } catch {}
    }
    return state;
  }
}
