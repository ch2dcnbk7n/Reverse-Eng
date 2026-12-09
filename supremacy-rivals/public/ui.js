// Supremacy Rivals UI. Renders whatever the transport reports and sends player
// actions back through it.
import {
  MAX_PLAYERS, SPACES, DISTRICTS, TOKENS, BOARD_SIZE, CELL, BAIL, PAYDAY, FAST_ROUNDS, MIN_RAISE, DECKS,
  isProperty, districtLots, ownsDistrict, rentFor, netWorth, mortgageValue, unmortgageCost,
} from "./engine.js";

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
const $ = (n) => `$${Number(n).toLocaleString("en-US")}`;
const reduceMotion = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const TOKEN_ICON = { taxi: "🚕", scooter: "🛵", bike: "🚲", bus: "🚌", skate: "🛹", copter: "🚁" };
const tokenLabel = (id) => TOKENS.find((t) => t.id === id)?.label || "";

// Small line icons for the special spaces.
const ICON = {
  metro: `<svg viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M9 20l-2 2M15 20l2 2M8 17l-1 3M16 17l1 3"/><circle cx="9" cy="14" r="1"/><circle cx="15" cy="14" r="1"/></svg>`,
  bolt: `<svg viewBox="0 0 24 24"><path d="M13 2 5 13h6l-1 9 8-11h-6z"/></svg>`,
  wifi: `<svg viewBox="0 0 24 24"><path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1.2"/></svg>`,
  news: `<svg viewBox="0 0 24 24"><rect x="3" y="4" width="15" height="16" rx="2"/><path d="M18 8h3v10a2 2 0 0 1-4 0M7 8h7M7 12h7M7 16h4"/></svg>`,
  lucky: `<svg viewBox="0 0 24 24"><path d="m12 3 2.6 5.6 6 .7-4.5 4.1 1.3 6L12 16.5 6.6 19.4l1.3-6L3.4 9.3l6-.7z"/></svg>`,
  tax: `<svg viewBox="0 0 24 24"><ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/></svg>`,
  payday: `<svg viewBox="0 0 24 24"><path d="M20 12H4m0 0 6-6m-6 6 6 6"/></svg>`,
  cell: `<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 3v18M12 3v18M16 3v18"/></svg>`,
  park: `<svg viewBox="0 0 24 24"><path d="M12 22v-6M12 2 6 11h3l-4 6h14l-4-6h3z"/></svg>`,
  busted: `<svg viewBox="0 0 24 24"><path d="M6 18v-6a6 6 0 0 1 12 0v6M4 18h16v3H4zM12 2v2M4.2 5.2l1.4 1.4M19.8 5.2l-1.4 1.4"/></svg>`,
  house: `<svg viewBox="0 0 24 24"><path d="M3 11 12 4l9 7v9H3z"/></svg>`,
  tower: `<svg viewBox="0 0 24 24"><path d="M7 22V6l5-4 5 4v16zM10 9h4M10 13h4M10 17h4"/></svg>`,
};
const icon = (name, cls = "ic") => `<span class="${cls}" aria-hidden="true">${ICON[name] || ""}</span>`;
const spaceIcon = (sp) =>
  sp.kind === "metro" ? "metro" : sp.kind === "utility" ? sp.icon : ["news", "lucky", "tax", "payday", "cell", "park", "busted"].includes(sp.kind) ? sp.kind : null;

// Where each space sits in the 9×9 grid. Payday is the bottom-right corner;
// play runs left along the bottom, up the left, along the top and down the right.
function gridOf(i) {
  if (i <= 8) return { row: 9, col: 9 - i, side: i === 0 || i === 8 ? "corner" : "bottom" };
  if (i <= 16) return { row: 9 - (i - 8), col: 1, side: i === 16 ? "corner" : "left" };
  if (i <= 24) return { row: 1, col: 1 + (i - 16), side: i === 24 ? "corner" : "top" };
  return { row: 1 + (i - 24), col: 9, side: "right" };
}

// A skyline for the middle of the board.
const SKYLINE = `<svg class="skyline" viewBox="0 0 400 90" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
  <path d="M0 90V62h18V48h14v14h10V30h22v32h8V40h16v22h12V20l14-10 14 10v42h10V52h18v10h8V34h24v28h10V44h12v18h14V8h6v-6h4v6h6v54h10V50h20v12h8V28h26v34h10V46h16v16h14V36h18v26h12v28z"/>
</svg>`;

function dieHtml(n, cls = "") {
  const pips = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] }[n] || [];
  return `<span class="die ${cls}" aria-label="${n}">${Array.from({ length: 9 }, (_, k) => `<i class="${pips.includes(k + 1) ? "on" : ""}"></i>`).join("")}</span>`;
}

function tokenHtml(p, cls = "") {
  return `<span class="token ${cls}" style="--pc:${p.color}" title="${esc(p.name)}">${TOKEN_ICON[p.token] || "●"}</span>`;
}

function createFx(layer) {
  const canvas = layer.querySelector("canvas");
  let parts = [];
  let raf = 0;
  function confetti(amount = 160) {
    if (reduceMotion()) return;
    const dpr = devicePixelRatio;
    canvas.width = innerWidth * dpr;
    canvas.height = innerHeight * dpr;
    const colors = ["#f6c343", "#e8453c", "#2f8cf0", "#28b463", "#fff"];
    for (let i = 0; i < amount; i++) {
      parts.push({ x: canvas.width * (0.2 + Math.random() * 0.6), y: canvas.height * 0.3, vx: (Math.random() - 0.5) * 22 * dpr, vy: (-6 - Math.random() * 14) * dpr, s: (5 + Math.random() * 6) * dpr, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: colors[i % colors.length], life: 0 });
    }
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function tick() {
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    parts = parts.filter((p) => p.life < 160 && p.y < canvas.height + 40);
    for (const p of parts) {
      p.life++;
      p.vy += 0.5 * devicePixelRatio;
      p.vx *= 0.985;
      p.x += p.vx;
      p.y += p.vy;
      p.r += p.vr;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.r);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.s / 2, -p.s / 3, p.s, p.s * 0.66);
      ctx.restore();
    }
    raf = parts.length ? requestAnimationFrame(tick) : 0;
  }
  return { confetti };
}

