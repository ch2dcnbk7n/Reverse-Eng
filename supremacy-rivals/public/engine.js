// Supremacy Rivals rules engine. Pure functions over a plain JSON game state,
// shared by the browser, the Netlify function and the bots. Every action
// returns a new state or throws a GameError whose message is safe to show.
//
// A turn: roll the dice and move; land and resolve the space (buy it or send
// it to auction, pay rent or tax, draw a card); then build, mortgage or trade
// and end the turn, or roll again after doubles. Three doubles in a row, or
// the Busted! corner, sends you to the Holding Cell.
import {
  BOARD_SIZE, PAYDAY, CELL, BAIL, SPACES, DECKS, TOKENS, PLAYER_COLORS, DISTRICTS,
  isProperty, districtLots, METROS, UTILITIES, PROPERTIES,
} from "./board.js";

export * from "./board.js";

export const MAX_PLAYERS = 6;
export const START_CASH = 1500;
export const FAST_ROUNDS = 12;
export const FAST_DEAL = 2; // properties dealt to each player in a fast game
export const MIN_RAISE = 10;
export const OFFERS_PER_TURN = 3;

export class GameError extends Error {}
const fail = (msg) => {
  throw new GameError(msg);
};
const clone = (s) => JSON.parse(JSON.stringify(s));
const money = (n) => `$${n}`;