export function mountApp(root, transport) {
  const ui = { snap: { screen: "loading" }, busy: false, shown: {}, walking: {}, lastEvent: null, sheet: null, trade: null, rolling: false, b3: null };
  let flatPref = false;
  try {
    flatPref = localStorage.getItem("sr-view") === "flat";
  } catch {}
  ui.flat = flatPref;
  const use3d = () => !!ui.b3 && !ui.flat;
  // Load the 3D board in the background; the flat board shows until it's ready
  // and stays as the fallback where WebGL isn't available.
  import("./board3d.js")
    .then((m) => {
      if (!m.webglAvailable()) return;
      ui.b3 = m.createBoard3D({
        icons: ICON,
        onSpaceClick: (i) => {
          ui.sheet = { kind: "space", space: i };
          renderSheet();
        },
      });
      ui.bodyHtml = null;
      render();
    })
    .catch(() => {});

  root.innerHTML = `<main class="wrap"></main>
    <div class="sheet-layer"></div>
    <div class="toast-layer" aria-live="assertive"></div>
    <div class="fx" aria-hidden="true"><canvas></canvas></div>`;
  const main = root.querySelector("main");
  const sheetLayer = root.querySelector(".sheet-layer");
  const toastLayer = root.querySelector(".toast-layer");
  const fx = createFx(root.querySelector(".fx"));

  function setToast(msg) {
    toastLayer.innerHTML = msg ? `<div class="toast" role="alert">${esc(msg)}</div>` : "";
    clearTimeout(setToast.t);
    if (msg) setToast.t = setTimeout(() => setToast(""), 4000);
  }

  async function run(fn) {
    if (ui.busy) return;
    ui.busy = true;
    main.classList.add("busy");
    try {
      await fn();
    } catch (e) {
      setToast(e && e.message ? e.message : "Something went wrong. Try again.");
    } finally {
      ui.busy = false;
      main.classList.remove("busy");
      render();
    }
  }
  const act = (action) => run(() => transport.act(action));

  // ---------- updates ----------

  transport.init((snap) => {
    const prev = ui.snap.view;
    ui.snap = snap;
    const v = snap.view;
    if (snap.screen !== "game" || !v || v.status === "lobby") {
      ui.lastEvent = null;
      ui.shown = {};
    } else {
      animate(prev, v);
      if (v.status === "finished" && prev && prev.status !== "finished") fx.confetti(v.winners.includes(v.me) ? 260 : 120);
    }
    if (ui.sheet && ui.sheet.kind === "trade-review" && !(v && v.trade)) ui.sheet = null;
    render();
  });

  function animate(prev, v) {
    const fresh = ui.lastEvent === null ? [] : (v.events || []).filter((e) => e.n > ui.lastEvent);
    const firstLook = ui.lastEvent === null;
    ui.lastEvent = v.eventNo;
    for (const p of v.players) if (firstLook || ui.shown[p.id] === undefined) ui.shown[p.id] = p.pos;
    const roll = fresh.filter((e) => e.kind === "dice").pop();
    if (roll && use3d() && !reduceMotion()) ui.b3.roll(roll.dice);
    if (roll) {
      ui.rolling = true;
      clearTimeout(ui.rollT);
      ui.rollT = setTimeout(() => {
        ui.rolling = false;
        render();
      }, reduceMotion() ? 0 : use3d() ? 950 : 650);
    }
    // Walk each piece along the board, one space at a time, or jump it.
    const moves = fresh.filter((e) => e.kind === "move");
    for (const p of v.players) {
      const mine = moves.filter((m) => m.player === p.id);
      if (!mine.length) continue;
      const path = [];
      let at = ui.shown[p.id];
      for (const m of mine) {
        const from = m.from ?? at;
        if (m.walk && !reduceMotion()) {
          const fwd = (m.to - from + BOARD_SIZE) % BOARD_SIZE;
          const bwd = (from - m.to + BOARD_SIZE) % BOARD_SIZE;
          const back = bwd > 0 && bwd < fwd && bwd <= 3;
          const n = back ? bwd : fwd;
          if (from !== at) path.push(from);
          for (let k = 1; k <= n; k++) path.push((from + (back ? -k : k) + BOARD_SIZE) % BOARD_SIZE);
        } else path.push(m.to);
        at = m.to;
      }
      if (use3d()) {
        ui.b3.walk(p.id, path, ui.rolling ? 950 : 0);
        ui.shown[p.id] = p.pos;
      } else walk(p.id, path);
    }
  }

  function walk(pid, path) {
    clearTimeout(ui.walking[pid]);
    const delay = ui.rolling ? 600 : 0;
    const stepOnce = () => {
      if (!path.length) return;
      ui.shown[pid] = path.shift();
      placeTokens();
      ui.walking[pid] = setTimeout(stepOnce, 170);
    };
    ui.walking[pid] = setTimeout(stepOnce, delay);
  }

  // Puts each piece on the space it's shown on, fanned out if several share it.
  function placeTokens() {
    const board = main.querySelector(".board");
    if (!board) return;
    const v = ui.snap.view;
    const groups = {};
    for (const p of v.players) {
      if (p.out) continue;
      const at = ui.shown[p.id] ?? p.pos;
      (groups[at] ||= []).push(p.id);
    }
    for (const el of board.querySelectorAll(".board-token")) {
      const pid = el.dataset.pid;
      const at = ui.shown[pid];
      const cell = board.querySelector(`[data-space="${at}"]`);
      if (!cell) continue;
      const g = groups[at] || [pid];
      const k = g.indexOf(pid);
      const size = el.offsetWidth || 24;
      const spread = Math.min(size * 0.55, (cell.offsetWidth - size) / Math.max(1, g.length - 1));
      const x = cell.offsetLeft + cell.offsetWidth / 2 - size / 2 + (k - (g.length - 1) / 2) * spread;
      const y = cell.offsetTop + cell.offsetHeight * (at === CELL && v.players.find((p) => p.id === pid)?.inCell ? 0.35 : 0.55) - size / 2 + (k % 2) * size * 0.25;
      el.style.transform = `translate(${x}px, ${y}px)`;
    }
  }
  addEventListener("resize", () => placeTokens());

  // ---------- pieces of the screen ----------

  const playerById = (v, id) => v.players.find((p) => p.id === id);
  const meOf = (v) => playerById(v, v.me);

  function spaceHtml(v, i) {
    const sp = SPACES[i];
    const g = gridOf(i);
    const pr = v.props[i];
    const owner = pr ? playerById(v, pr.owner) : null;
    const d = sp.district ? DISTRICTS[sp.district] : null;
    const ic = spaceIcon(sp);
    let builds = "";
    if (pr && pr.houses) builds = pr.houses === 5 ? `<span class="bld tower">${ICON.tower}</span>` : Array.from({ length: pr.houses }, () => `<span class="bld">${ICON.house}</span>`).join("");
    const offered = v.phase === "buy" && v.offer === i;
    const auctioned = v.phase === "auction" && v.auction?.space === i;
    return `<button type="button" class="space ${g.side} k-${sp.kind}${pr?.mortgaged ? " mortgaged" : ""}${offered || auctioned ? " lit" : ""}" data-space="${i}"
        style="grid-row:${g.row};grid-column:${g.col};${d ? `--dc:${d.color};` : ""}${owner ? `--oc:${owner.color};` : ""}"
        aria-label="${esc(sp.name)}${owner ? `, owned by ${esc(owner.name)}` : ""}">
      ${d ? `<span class="band">${builds}</span>` : ""}
      ${ic ? icon(ic, "sp-ic") : ""}
      <span class="sp-name">${esc(sp.name)}</span>
      ${sp.price ? `<span class="sp-price">${$(sp.price)}</span>` : ""}
      ${sp.kind === "tax" ? `<span class="sp-price">Pay ${$(sp.amount)}</span>` : ""}
      ${sp.kind === "payday" ? `<span class="sp-price">Collect ${$(PAYDAY)}</span>` : ""}
      ${owner ? `<span class="owner-tag" title="${esc(owner.name)}"></span>` : ""}
    </button>`;
  }

  function boardHtml(v) {
    if (use3d())
      return `<div class="b3d-col"><div class="b3d"><div class="b3d-host"></div>
        <div class="b3d-tools"><button type="button" class="tool" data-do="reset-view" title="Reset the view">⟲</button></div>
        <p class="b3d-hint">Drag to turn the board · tap a space for details</p></div>
        <div class="hud">${hudHtml(v)}</div></div>`;
    const spaces = SPACES.map((_, i) => spaceHtml(v, i)).join("");
    const tokens = v.players.filter((p) => !p.out).map((p) => `<span class="board-token" data-pid="${esc(p.id)}">${tokenHtml(p)}</span>`).join("");
    return `<div class="board-wrap"><div class="board">${spaces}
      <div class="board-center">${centerHtml(v)}</div>
      ${tokens}</div></div>`;
  }

  // The middle of the board: logo, dice, and whatever needs doing now.
  function centerHtml(v) {
    const me = meOf(v);
    const turnP = v.players[v.turn];
    const myTurn = v.status === "playing" && turnP.id === v.me;
    const dice = v.dice || [1, 1];
    const diceHtml = `<div class="dice${ui.rolling ? " rolling" : ""}">${dieHtml(ui.rolling ? 1 + Math.floor(Math.random() * 6) : dice[0])}${dieHtml(ui.rolling ? 1 + Math.floor(Math.random() * 6) : dice[1])}</div>`;
    const card = v.card && !ui.rolling ? cardHtml(v.card) : "";
    return `${SKYLINE}
      <div class="center-inner">
        <p class="logo"><span>Supremacy</span><span>Rivals</span></p>
        ${v.mode === "fast" ? `<p class="round-pill">Round ${Math.min(v.round, v.maxRounds || FAST_ROUNDS)} of ${v.maxRounds || FAST_ROUNDS}</p>` : ""}
        ${diceHtml}
        ${card}
        <div class="prompt">${promptHtml(v, me, myTurn, turnP)}</div>
      </div>`;
  }

  function hudHtml(v) {
    const me = meOf(v);
    const turnP = v.players[v.turn];
    const myTurn = v.status === "playing" && turnP.id === v.me;
    const card = v.card && !ui.rolling ? cardHtml(v.card) : "";
    return `${v.mode === "fast" ? `<p class="round-pill">Round ${Math.min(v.round, v.maxRounds || FAST_ROUNDS)} of ${v.maxRounds || FAST_ROUNDS}</p>` : ""}
      ${card}<div class="prompt">${ui.rolling ? `<p class="status">Rolling…</p>` : promptHtml(v, me, myTurn, turnP)}</div>`;
  }

  function cardHtml(c) {
    const card = DECKS[c.deck][c.index];
    return `<div class="drawn ${c.deck}">
      <span class="drawn-head">${icon(c.deck === "news" ? "news" : "lucky")}${c.deck === "news" ? "City News" : "Lucky Break"}</span>
      <span class="drawn-text">${esc(card.text)}</span></div>`;
  }

  const btn = (label, action, cls = "", extra = "") => `<button type="button" class="btn ${cls}" data-act='${esc(JSON.stringify(action))}' ${extra}>${label}</button>`;

  function promptHtml(v, me, myTurn, turnP) {
    if (v.status === "finished") {
      const names = v.winners.map((id) => playerById(v, id)?.name || "Someone");
      return `<p class="status big">${v.winners.includes(v.me) ? "You rule the city!" : `${esc(names.join(" & "))} ${names.length > 1 ? "win" : "wins"}!`}</p>
        <div class="row">${btn("Play again", { type: "restart" }, "primary")}<button type="button" class="btn ghost" data-do="leave">Leave</button></div>`;
    }
    if (me.out) return `<p class="status">You're out. Watching ${esc(turnP.name)} play.</p>`;

    if (v.trade) {
      const t = v.trade;
      const from = playerById(v, t.from);
      const to = playerById(v, t.to);
      if (t.to === v.me) return `<p class="status">${esc(from.name)} offers you a trade</p><div class="row"><button type="button" class="btn primary" data-do="review-trade">See the offer</button></div>`;
      if (t.from === v.me) return `<p class="status">Waiting for ${esc(to.name)} to answer your offer…</p><div class="row">${btn("Withdraw", { type: "cancelTrade" }, "ghost")}</div>`;
      return `<p class="status">${esc(from.name)} offered ${esc(to.name)} a trade…</p>`;
    }

    if (v.phase === "auction") {
      const a = v.auction;
      const sp = SPACES[a.space];
      const up = a.bidders[a.at % a.bidders.length];
      const leader = a.leader ? playerById(v, a.leader) : null;
      const head = `<p class="status"><b>Auction:</b> ${esc(sp.name)}</p>
        <p class="sub">${leader ? `High bid ${$(a.bid)} by ${esc(leader.id === v.me ? "you" : leader.name)}` : "No bids yet"}</p>`;
      if (up !== v.me) return `${head}<p class="sub">${esc(playerById(v, up).name)} to bid…</p>`;
      const min = a.leader ? a.bid + MIN_RAISE : MIN_RAISE;
      const steps = [min, (a.leader ? a.bid : 0) + 50, (a.leader ? a.bid : 0) + 100].filter((x, k, arr) => arr.indexOf(x) === k && x >= min);
      return `${head}<div class="row wrap">${steps.map((x) => btn($(x), { type: "bid", amount: x }, "primary", me.cash < x ? "disabled" : "")).join("")}${btn("Pass", { type: "pass" }, "ghost")}</div>`;
    }

    if (v.phase === "debt") {
      const d = v.debt;
      const who = playerById(v, d.player);
      if (d.player !== v.me) return `<p class="status">${esc(who.name)} owes ${$(d.amount)} and is raising cash…</p>`;
      return `<p class="status warn">You owe ${$(d.amount)}${d.to ? ` to ${esc(playerById(v, d.to).name)}` : ""}</p>
        <p class="sub">You have ${$(me.cash)}. Sell buildings or mortgage properties to raise it.</p>
        <div class="row wrap">${btn(`Pay ${$(d.amount)}`, { type: "payDebt" }, "primary", me.cash < d.amount ? "disabled" : "")}
        <button type="button" class="btn ghost" data-do="props">My properties</button>
        <button type="button" class="btn danger" data-do="bankrupt">Go bankrupt</button></div>`;
    }

    if (!myTurn) {
      const what = v.phase === "buy" ? `is deciding on ${esc(SPACES[v.offer].name)}` : v.phase === "roll" ? (turnP.inCell ? "is in the Holding Cell" : "is about to roll") : "is taking their turn";
      return `<p class="status">${tokenHtml(turnP, "sm")} <span>${esc(turnP.name)} ${what}…</span></p>`;
    }

    const trade = `<button type="button" class="btn ghost" data-do="trade">Trade</button>`;
    if (v.phase === "buy") {
      const sp = SPACES[v.offer];
      return `<p class="status">Buy <b>${esc(sp.name)}</b> for ${$(sp.price)}?</p>
        <div class="row wrap">${btn(`Buy ${$(sp.price)}`, { type: "buy" }, "primary", me.cash < sp.price ? "disabled" : "")}${btn("Auction it", { type: "decline" }, "ghost")}
        <button type="button" class="btn ghost" data-space-info="${v.offer}">Deed</button></div>
        ${me.cash < sp.price ? `<p class="sub">Not enough cash. Mortgage something, or auction it.</p>` : ""}`;
    }
    if (v.phase === "roll") {
      if (me.inCell) {
        return `<p class="status">You're in the Holding Cell${me.cellTries ? ` (try ${me.cellTries + 1} of 3)` : ""}</p>
          <div class="row wrap">${btn("Roll for doubles", { type: "roll" }, "primary")}${btn(`Pay ${$(BAIL)}`, { type: "bail" }, "", me.cash < BAIL ? "disabled" : "")}${me.freeCards ? btn("Use card", { type: "useCard" }) : ""}${trade}</div>`;
      }
      return `<p class="status">Your turn</p><div class="row wrap">${btn("Roll dice", { type: "roll" }, "primary big")}${trade}</div>`;
    }
    if (v.again) return `<p class="status">Doubles! Roll again.</p><div class="row wrap">${btn("Roll again", { type: "roll" }, "primary big")}${trade}</div>`;
    return `<p class="status">${landedText(v, me)}</p><div class="row wrap">${btn("End turn", { type: "endTurn" }, "primary")}${trade}</div>`;
  }

  function landedText(v, me) {
    const sp = SPACES[me.pos];
    const pr = v.props[me.pos];
    if (me.inCell) return "In the Holding Cell.";
    if (pr && pr.owner === v.me) return `You're on your own ${esc(sp.name)}.`;
    return `You're on ${esc(sp.name)}.`;
  }

  function playersHtml(v) {
    return `<section class="panel players"><h2>Players${v.mode === "fast" ? ` <span class="muted">· Fast game</span>` : ""}</h2><ul>${v.players
      .map((p, i) => {
        const owned = Object.keys(v.props).map(Number).filter((k) => v.props[k].owner === p.id).sort((a, b) => a - b);
        const active = v.status === "playing" && i === v.turn;
        return `<li class="${active ? "active" : ""}${p.out ? " out" : ""}" style="--pc:${p.color}">
          ${tokenHtml(p)}
          <div class="p-main"><span class="p-name">${esc(p.name)}${p.id === v.me ? ` <small>you</small>` : ""}${p.bot ? ` <small>bot</small>` : ""}</span>
            <span class="chips">${owned.map((k) => `<i style="--dc:${SPACES[k].district ? DISTRICTS[SPACES[k].district].color : "#8b94a7"}" class="${v.props[k].mortgaged ? "m" : ""}" title="${esc(SPACES[k].name)}"></i>`).join("")}</span></div>
          <div class="p-money">${p.out ? `<span class="p-out">Out</span>` : `<b data-cash="${esc(p.id)}">${$(p.cash)}</b>${v.mode === "fast" ? `<small>worth ${$(netWorth(v, p.id))}</small>` : ""}`}
            ${p.inCell ? `<small class="tag">Holding Cell</small>` : ""}${p.freeCards ? `<small class="tag">Free card</small>` : ""}</div>
        </li>`;
      })
      .join("")}</ul></section>`;
  }

  // Your properties, grouped by district, with what you can do to each.
  function myPropsHtml(v) {
    const me = meOf(v);
    const owned = Object.keys(v.props).map(Number).filter((k) => v.props[k].owner === v.me).sort((a, b) => a - b);
    if (!owned.length) return `<section class="panel mine" id="my-props"><h2>My properties</h2><p class="muted small">Nothing yet. Land on an open property to buy it.</p></section>`;
    const canAct = v.status === "playing" && !me.out && !v.trade && ((v.players[v.turn].id === v.me && ["roll", "manage", "buy"].includes(v.phase)) || (v.phase === "debt" && v.debt.player === v.me));
    const raising = v.phase === "debt" || v.phase === "buy";
    const rows = owned.map((k) => {
      const sp = SPACES[k];
      const pr = v.props[k];
      const d = sp.district;
      const full = d && ownsDistrict(v, v.me, d);
      const lots = d ? districtLots(d) : [];
      const acts = [];
      if (canAct) {
        if (d && full && !raising && pr.houses < 5 && !lots.some((x) => v.props[x].mortgaged) && pr.houses === Math.min(...lots.map((x) => v.props[x].houses)))
          acts.push(btn(`Build ${$(DISTRICTS[d].house)}`, { type: "build", space: k }, "xs", me.cash < DISTRICTS[d].house ? "disabled" : ""));
        if (d && pr.houses && pr.houses === Math.max(...lots.map((x) => v.props[x].houses))) acts.push(btn(`Sell +${$(DISTRICTS[d].house / 2)}`, { type: "sell", space: k }, "xs"));
        if (!pr.mortgaged && !(d && lots.some((x) => v.props[x]?.houses))) acts.push(btn(`Mortgage +${$(mortgageValue(k))}`, { type: "mortgage", space: k }, "xs ghost"));
        if (pr.mortgaged && !raising) acts.push(btn(`Pay off ${$(unmortgageCost(k))}`, { type: "unmortgage", space: k }, "xs ghost", me.cash < unmortgageCost(k) ? "disabled" : ""));
      }
      return `<li style="--dc:${d ? DISTRICTS[d].color : "#8b94a7"}" class="${pr.mortgaged ? "m" : ""}">
        <button type="button" class="prop-name" data-space-info="${k}"><i></i>${esc(sp.name)}</button>
        <span class="prop-state">${pr.mortgaged ? "Mortgaged" : pr.houses === 5 ? "Tower" : pr.houses ? `${pr.houses} house${pr.houses > 1 ? "s" : ""}` : `Rent ${$(rentFor(v, k))}`}</span>
        <span class="prop-acts">${acts.join("")}</span></li>`;
    });
    return `<section class="panel mine" id="my-props"><h2>My properties</h2><ul class="props">${rows.join("")}</ul></section>`;
  }

  function logHtml(v) {
    return `<section class="panel log"><h2>City log</h2><ol>${v.log.slice(-10).reverse().map((l) => `<li>${esc(l)}</li>`).join("")}</ol></section>`;
  }

  function gameHtml(v) {
    return `<div class="topbar">
        <span class="room"><span class="room-code">${esc(ui.snap.code)}</span>${ui.snap.offline ? ' <span class="offline">Reconnecting…</span>' : ""}</span>
        ${ui.b3 ? `<button type="button" class="link view-toggle" data-do="toggle-view">${ui.flat ? "3D board" : "Flat board"}</button>` : ""}
        <button type="button" class="link" data-do="${v.status === "playing" && !meOf(v).out ? "resign" : "leave"}">${v.status === "playing" && !meOf(v).out ? "Leave game" : "Leave"}</button>
      </div>
      <div class="game">
        ${boardHtml(v)}
        <aside class="side">${playersHtml(v)}${myPropsHtml(v)}${logHtml(v)}</aside>
      </div>`;
  }

  // ---------- home and lobby ----------

  function homeHtml() {
    const s = ui.snap;
    return `<header class="hero">
        <div class="hero-board" aria-hidden="true">${SKYLINE}<span class="hero-dice">${dieHtml(5)}${dieHtml(3)}</span></div>
        <p class="kicker">The city property game · 2–${MAX_PLAYERS} players</p>
        <h1 class="logo big"><span>Supremacy</span><span>Rivals</span></h1>
        <p class="tagline">Buy up the city block by block, build towers, charge rent and drive your rivals out of business.</p>
      </header>
      <section class="panel">
        <label><span class="lbl">Your name</span>
          <input id="name" maxlength="20" autocomplete="nickname" value="${esc(ui.name ?? s.defaultName ?? "")}" placeholder="What do your friends call you?"></label>
        <button type="button" class="btn primary big" data-do="create">Start a game</button>
        <button type="button" class="btn big ghost" data-do="solo">Practice against 2 bots</button>
      </section>
      <section class="panel"><h2>Got a code?</h2>
        <form id="join-form" class="row">
          <label class="grow"><span class="lbl">Room code</span>
            <input id="join-code" class="code-input" autocomplete="off" maxlength="5" placeholder="ABCDE" value="${esc(ui.code ?? s.prefillCode ?? "")}"></label>
          <button class="btn" type="submit">Join</button>
        </form></section>
      <details class="panel rules"><summary>How to play</summary>${rulesHtml()}</details>`;
  }

  function rulesHtml() {
    return `<ul class="rule-list">
      <li><b>Move</b><span>Roll two dice and move. Pass Payday to collect ${$(PAYDAY)}. Doubles roll again; three doubles in a row sends you to the Holding Cell.</span></li>
      <li><b>Buy</b><span>Land on an open property to buy it. Pass and it goes to auction for everyone.</span></li>
      <li><b>Rent</b><span>Land on someone's property and pay rent. Owning a whole district doubles bare-lot rent. Metro lines pay more the more you own; utilities charge by the dice.</span></li>
      <li><b>Build</b><span>Own every lot in a district to build houses, evenly, then a tower. Rent jumps with every building.</span></li>
      <li><b>Cash</b><span>Mortgage properties or sell buildings back for half when you need money. Can't pay? You're bankrupt.</span></li>
      <li><b>Cards</b><span>City News and Lucky Break cards bring windfalls, fines and free rides.</span></li>
      <li><b>Cell</b><span>Leave the Holding Cell with doubles, ${$(BAIL)} bail or a free card. After three tries you pay and go.</span></li>
      <li><b>Win</b><span>Full game: be the last player standing. Fast game: ${FAST_ROUNDS} rounds, two properties each to start, richest wins.</span></li>
    </ul>`;
  }

  function lobbyHtml(v) {
    const isHost = v.host === v.me;
    const code = String(ui.snap.code || "");
    const me = meOf(v);
    return `<section class="lobby-top">
        <p class="lbl">Room code</p>
        <p class="code-tiles">${code.split("").map((ch, i) => `<span style="--i:${i}">${esc(ch)}</span>`).join("")}</p>
        ${transport.shareHint ? `<p class="muted">${esc(transport.shareHint(code))}</p>` : ""}
        ${transport.shareUrl ? `<button type="button" class="btn" data-do="copy">Copy invite link</button>` : ""}
      </section>
      <section class="panel">
        <h2>Players <span class="count">${v.players.length}/${MAX_PLAYERS}</span></h2>
        <ul class="seat-list">${v.players
          .map((p) => `<li style="--pc:${p.color}">${tokenHtml(p)}<span class="grow"><b>${esc(p.name)}</b><small>${p.bot ? "Bot" : ""}${p.id === v.host ? "Host" : ""}${p.id === v.me ? (p.id === v.host ? " · you" : "You") : ""} · ${esc(tokenLabel(p.token))}</small></span>
            ${isHost && p.id !== v.me ? `<button type="button" class="link small" data-kick="${esc(p.id)}">Remove</button>` : ""}</li>`)
          .join("")}</ul>
        ${isHost && v.players.length < MAX_PLAYERS ? `<button type="button" class="btn ghost" data-act='${esc(JSON.stringify({ type: "addBot" }))}'>+ Add a bot</button>` : ""}
        <div class="option"><span class="lbl">Your piece</span>
          <div class="pieces">${TOKENS.map((t) => {
            const taken = v.players.find((p) => p.token === t.id && p.id !== v.me);
            return `<button type="button" class="piece${me.token === t.id ? " on" : ""}" ${taken ? "disabled" : ""} data-act='${esc(JSON.stringify({ type: "token", token: t.id }))}' title="${esc(t.label)}${taken ? ` (${esc(taken.name)})` : ""}"><span>${TOKEN_ICON[t.id]}</span><small>${esc(t.label)}</small></button>`;
          }).join("")}</div></div>
        <div class="option"><span class="lbl">Game</span>
          ${isHost
            ? `<div class="modes">${[["full", "Full game", "Last player standing wins. About an hour."], ["fast", "Fast game", `${FAST_ROUNDS} rounds, 2 properties each to start. Richest wins. 20–30 min.`]]
                .map(([m, t, d]) => `<button type="button" class="mode${v.mode === m ? " on" : ""}" data-act='${esc(JSON.stringify({ type: "mode", mode: m }))}'><b>${t}</b><span>${d}</span></button>`).join("")}</div>`
            : `<p>${v.mode === "fast" ? `Fast game: ${FAST_ROUNDS} rounds, richest wins.` : "Full game: last player standing wins."}</p>`}
        </div>
        ${isHost
          ? `<button type="button" class="btn primary big" data-act='${esc(JSON.stringify({ type: "start" }))}' ${v.players.length < 2 ? "disabled" : ""}>${v.players.length < 2 ? "Waiting for a rival…" : "Start the game"}</button>`
          : `<p class="waiting">Waiting for ${esc(playerById(v, v.host)?.name || "the host")} to start…</p>`}
        <button type="button" class="link" data-do="leave">Leave</button>
      </section>`;
  }

  // ---------- sheets (deeds, trades) ----------

  function deedHtml(v, i) {
    const sp = SPACES[i];
    const pr = v.props[i];
    const owner = pr ? playerById(v, pr.owner) : null;
    const d = sp.district ? DISTRICTS[sp.district] : null;
    let table = "";
    if (sp.kind === "lot") {
      const labels = ["Rent", "With 1 house", "With 2 houses", "With 3 houses", "With 4 houses", "With a tower"];
      table = `<table class="rent">${sp.rent.map((r, k) => `<tr class="${pr && pr.houses === k && !pr.mortgaged ? "now" : ""}"><td>${labels[k]}</td><td>${$(r)}</td></tr>`).join("")}</table>
        <p class="fine">Owning all of ${esc(d.name)} doubles bare-lot rent. Houses cost ${$(d.house)} each; a tower is the fifth building.</p>`;
    } else if (sp.kind === "metro") {
      table = `<table class="rent">${[1, 2, 3, 4].map((n) => `<tr><td>Own ${n} line${n > 1 ? "s" : ""}</td><td>${$(25 * 2 ** (n - 1))}</td></tr>`).join("")}</table>`;
    } else if (sp.kind === "utility") {
      table = `<table class="rent"><tr><td>Own one utility</td><td>4 × dice</td></tr><tr><td>Own both</td><td>10 × dice</td></tr></table>`;
    }
    return `<div class="deed">
      <div class="deed-head" style="--dc:${d ? d.color : "#2a3348"}">${!d && spaceIcon(sp) ? icon(spaceIcon(sp)) : ""}<small>${d ? esc(d.name) : sp.kind === "metro" ? "Metro line" : "Utility"}</small><b>${esc(sp.name)}</b></div>
      <div class="deed-body">
        <p class="deed-price">Price ${$(sp.price)} · Mortgage ${$(mortgageValue(i))}</p>
        ${table}
        <p class="deed-owner">${owner ? `Owned by ${tokenHtml(owner, "sm")} ${esc(owner.id === v.me ? "you" : owner.name)}${pr.mortgaged ? " · mortgaged" : ""}` : "For sale"}</p>
      </div></div>`;
  }

  function spaceInfoHtml(v, i) {
    const sp = SPACES[i];
    if (isProperty(i)) return deedHtml(v, i);
    const text = {
      payday: `Collect ${$(PAYDAY)} every time you pass or land here.`,
      cell: "Just visiting, unless you were sent here. Leave with doubles, bail or a free card.",
      park: "Take a breather. Nothing happens here.",
      busted: "Go straight to the Holding Cell. You don't pass Payday.",
      tax: `Pay ${$(sp.amount)} to the city.`,
      news: "Draw a City News card.",
      lucky: "Draw a Lucky Break card.",
    }[sp.kind];
    return `<div class="deed"><div class="deed-head special">${icon(spaceIcon(sp))}<b>${esc(sp.name)}</b></div><div class="deed-body"><p>${text}</p></div></div>`;
  }

  function tradeBuilderHtml(v) {
    const t = ui.trade;
    const others = v.players.filter((p) => p.id !== v.me && !p.out);
    const me = meOf(v);
    const partner = playerById(v, t.to) || others[0];
    t.to = partner.id;
    const tradable = (pid) =>
      Object.keys(v.props).map(Number).filter((k) => v.props[k].owner === pid).sort((a, b) => a - b)
        .filter((k) => !(SPACES[k].district && districtLots(SPACES[k].district).some((x) => v.props[x]?.houses)));
    const side = (pid, sel, key, cash, max) => `<div class="t-side">
      <div class="t-list">${tradable(pid).map((k) => `<label style="--dc:${SPACES[k].district ? DISTRICTS[SPACES[k].district].color : "#8b94a7"}"><input type="checkbox" data-tsel="${key}" value="${k}" ${sel.includes(k) ? "checked" : ""}><i></i>${esc(SPACES[k].name)}${v.props[k].mortgaged ? " <small>(mortgaged)</small>" : ""}</label>`).join("") || `<p class="muted small">No properties to trade.</p>`}</div>
      <label class="t-cash"><span>Cash</span><input type="number" min="0" max="${max}" step="10" data-tcash="${key}" value="${cash || ""}" placeholder="0"></label>
    </div>`;
    return `<div class="trade-build">
      <h3>Make a trade</h3>
      <div class="t-who">${others.map((p) => `<button type="button" class="chip${p.id === t.to ? " on" : ""}" data-tto="${esc(p.id)}">${tokenHtml(p, "sm")} ${esc(p.name)}</button>`).join("")}</div>
      <div class="t-cols">
        <div><p class="lbl">You give</p>${side(v.me, t.give, "give", t.giveCash, me.cash)}</div>
        <div><p class="lbl">You get from ${esc(partner.name)}</p>${side(partner.id, t.get, "get", t.getCash, partner.cash)}</div>
      </div>
      <div class="row"><button type="button" class="btn ghost" data-do="close">Cancel</button><button type="button" class="btn primary" data-do="send-trade">Send offer</button></div>
    </div>`;
  }

  function tradeReviewHtml(v) {
    const t = v.trade;
    const from = playerById(v, t.from);
    const list = (side) => [...side.spaces.map((k) => `<li style="--dc:${SPACES[k].district ? DISTRICTS[SPACES[k].district].color : "#8b94a7"}"><i></i>${esc(SPACES[k].name)}${v.props[k]?.mortgaged ? " <small>(mortgaged)</small>" : ""}</li>`), side.cash ? `<li class="cash">${$(side.cash)}</li>` : ""].join("") || `<li class="muted">Nothing</li>`;
    return `<div class="trade-build"><h3>${esc(from.name)} offers you a trade</h3>
      <div class="t-cols"><div><p class="lbl">You get</p><ul class="t-review">${list(t.give)}</ul></div><div><p class="lbl">You give</p><ul class="t-review">${list(t.get)}</ul></div></div>
      <div class="row">${btn("Decline", { type: "declineTrade" }, "ghost")}${btn("Accept", { type: "acceptTrade" }, "primary")}</div></div>`;
  }

  function renderSheet() {
    const v = ui.snap.view;
    const s = ui.sheet;
    if (!s || !v || ui.snap.screen !== "game") {
      sheetLayer.innerHTML = "";
      return;
    }
    let body = "";
    if (s.kind === "space") body = spaceInfoHtml(v, s.space);
    else if (s.kind === "trade") body = tradeBuilderHtml(v);
    else if (s.kind === "trade-review") body = v.trade && v.trade.to === v.me ? tradeReviewHtml(v) : "";
    else if (s.kind === "bankrupt") body = `<div class="trade-build"><h3>Go bankrupt?</h3><p>You'll hand everything you own to ${esc(v.debt?.to ? playerById(v, v.debt.to).name : "the bank")} and leave the game.</p>
      <div class="row"><button type="button" class="btn ghost" data-do="close">Keep trying</button>${btn("Go bankrupt", { type: "bankrupt" }, "danger")}</div></div>`;
    else if (s.kind === "resign") body = `<div class="trade-build"><h3>Leave this game?</h3><p>Your properties go back to the bank and you can't rejoin.</p>
      <div class="row"><button type="button" class="btn ghost" data-do="close">Stay</button><button type="button" class="btn danger" data-do="really-resign">Leave game</button></div></div>`;
    if (!body) {
      ui.sheet = null;
      sheetLayer.innerHTML = "";
      return;
    }
    const html = `<div class="overlay" data-do="close"><div class="sheet" role="dialog" aria-modal="true">${body}</div></div>`;
    if (html !== ui.sheetHtml || !sheetLayer.firstChild) sheetLayer.innerHTML = html;
    ui.sheetHtml = html;
  }

  // ---------- render ----------

  function render() {
    const s = ui.snap;
    let body;
    if (s.screen === "loading") body = `<div class="center-msg"><span class="dots"><i></i><i></i><i></i></span><p>${esc(s.message || "Loading…")}</p></div>`;
    else if (s.screen === "home") body = homeHtml();
    else if (s.screen === "lost")
      body = `<section class="panel lost"><h2>Can't reach room ${esc(s.code)}</h2><p class="muted">The game server didn't answer. Your game is saved, so you can try again.</p>
        <div class="row"><button type="button" class="btn primary grow" data-do="retry">Try again</button><button type="button" class="btn grow" data-do="leave">Back to start</button></div></section>`;
    else if (s.view.status === "lobby") body = lobbyHtml(s.view);
    else body = gameHtml(s.view);
    const focusId = document.activeElement && document.activeElement.id;
    const sideScroll = main.querySelector(".side")?.scrollTop;
    main.className = `wrap screen-${s.screen === "game" ? (s.view.status === "lobby" ? "lobby" : "game") : s.screen}${ui.busy ? " busy" : ""}`;
    if (body === ui.bodyHtml) {
      placeTokens();
      mount3d();
      if (!(ui.sheet && ui.sheet.kind === "trade" && sheetLayer.firstChild)) renderSheet();
      return;
    }
    ui.bodyHtml = body;
    main.innerHTML = body;
    if (sideScroll) main.querySelector(".side").scrollTop = sideScroll;
    if (focusId) document.getElementById(focusId)?.focus();
    placeTokens();
    mount3d();
    requestAnimationFrame(() => main.querySelector(".board")?.classList.add("settled"));
    // Don't rebuild the trade form while someone is filling it in.
    if (!(ui.sheet && ui.sheet.kind === "trade" && sheetLayer.firstChild)) renderSheet();
  }

  function mount3d() {
    const host = main.querySelector(".b3d-host");
    if (!host || !use3d()) return;
    ui.b3.mount(host);
    ui.b3.sync(ui.snap.view);
  }

  // ---------- events ----------

  const nameValue = () => (document.getElementById("name")?.value || "").trim();

  root.addEventListener("click", (e) => {
    const overlay = e.target.closest(".overlay");
    if (overlay && e.target === overlay) {
      ui.sheet = null;
      return renderSheet();
    }
    const t = e.target.closest("button");
    if (!t || t.disabled) return;
    const d = t.dataset;
    const v = ui.snap.view;
    if (d.act) {
      const action = JSON.parse(d.act);
      if (ui.sheet && ["acceptTrade", "declineTrade", "bankrupt"].includes(action.type)) ui.sheet = null;
      return act(action);
    }
    if (d.space !== undefined || d.spaceInfo !== undefined) {
      ui.sheet = { kind: "space", space: Number(d.space ?? d.spaceInfo) };
      return renderSheet();
    }
    if (d.kick) return act({ type: "leave", playerId: d.kick });
    if (d.tto) {
      ui.trade = { to: d.tto, give: [], get: [], giveCash: 0, getCash: 0 };
      return renderSheet();
    }
    switch (d.do) {
      case "create": {
        const name = nameValue();
        if (!name) return setToast("Enter your name first.");
        return run(() => transport.createGame(name));
      }
      case "solo": {
        const name = nameValue();
        if (!name) return setToast("Enter your name first.");
        return run(async () => {
          await transport.createGame(name);
          await transport.act({ type: "addBot" });
          await transport.act({ type: "addBot" });
          await transport.act({ type: "mode", mode: "fast" });
          await transport.act({ type: "start" });
        });
      }
      case "copy": {
        const url = transport.shareUrl(ui.snap.code);
        const done = () => setToast("Invite link copied.");
        if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, () => setToast(url));
        else setToast(url);
        return;
      }
      case "trade":
        ui.trade = { to: v.players.find((p) => p.id !== v.me && !p.out)?.id, give: [], get: [], giveCash: 0, getCash: 0 };
        ui.sheet = { kind: "trade" };
        return renderSheet();
      case "send-trade": {
        const tr = ui.trade;
        ui.sheet = null;
        renderSheet();
        return act({ type: "trade", to: tr.to, give: { cash: tr.giveCash, spaces: tr.give }, get: { cash: tr.getCash, spaces: tr.get } });
      }
      case "review-trade":
        ui.sheet = { kind: "trade-review" };
        return renderSheet();
      case "props":
        document.getElementById("my-props")?.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      case "bankrupt":
        ui.sheet = { kind: "bankrupt" };
        return renderSheet();
      case "resign":
        ui.sheet = { kind: "resign" };
        return renderSheet();
      case "really-resign":
        ui.sheet = null;
        renderSheet();
        return run(async () => {
          await transport.act({ type: "leave" });
          await transport.leave();
        });
      case "toggle-view":
        ui.flat = !ui.flat;
        try {
          localStorage.setItem("sr-view", ui.flat ? "flat" : "3d");
        } catch {}
        for (const p of v.players) ui.shown[p.id] = p.pos;
        ui.bodyHtml = null;
        return render();
      case "reset-view":
        return ui.b3?.resetView();
      case "close":
        ui.sheet = null;
        return renderSheet();
      case "retry":
        return transport.retry();
      case "leave":
        ui.sheet = null;
        return run(() => transport.leave());
    }
  });

  root.addEventListener("change", (e) => {
    const t = ui.trade;
    if (!t) return;
    if (e.target.dataset.tsel) {
      const list = e.target.dataset.tsel === "give" ? t.give : t.get;
      const k = Number(e.target.value);
      const at = list.indexOf(k);
      if (e.target.checked && at < 0) list.push(k);
      if (!e.target.checked && at >= 0) list.splice(at, 1);
    }
  });
  root.addEventListener("input", (e) => {
    if (e.target.id === "name") ui.name = e.target.value;
    if (e.target.id === "join-code") ui.code = e.target.value;
    if (e.target.dataset.tcash && ui.trade) ui.trade[e.target.dataset.tcash === "give" ? "giveCash" : "getCash"] = Math.max(0, Math.floor(Number(e.target.value) || 0));
  });
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && ui.sheet) {
      ui.sheet = null;
      renderSheet();
    }
  });

  root.addEventListener("submit", (e) => {
    if (e.target.id !== "join-form") return;
    e.preventDefault();
    const code = (document.getElementById("join-code")?.value || "").trim().toUpperCase();
    const name = nameValue();
    if (!name) return setToast("Enter your name first.");
    if (!/^[A-Z]{5}$/.test(code)) return setToast("Room codes are 5 letters.");
    run(() => transport.joinGame(code, name));
  });

  render();
}