export function shuffle(items, rng = Math.random) {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- setup ----------

export function createGame(hostId, hostName) {
  return {
    v: 1,
    seq: 0,
    status: "lobby",
    host: hostId,
    mode: "full",
    players: [newPlayer(hostId, hostName, 0)],
    props: {},
    turn: 0,
    round: 1,
    phase: "roll",
    dice: null,
    again: false,
    doubles: 0,
    offer: null,
    auction: null,
    debt: null,
    trade: null,
    card: null,
    decks: { news: [], lucky: [] },
    winners: [],
    events: [],
    eventNo: 0,
    log: [],
  };
}

function newPlayer(id, name, seat, bot = false) {
  const clean = String(name || "").trim().slice(0, 20);
  if (!clean) fail("Enter a name to join.");
  return {
    id,
    name: clean,
    bot,
    token: TOKENS[seat % TOKENS.length].id,
    color: PLAYER_COLORS[seat % PLAYER_COLORS.length],
    cash: START_CASH,
    pos: 0,
    inCell: false,
    cellTries: 0,
    freeCards: 0,
    out: false,
    wins: 0,
  };
}

function log(s, text) {
  s.log.push(text);
  if (s.log.length > 40) s.log.splice(0, s.log.length - 40);
}

// Recent things worth animating: dice rolls, moves, money changing hands.
function event(s, e) {
  s.eventNo += 1;
  s.events.push({ n: s.eventNo, ...e });
  if (s.events.length > 30) s.events.splice(0, s.events.length - 30);
}

const finish = (s) => {
  s.seq += 1;
  return s;
};

const freeSeat = (s) => {
  const used = new Set(s.players.map((p) => p.token));
  return TOKENS.findIndex((t) => !used.has(t.id));
};

export function addPlayer(state, id, name) {
  if (state.players.some((p) => p.id === id)) return state;
  if (state.status !== "lobby") fail("This game has already started.");
  if (state.players.length >= MAX_PLAYERS) fail(`This game is full (${MAX_PLAYERS} players).`);
  const s = clone(state);
  const p = newPlayer(id, name, freeSeat(s));
  p.color = PLAYER_COLORS[s.players.length % PLAYER_COLORS.length];
  s.players.push(p);
  log(s, `${p.name} joined.`);
  return finish(s);
}

const BOT_NAMES = ["Mayor Mo", "Rita Realty", "Big Bricks", "Penny", "Landlord Lou", "Skyler"];

export function addBot(state, byId) {
  if (state.status !== "lobby") fail("Bots can only join before the game starts.");
  if (byId !== state.host) fail("Only the host can add bots.");
  if (state.players.length >= MAX_PLAYERS) fail(`The table is full (${MAX_PLAYERS} players).`);
  const s = clone(state);
  const taken = new Set(s.players.map((p) => p.name));
  const name = BOT_NAMES.find((n) => !taken.has(n)) || `Bot ${s.players.length + 1}`;
  let n = 1;
  while (s.players.some((p) => p.id === `bot_${n}`)) n++;
  const p = newPlayer(`bot_${n}`, name, freeSeat(s), true);
  p.color = PLAYER_COLORS[s.players.length % PLAYER_COLORS.length];
  s.players.push(p);
  log(s, `${name} (bot) sat down.`);
  return finish(s);
}

export function removePlayer(state, byId, id) {
  if (state.status !== "lobby") fail("Players can only leave before the game starts.");
  if (byId !== id && byId !== state.host) fail("Only the host can remove other players.");
  const s = clone(state);
  const p = s.players.find((x) => x.id === id);
  if (!p) return state;
  s.players = s.players.filter((x) => x.id !== id);
  s.players.forEach((x, i) => (x.color = PLAYER_COLORS[i % PLAYER_COLORS.length]));
  const humans = s.players.filter((x) => !x.bot);
  if (s.host === id && humans.length) s.host = humans[0].id;
  log(s, `${p.name} left.`);
  return finish(s);
}

export function setMode(state, byId, mode) {
  if (state.status !== "lobby") fail("The game mode is set before the game starts.");
  if (byId !== state.host) fail("Only the host can change the game mode.");
  if (!["full", "fast"].includes(mode)) fail("Pick the full game or the fast game.");
  const s = clone(state);
  s.mode = mode;
  return finish(s);
}

export function setToken(state, byId, token) {
  if (state.status !== "lobby") fail("Pick your piece before the game starts.");
  if (!TOKENS.some((t) => t.id === token)) fail("That piece doesn't exist.");
  const owner = state.players.find((p) => p.token === token);
  if (owner && owner.id !== byId) fail(`${owner.name} already has that piece.`);
  const s = clone(state);
  const p = s.players.find((x) => x.id === byId);
  if (!p) fail("You're not in this game.");
  p.token = token;
  return finish(s);
}

export function startGame(state, byId, rng = Math.random) {
  if (state.status !== "lobby") fail("The game has already started.");
  if (byId !== state.host) fail("Only the host can start the game.");
  if (state.players.length < 2) fail("You need at least 2 players to start.");
  const s = clone(state);
  deal(s, rng);
  return finish(s);
}

function deal(s, rng) {
  s.status = "playing";
  s.props = {};
  s.round = 1;
  s.phase = "roll";
  s.dice = null;
  s.again = false;
  s.doubles = 0;
  s.offer = s.auction = s.debt = s.trade = s.card = null;
  s.winners = [];
  s.decks = { news: shuffle(DECKS.news.map((_, i) => i), rng), lucky: shuffle(DECKS.lucky.map((_, i) => i), rng) };
  for (const p of s.players) Object.assign(p, { cash: START_CASH, pos: 0, inCell: false, cellTries: 0, freeCards: 0, out: false });
  s.turn = Math.floor(rng() * s.players.length);
  s.maxRounds = s.mode === "fast" ? FAST_ROUNDS : null;
  if (s.mode === "fast") {
    // Deal each player a couple of lots so the board fills up fast.
    const lots = shuffle(PROPERTIES.filter((i) => SPACES[i].kind === "lot"), rng);
    for (let k = 0; k < FAST_DEAL; k++) for (const p of s.players) s.props[lots.pop()] = { owner: p.id, houses: 0, mortgaged: false };
    log(s, `Fast game: ${FAST_ROUNDS} rounds, ${FAST_DEAL} properties each to start. Richest player wins.`);
  } else {
    log(s, "Full game: last player standing wins.");
  }
  log(s, `${s.players[s.turn].name} goes first.`);
}

// ---------- helpers ----------

const playerOf = (s, id) => s.players.find((p) => p.id === id);
const current = (s) => s.players[s.turn];
const prop = (s, i) => s.props[i] || null;
const ownerOf = (s, i) => s.props[i]?.owner || null;

export function ownsDistrict(s, playerId, district) {
  return districtLots(district).every((i) => ownerOf(s, i) === playerId);
}

export function rentFor(s, i, diceTotal = 7) {
  const p = prop(s, i);
  if (!p || p.mortgaged) return 0;
  const sp = SPACES[i];
  if (sp.kind === "lot") {
    if (p.houses > 0) return sp.rent[p.houses];
    return ownsDistrict(s, p.owner, sp.district) ? sp.rent[0] * 2 : sp.rent[0];
  }
  if (sp.kind === "metro") {
    const n = METROS.filter((m) => ownerOf(s, m) === p.owner).length;
    return 25 * 2 ** (n - 1);
  }
  const both = UTILITIES.every((u) => ownerOf(s, u) === p.owner);
  return diceTotal * (both ? 10 : 4);
}

export const mortgageValue = (i) => SPACES[i].price / 2;
export const unmortgageCost = (i) => Math.ceil((SPACES[i].price / 2) * 1.1);

// What a player is worth: cash, properties (half if mortgaged) and buildings.
export function netWorth(s, playerId) {
  const p = playerOf(s, playerId);
  if (!p || p.out) return 0;
  let total = p.cash;
  for (const [k, pr] of Object.entries(s.props)) {
    if (pr.owner !== playerId) continue;
    const sp = SPACES[k];
    total += pr.mortgaged ? sp.price / 2 : sp.price;
    if (sp.kind === "lot") total += pr.houses * DISTRICTS[sp.district].house;
  }
  return total;
}

// Cash a player could raise right now by selling every building and
// mortgaging every property.
export function liquidValue(s, playerId) {
  const p = playerOf(s, playerId);
  let total = p.cash;
  for (const [k, pr] of Object.entries(s.props)) {
    if (pr.owner !== playerId) continue;
    const sp = SPACES[k];
    if (sp.kind === "lot") total += (pr.houses * DISTRICTS[sp.district].house) / 2;
    if (!pr.mortgaged) total += sp.price / 2;
  }
  return total;
}

// ---------- money ----------

// The current player owes `amount` to `to` (a player id) or the bank (null).
// Paid at once when they can; otherwise they must raise the cash or go bankrupt.
function charge(s, p, to, amount, why) {
  if (amount <= 0) return;
  if (p.cash >= amount) {
    p.cash -= amount;
    if (to) playerOf(s, to).cash += amount;
    event(s, { kind: "pay", from: p.id, to, amount });
    log(s, `${p.name} paid ${money(amount)}${to ? ` to ${playerOf(s, to).name}` : ""}${why ? ` (${why})` : ""}.`);
    return;
  }
  s.debt = { player: p.id, to, amount, why: why || "" };
  s.phase = "debt";
  log(s, `${p.name} owes ${money(amount)}${to ? ` to ${playerOf(s, to).name}` : ""} and must raise cash.`);
}

function collect(s, p, amount, why) {
  p.cash += amount;
  event(s, { kind: "pay", from: null, to: p.id, amount });
  log(s, `${p.name} collected ${money(amount)}${why ? ` (${why})` : ""}.`);
}

// ---------- moving ----------

function moveTo(s, p, to, { passPay = true, walk = true } = {}) {
  const from = p.pos;
  if (passPay && to < from) collect(s, p, PAYDAY, "passed Payday");
  p.pos = to;
  event(s, { kind: "move", player: p.id, from, to, walk });
}

function sendToCell(s, p, why) {
  const from = p.pos;
  p.pos = CELL;
  p.inCell = true;
  p.cellTries = 0;
  s.again = false;
  s.doubles = 0;
  event(s, { kind: "move", player: p.id, from, to: CELL, walk: false });
  log(s, `${p.name} went to the Holding Cell${why ? ` (${why})` : ""}.`);
}

// Resolves the space the current player just landed on.
function land(s, p) {
  const i = p.pos;
  const sp = SPACES[i];
  s.phase = "manage";
  if (sp.kind === "busted") return sendToCell(s, p, "busted");
  if (sp.kind === "tax") return charge(s, p, null, sp.amount, "City Tax");
  if (sp.kind === "news" || sp.kind === "lucky") return drawCard(s, p, sp.kind);
  if (!isProperty(i)) return;
  const pr = prop(s, i);
  if (!pr) {
    s.offer = i;
    s.phase = "buy";
    return;
  }
  if (pr.owner === p.id || pr.mortgaged) return;
  const total = s.dice ? s.dice[0] + s.dice[1] : 7;
  charge(s, p, pr.owner, rentFor(s, i, total), `rent on ${sp.name}`);
}

function drawCard(s, p, deck) {
  if (!s.decks[deck].length) s.decks[deck] = DECKS[deck].map((_, k) => k);
  const k = s.decks[deck].shift();
  const card = DECKS[deck][k];
  // Keep-cards leave the deck until used; everything else goes to the bottom.
  if (!card.free) s.decks[deck].push(k);
  s.card = { deck, index: k, player: p.id, n: s.eventNo + 1 };
  event(s, { kind: "card", player: p.id, deck, index: k });
  log(s, `${p.name} drew ${deck === "news" ? "City News" : "Lucky Break"}: “${card.text}”`);
  if (card.cash > 0) return collect(s, p, card.cash);
  if (card.cash < 0) return charge(s, p, null, -card.cash, "card");
  if (card.free) {
    p.freeCards += 1;
    return;
  }
  if (card.cell) return sendToCell(s, p);
  if (card.repairs) {
    let cost = 0;
    for (const pr of Object.values(s.props)) {
      if (pr.owner !== p.id) continue;
      cost += pr.houses === 5 ? card.repairs[1] : pr.houses * card.repairs[0];
    }
    return charge(s, p, null, cost, "repairs");
  }
  if (card.back) {
    moveTo(s, p, (p.pos - card.back + BOARD_SIZE) % BOARD_SIZE, { passPay: false, walk: true });
    return land(s, p);
  }
  if (card.to !== undefined) {
    moveTo(s, p, card.to, { walk: false });
    return land(s, p);
  }
  if (card.nearest === "metro") {
    const to = METROS.find((m) => m > p.pos) ?? METROS[0];
    moveTo(s, p, to, { walk: false });
    return land(s, p);
  }
}

// ---------- turn actions ----------

function mustBeCurrent(state, playerId) {
  if (state.status !== "playing") fail("The game isn't in progress.");
  const p = current(state);
  if (p.id !== playerId) fail(`It's ${p.name}'s turn.`);
  if (state.trade) fail("Answer the trade offer first.");
}

export function roll(state, playerId, rng = Math.random) {
  mustBeCurrent(state, playerId);
  if (state.phase !== "roll" && !(state.phase === "manage" && state.again)) fail("You've already rolled. End your turn.");
  const s = clone(state);
  const p = current(s);
  const d = [1 + Math.floor(rng() * 6), 1 + Math.floor(rng() * 6)];
  const doubles = d[0] === d[1];
  s.dice = d;
  s.card = null;
  s.again = false;
  event(s, { kind: "dice", player: p.id, dice: d });

  if (p.inCell) {
    if (doubles) {
      p.inCell = false;
      p.cellTries = 0;
      log(s, `${p.name} rolled doubles (${d[0]}+${d[1]}) and left the Holding Cell.`);
    } else {
      p.cellTries += 1;
      if (p.cellTries < 3) {
        log(s, `${p.name} rolled ${d[0]}+${d[1]}: no doubles, still in the Holding Cell.`);
        s.phase = "manage";
        return finish(s);
      }
      p.inCell = false;
      p.cellTries = 0;
      log(s, `${p.name} rolled ${d[0]}+${d[1]} on the third try and pays ${money(BAIL)} bail.`);
      charge(s, p, null, BAIL, "bail");
      if (s.phase === "debt") {
        s.debt.then = { move: d[0] + d[1] };
        return finish(s);
      }
    }
    moveTo(s, p, (p.pos + d[0] + d[1]) % BOARD_SIZE);
    land(s, p);
    return finish(s);
  }

  s.doubles = doubles ? s.doubles + 1 : 0;
  if (s.doubles === 3) {
    log(s, `${p.name} rolled three doubles in a row.`);
    sendToCell(s, p, "speeding");
    s.phase = "manage";
    return finish(s);
  }
  log(s, `${p.name} rolled ${d[0]}+${d[1]}${doubles ? " (doubles)" : ""}.`);
  moveTo(s, p, (p.pos + d[0] + d[1]) % BOARD_SIZE);
  land(s, p);
  if (doubles && !p.inCell) s.again = true;
  return finish(s);
}

export function payBail(state, playerId) {
  mustBeCurrent(state, playerId);
  const p0 = current(state);
  if (!p0.inCell) fail("You're not in the Holding Cell.");
  if (state.phase !== "roll") fail("Pay before you roll.");
  if (p0.cash < BAIL) fail(`Bail is ${money(BAIL)}. Raise some cash first.`);
  const s = clone(state);
  const p = current(s);
  p.cash -= BAIL;
  p.inCell = false;
  p.cellTries = 0;
  event(s, { kind: "pay", from: p.id, to: null, amount: BAIL });
  log(s, `${p.name} paid ${money(BAIL)} bail.`);
  return finish(s);
}

export function useFreeCard(state, playerId) {
  mustBeCurrent(state, playerId);
  const p0 = current(state);
  if (!p0.inCell) fail("You're not in the Holding Cell.");
  if (!p0.freeCards) fail("You don't have a card to leave the Holding Cell.");
  if (state.phase !== "roll") fail("Use it before you roll.");
  const s = clone(state);
  const p = current(s);
  p.freeCards -= 1;
  p.inCell = false;
  p.cellTries = 0;
  // The card goes back under whichever deck it's missing from.
  const news = DECKS.news.findIndex((c) => c.free);
  if (!s.decks.news.includes(news)) s.decks.news.push(news);
  else s.decks.lucky.push(DECKS.lucky.findIndex((c) => c.free));
  log(s, `${p.name} used a card to leave the Holding Cell.`);
  return finish(s);
}

export function buy(state, playerId) {
  mustBeCurrent(state, playerId);
  if (state.phase !== "buy") fail("There's nothing to buy right now.");
  const sp = SPACES[state.offer];
  if (current(state).cash < sp.price) fail(`You need ${money(sp.price)} to buy ${sp.name}. Raise cash or send it to auction.`);
  const s = clone(state);
  const p = current(s);
  p.cash -= sp.price;
  s.props[s.offer] = { owner: p.id, houses: 0, mortgaged: false };
  event(s, { kind: "buy", player: p.id, space: s.offer, amount: sp.price });
  log(s, `${p.name} bought ${sp.name} for ${money(sp.price)}.`);
  s.offer = null;
  s.phase = "manage";
  return finish(s);
}

// Declining a property puts it up for auction among everyone still playing.
export function decline(state, playerId) {
  mustBeCurrent(state, playerId);
  if (state.phase !== "buy") fail("There's nothing to buy right now.");
  const s = clone(state);
  const order = [];
  for (let k = 0; k < s.players.length; k++) {
    const p = s.players[(s.turn + k) % s.players.length];
    if (!p.out) order.push(p.id);
  }
  s.auction = { space: s.offer, bid: 0, leader: null, bidders: order, at: 0 };
  s.offer = null;
  s.phase = "auction";
  log(s, `${SPACES[s.auction.space].name} is up for auction.`);
  return finish(s);
}

function auctionTurn(s) {
  return s.auction.bidders[s.auction.at % s.auction.bidders.length];
}

function auctionNext(s) {
  const a = s.auction;
  // Over once the leader is the only bidder left, or nobody is left.
  if (!a.bidders.length || (a.bidders.length === 1 && a.leader === a.bidders[0])) {
    if (a.leader) {
      const w = playerOf(s, a.leader);
      w.cash -= a.bid;
      s.props[a.space] = { owner: w.id, houses: 0, mortgaged: false };
      event(s, { kind: "buy", player: w.id, space: a.space, amount: a.bid });
      log(s, `${w.name} won ${SPACES[a.space].name} at auction for ${money(a.bid)}.`);
    } else {
      log(s, `Nobody bid on ${SPACES[a.space].name}.`);
    }
    s.auction = null;
    s.phase = "manage";
    // The player whose turn it was may have left during the auction.
    if (current(s).out) nextTurn(s);
    return;
  }
  a.at %= a.bidders.length;
}

export function bid(state, playerId, amount) {
  if (state.phase !== "auction") fail("There's no auction on.");
  if (auctionTurn(state) !== playerId) fail("Wait for your turn to bid.");
  const a0 = state.auction;
  const amt = Math.floor(Number(amount));
  if (!Number.isFinite(amt) || amt < Math.max(MIN_RAISE, a0.bid + (a0.leader ? MIN_RAISE : 0))) fail(`Bid at least ${money(Math.max(MIN_RAISE, a0.bid + MIN_RAISE))}.`);
  if (amt > playerOf(state, playerId).cash) fail("You don't have that much cash.");
  const s = clone(state);
  const a = s.auction;
  a.bid = amt;
  a.leader = playerId;
  a.at += 1;
  log(s, `${playerOf(s, playerId).name} bid ${money(amt)}.`);
  auctionNext(s);
  return finish(s);
}

export function passBid(state, playerId) {
  if (state.phase !== "auction") fail("There's no auction on.");
  if (auctionTurn(state) !== playerId) fail("Wait for your turn to bid.");
  const s = clone(state);
  const a = s.auction;
  a.bidders.splice(a.at, 1);
  log(s, `${playerOf(s, playerId).name} passed.`);
  auctionNext(s);
  return finish(s);
}

// ---------- building and mortgages ----------

function mayManage(state, playerId, { selling = false } = {}) {
  if (state.status !== "playing") fail("The game isn't in progress.");
  if (state.phase === "debt" && state.debt.player === playerId) {
    if (!selling) fail("Raise the cash you owe first.");
    return;
  }
  mustBeCurrent(state, playerId);
  // Raising cash is fine while deciding whether to buy.
  if (selling && state.phase === "buy") return;
  if (!["roll", "manage"].includes(state.phase)) fail("Finish what's happening on the board first.");
}

function ownLot(state, playerId, i) {
  const sp = SPACES[i];
  const pr = state.props[i];
  if (!sp || !pr || pr.owner !== playerId) fail("You don't own that.");
  return { sp, pr };
}

export function build(state, playerId, i) {
  mayManage(state, playerId);
  const { sp, pr } = ownLot(state, playerId, i);
  if (sp.kind !== "lot") fail("You can only build on district lots.");
  if (!ownsDistrict(state, playerId, sp.district)) fail(`Own all of ${DISTRICTS[sp.district].name} to build there.`);
  const lots = districtLots(sp.district);
  if (lots.some((k) => state.props[k].mortgaged)) fail("Pay off the mortgages in this district first.");
  if (pr.houses >= 5) fail("That lot already has a tower.");
  if (pr.houses > Math.min(...lots.map((k) => state.props[k].houses))) fail("Build evenly: add to the other lots in the district first.");
  const cost = DISTRICTS[sp.district].house;
  if (playerOf(state, playerId).cash < cost) fail(`Building costs ${money(cost)}.`);
  const s = clone(state);
  s.props[i].houses += 1;
  playerOf(s, playerId).cash -= cost;
  event(s, { kind: "build", player: playerId, space: i });
  log(s, `${playerOf(s, playerId).name} built ${s.props[i].houses === 5 ? "a tower" : "a house"} on ${sp.name}.`);
  return finish(s);
}

export function sell(state, playerId, i) {
  mayManage(state, playerId, { selling: true });
  const { sp, pr } = ownLot(state, playerId, i);
  if (sp.kind !== "lot" || !pr.houses) fail("There's nothing built there.");
  const lots = districtLots(sp.district);
  if (pr.houses < Math.max(...lots.map((k) => state.props[k].houses))) fail("Sell evenly: sell from the taller lots first.");
  const s = clone(state);
  s.props[i].houses -= 1;
  const back = DISTRICTS[sp.district].house / 2;
  playerOf(s, playerId).cash += back;
  log(s, `${playerOf(s, playerId).name} sold a building on ${sp.name} for ${money(back)}.`);
  return finish(s);
}

export function mortgage(state, playerId, i) {
  mayManage(state, playerId, { selling: true });
  const { sp, pr } = ownLot(state, playerId, i);
  if (pr.mortgaged) fail("That's already mortgaged.");
  if (sp.kind === "lot" && districtLots(sp.district).some((k) => state.props[k]?.houses)) fail("Sell the buildings in this district first.");
  const s = clone(state);
  s.props[i].mortgaged = true;
  playerOf(s, playerId).cash += mortgageValue(i);
  log(s, `${playerOf(s, playerId).name} mortgaged ${sp.name} for ${money(mortgageValue(i))}.`);
  return finish(s);
}

export function unmortgage(state, playerId, i) {
  mayManage(state, playerId);
  const { sp, pr } = ownLot(state, playerId, i);
  if (!pr.mortgaged) fail("That isn't mortgaged.");
  const cost = unmortgageCost(i);
  if (playerOf(state, playerId).cash < cost) fail(`Paying it off costs ${money(cost)}.`);
  const s = clone(state);
  s.props[i].mortgaged = false;
  playerOf(s, playerId).cash -= cost;
  log(s, `${playerOf(s, playerId).name} paid off the mortgage on ${sp.name}.`);
  return finish(s);
}

// ---------- debts and bankruptcy ----------

export function payDebt(state, playerId, rng = Math.random) {
  if (state.phase !== "debt" || state.debt.player !== playerId) fail("You don't owe anything.");
  const d = state.debt;
  if (playerOf(state, playerId).cash < d.amount) fail(`You need ${money(d.amount)}. Sell buildings or mortgage properties to raise it.`);
  const s = clone(state);
  const p = playerOf(s, playerId);
  const then = s.debt.then;
  s.debt = null;
  s.phase = "manage";
  charge(s, p, d.to, d.amount, d.why);
  if (then && then.move) {
    moveTo(s, p, (p.pos + then.move) % BOARD_SIZE);
    land(s, p);
  }
  return finish(s);
}

// Hands everything to the creditor (or back to the bank) and leaves the game.
function goOut(s, p, to) {
  const creditor = to ? playerOf(s, to) : null;
  for (const [k, pr] of Object.entries(s.props)) {
    if (pr.owner !== p.id) continue;
    const sp = SPACES[k];
    if (sp.kind === "lot" && pr.houses) p.cash += (pr.houses * DISTRICTS[sp.district].house) / 2;
    if (creditor) s.props[k] = { owner: creditor.id, houses: 0, mortgaged: pr.mortgaged };
    else delete s.props[k];
  }
  if (creditor) {
    creditor.cash += p.cash;
    creditor.freeCards += p.freeCards;
  }
  p.cash = 0;
  p.freeCards = 0;
  p.out = true;
  p.inCell = false;
  if (s.trade && (s.trade.from === p.id || s.trade.to === p.id)) s.trade = null;
  if (s.auction) {
    const a = s.auction;
    const at = a.bidders.indexOf(p.id);
    if (at >= 0) {
      a.bidders.splice(at, 1);
      if (at < a.at) a.at -= 1;
    }
    if (a.leader === p.id) {
      a.leader = null;
      a.bid = 0;
    }
  }
}

function checkWinner(s) {
  const left = s.players.filter((p) => !p.out);
  if (left.length === 1) {
    s.status = "finished";
    s.winners = [left[0].id];
    left[0].wins += 1;
    s.phase = "over";
    log(s, `${left[0].name} wins the city!`);
    return true;
  }
  return false;
}

export function bankrupt(state, playerId, rng = Math.random) {
  if (state.phase !== "debt" || state.debt.player !== playerId) fail("You can only go bankrupt when you can't pay a debt.");
  const s = clone(state);
  const p = playerOf(s, playerId);
  const to = s.debt.to;
  s.debt = null;
  goOut(s, p, to);
  log(s, `${p.name} went bankrupt${to ? ` to ${playerOf(s, to).name}` : ""}.`);
  if (checkWinner(s)) return finish(s);
  nextTurn(s);
  return finish(s);
}

// Leave a game in progress: like going bankrupt to the bank.
export function resign(state, playerId) {
  if (state.status !== "playing") fail("The game isn't in progress.");
  const s = clone(state);
  const p = playerOf(s, playerId);
  if (!p || p.out) fail("You're not playing.");
  const wasTurn = current(s).id === p.id;
  if (s.debt && s.debt.player === p.id) s.debt = null;
  goOut(s, p, null);
  log(s, `${p.name} left the game.`);
  if (checkWinner(s)) return finish(s);
  if (s.auction) auctionNext(s);
  if (wasTurn) {
    s.offer = null;
    if (s.phase !== "auction") nextTurn(s);
  }
  return finish(s);
}

// ---------- trades ----------

function checkSide(state, playerId, side) {
  const p = playerOf(state, playerId);
  const cash = Math.floor(Number(side.cash) || 0);
  if (cash < 0) fail("Amounts can't be negative.");
  if (cash > p.cash) fail(`${p.name} doesn't have ${money(cash)}.`);
  const spaces = [...new Set((side.spaces || []).map(Number))];
  for (const i of spaces) {
    if (state.props[i]?.owner !== playerId) fail(`${p.name} doesn't own ${SPACES[i]?.name || "that"}.`);
    const sp = SPACES[i];
    if (sp.kind === "lot" && districtLots(sp.district).some((k) => state.props[k]?.houses)) fail(`Sell the buildings in ${DISTRICTS[sp.district].name} before trading there.`);
  }
  return { cash, spaces };
}

export function proposeTrade(state, playerId, to, give = {}, get = {}) {
  mustBeCurrent(state, playerId);
  if (!["roll", "manage"].includes(state.phase)) fail("Finish what's happening on the board first.");
  const other = playerOf(state, to);
  if (!other || other.out || to === playerId) fail("Pick someone still playing to trade with.");
  const g = checkSide(state, playerId, give);
  const w = checkSide(state, to, get);
  if (!g.cash && !g.spaces.length && !w.cash && !w.spaces.length) fail("Put something in the trade.");
  if ((state.offers || 0) >= OFFERS_PER_TURN) fail(`You can make ${OFFERS_PER_TURN} offers a turn.`);
  const s = clone(state);
  s.offers = (s.offers || 0) + 1;
  s.trade = { from: playerId, to, give: g, get: w, n: s.eventNo + 1 };
  event(s, { kind: "trade", from: playerId, to });
  log(s, `${playerOf(s, playerId).name} offered ${other.name} a trade.`);
  return finish(s);
}

export function answerTrade(state, playerId, accept) {
  const t = state.trade;
  if (!t) fail("There's no trade offer.");
  if (t.to !== playerId) fail("That offer isn't for you.");
  const s = clone(state);
  s.trade = null;
  if (!accept) {
    log(s, `${playerOf(s, playerId).name} turned the trade down.`);
    return finish(s);
  }
  const g = checkSide(state, t.from, t.give);
  const w = checkSide(state, t.to, t.get);
  const a = playerOf(s, t.from);
  const b = playerOf(s, t.to);
  a.cash += w.cash - g.cash;
  b.cash += g.cash - w.cash;
  for (const i of g.spaces) s.props[i].owner = b.id;
  for (const i of w.spaces) s.props[i].owner = a.id;
  event(s, { kind: "traded", from: a.id, to: b.id });
  log(s, `${b.name} accepted ${a.name}'s trade.`);
  return finish(s);
}

export function cancelTrade(state, playerId) {
  if (!state.trade || state.trade.from !== playerId) fail("You have no open offer.");
  const s = clone(state);
  s.trade = null;
  log(s, `${playerOf(s, playerId).name} withdrew the trade offer.`);
  return finish(s);
}

// ---------- ending turns ----------

function nextTurn(s) {
  const n = s.players.length;
  let k = s.turn;
  do k = (k + 1) % n;
  while (s.players[k].out);
  // A round ends each time play wraps around the table.
  if (k <= s.turn) s.round += 1;
  s.turn = k;
  s.phase = "roll";
  s.again = false;
  s.doubles = 0;
  s.offer = null;
  s.card = null;
  s.offers = 0;
  if (s.maxRounds && s.round > s.maxRounds) endByWorth(s);
}

function endByWorth(s) {
  const alive = s.players.filter((p) => !p.out);
  const best = Math.max(...alive.map((p) => netWorth(s, p.id)));
  s.winners = alive.filter((p) => netWorth(s, p.id) === best).map((p) => p.id);
  for (const p of s.players) if (s.winners.includes(p.id)) p.wins += 1;
  s.status = "finished";
  s.phase = "over";
  s.round = s.maxRounds;
  log(s, `Time's up! ${s.winners.map((id) => playerOf(s, id).name).join(" & ")} ${s.winners.length > 1 ? "share" : "wins"} with ${money(best)}.`);
}

export function endTurn(state, playerId) {
  mustBeCurrent(state, playerId);
  if (state.phase === "roll") fail("Roll the dice first.");
  if (state.phase !== "manage") fail("Finish what's happening on the board first.");
  if (state.again) fail("You rolled doubles: roll again.");
  const s = clone(state);
  nextTurn(s);
  return finish(s);
}

export function restart(state, byId, rng = Math.random) {
  if (state.status !== "finished") fail("The game isn't over yet.");
  if (!state.players.some((p) => p.id === byId)) fail("You're not in this game.");
  const s = clone(state);
  deal(s, rng);
  return finish(s);
}

// ---------- dispatch and views ----------

export function applyAction(state, playerId, action, rng = Math.random) {
  const a = action || {};
  switch (a.type) {
    case "join":
      return addPlayer(state, playerId, a.name);
    case "leave":
      return state.status === "lobby" ? removePlayer(state, playerId, a.playerId || playerId) : resign(state, playerId);
    case "addBot":
      return addBot(state, playerId);
    case "mode":
      return setMode(state, playerId, a.mode);
    case "token":
      return setToken(state, playerId, a.token);
    case "start":
      return startGame(state, playerId, rng);
    case "roll":
      return roll(state, playerId, rng);
    case "bail":
      return payBail(state, playerId);
    case "useCard":
      return useFreeCard(state, playerId);
    case "buy":
      return buy(state, playerId);
    case "decline":
      return decline(state, playerId);
    case "bid":
      return bid(state, playerId, a.amount);
    case "pass":
      return passBid(state, playerId);
    case "build":
      return build(state, playerId, Number(a.space));
    case "sell":
      return sell(state, playerId, Number(a.space));
    case "mortgage":
      return mortgage(state, playerId, Number(a.space));
    case "unmortgage":
      return unmortgage(state, playerId, Number(a.space));
    case "payDebt":
      return payDebt(state, playerId, rng);
    case "bankrupt":
      return bankrupt(state, playerId, rng);
    case "trade":
      return proposeTrade(state, playerId, a.to, a.give, a.get);
    case "acceptTrade":
      return answerTrade(state, playerId, true);
    case "declineTrade":
      return answerTrade(state, playerId, false);
    case "cancelTrade":
      return cancelTrade(state, playerId);
    case "endTurn":
      return endTurn(state, playerId);
    case "restart":
      return restart(state, playerId, rng);
    default:
      fail("Unknown action.");
  }
}

// Who has to act next (the auction bidder, the trade partner, the debtor or
// the player whose turn it is).
export function actorOf(state) {
  if (state.status !== "playing") return null;
  if (state.trade) return state.trade.to;
  if (state.phase === "auction") return auctionTurn(state);
  if (state.phase === "debt") return state.debt.player;
  return current(state).id;
}

// Everything is public except the order of the card decks.
export function viewFor(state, playerId) {
  return { ...state, decks: undefined, actor: actorOf(state), me: playerId };
}
