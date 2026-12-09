// The 3D board: a tilted city board you can turn, with a little city in the
// middle, tumbling dice and vehicle pieces that hop from space to space.
// ui.js owns the game; this only draws it.
import * as THREE from "./vendor/three.module.min.js";
import { SPACES, DISTRICTS, BOARD_SIZE, CELL, PAYDAY } from "./engine.js";

const CORNER = 1.55;
const SIZE = CORNER * 2 + 7;
const HALF = SIZE / 2;
const TOP = 0.15;
const TEX = 2048;
const PX = TEX / SIZE;
const BAND = 0.36;

export function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
  } catch {
    return false;
  }
}

// ---------- board geometry ----------

function gridOf(i) {
  if (i <= 8) return { row: 9, col: 9 - i };
  if (i <= 16) return { row: 9 - (i - 8), col: 1 };
  if (i <= 24) return { row: 1, col: 1 + (i - 16) };
  return { row: 1 + (i - 24), col: 9 };
}
const edgeOf = (c) => (c === 1 ? 0 : c === 9 ? SIZE - CORNER : CORNER + (c - 2));
const spanOf = (c) => (c === 1 || c === 9 ? CORNER : 1);
const CORNERS = { 0: -Math.PI / 4, 8: Math.PI / 4, 16: (3 * Math.PI) / 4, 24: (-3 * Math.PI) / 4 };

// Each space's rectangle in world units, which way is "outward" (toward the
// table edge), and which way play travels along it.
const RECTS = SPACES.map((_, i) => {
  const g = gridOf(i);
  const x0 = edgeOf(g.col) - HALF;
  const z0 = edgeOf(g.row) - HALF;
  const w = spanOf(g.col);
  const d = spanOf(g.row);
  const side = i in CORNERS ? "corner" : i < 8 ? "bottom" : i < 16 ? "left" : i < 24 ? "top" : "right";
  const s = i in CORNERS ? ["bottom", "left", "top", "right"][i / 8] : side;
  const out = { bottom: [0, 1], left: [-1, 0], top: [0, -1], right: [1, 0] }[s];
  const travel = { bottom: [-1, 0], left: [0, -1], top: [1, 0], right: [0, 1] }[s];
  const angle = i in CORNERS ? CORNERS[i] : { bottom: 0, left: Math.PI / 2, top: Math.PI, right: -Math.PI / 2 }[side];
  return { i, x0, z0, w, d, cx: x0 + w / 2, cz: z0 + d / 2, side, out, travel, angle };
});

function spaceAt(x, z) {
  return RECTS.find((r) => x >= r.x0 && x <= r.x0 + r.w && z >= r.z0 && z <= r.z0 + r.d)?.i ?? null;
}

// Seeded random numbers, so the city looks the same for everyone.
function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- drawing the board face ----------

const ICON_COLORS = { news: "#2a5bd7", lucky: "#e09a00", tax: "#8a6a00", metro: "#333b52", bolt: "#c08a00", wifi: "#c08a00", payday: "#13703a", busted: "#b3261e", park: "#2f8a3e", cell: "#30364a" };
const iconKey = (sp) => (sp.kind === "metro" ? "metro" : sp.kind === "utility" ? sp.icon : sp.kind);

function loadIcons(svgs) {
  const out = {};
  const jobs = Object.entries(ICON_COLORS).map(([k, color]) => {
    const inner = (svgs[k] || "").replace(/^<svg[^>]*>|<\/svg>$/g, "");
    const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="96" height="96" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`,
    )}`;
    return new Promise((done) => {
      const img = new Image();
      img.onload = () => {
        out[k] = img;
        done();
      };
      img.onerror = done;
      img.src = src;
    });
  });
  return Promise.all(jobs).then(() => out);
}

function wrapText(ctx, text, maxW) {
  const words = text.split(" ");
  const lines = [];
  let line = "";
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

const FONT = (wt, size) => `${wt} ${Math.round(size * PX)}px Archivo, "Segoe UI", system-ui, sans-serif`;

function drawBoard(ctx, view, icons, players) {
  const u = PX;
  ctx.clearRect(0, 0, TEX, TEX);
  // Board base (the gaps between spaces show through).
  ctx.fillStyle = "#b9c9b4";
  ctx.fillRect(0, 0, TEX, TEX);
  drawCenter(ctx);

  for (const r of RECTS) {
    const sp = SPACES[r.i];
    const pr = view?.props?.[r.i];
    const owner = pr ? players[pr.owner] : null;
    ctx.save();
    ctx.translate((r.cx + HALF) * u, (r.cz + HALF) * u);
    ctx.rotate(r.angle);
    const corner = r.side === "corner";
    const w = corner ? CORNER : 1;
    const d = corner ? CORNER : CORNER;
    const g = 0.025;
    // Paper.
    ctx.fillStyle = corner ? "#fdf8ea" : "#f7f2e4";
    roundRect(ctx, (-w / 2 + g) * u, (-d / 2 + g) * u, (w - 2 * g) * u, (d - 2 * g) * u, 0.05 * u);
    ctx.fill();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#1c2233";

    if (corner) drawCorner(ctx, sp, icons, r.i);
    else {
      const top = -d / 2 + g;
      if (sp.district) {
        ctx.fillStyle = DISTRICTS[sp.district].color;
        ctx.fillRect((-w / 2 + g) * u, top * u, (w - 2 * g) * u, BAND * u);
        ctx.fillStyle = "#ffffff55";
        ctx.fillRect((-w / 2 + g) * u, (top + BAND - 0.03) * u, (w - 2 * g) * u, 0.03 * u);
      }
      ctx.fillStyle = "#1c2233";
      ctx.font = FONT(900, 0.165);
      const nameY = sp.district ? top + BAND + 0.14 : top + 0.17;
      const lines = wrapText(ctx, sp.name.toUpperCase(), (w - 0.14) * u);
      lines.forEach((l, k) => ctx.fillText(l, 0, (nameY + k * 0.18) * u));
      const ic = icons[iconKey(sp)];
      if (ic && !sp.district) ctx.drawImage(ic, -0.3 * u, (nameY + lines.length * 0.17 - 0.02) * u, 0.6 * u, 0.6 * u);
      ctx.font = FONT(800, 0.15);
      ctx.fillStyle = "#2d3346";
      const priceY = d / 2 - 0.25;
      if (sp.price) ctx.fillText(`$${sp.price}`, 0, priceY * u);
      if (sp.kind === "tax") ctx.fillText(`PAY $${sp.amount}`, 0, priceY * u);
    }
    // Owner strip along the outer edge.
    if (owner) {
      ctx.fillStyle = owner.color;
      ctx.fillRect((-w / 2 + g) * u, (d / 2 - g - 0.1) * u, (w - 2 * g) * u, 0.1 * u);
    }
    if (pr?.mortgaged) {
      ctx.fillStyle = "#3b3f4cbb";
      ctx.fillRect((-w / 2 + g) * u, (-d / 2 + g) * u, (w - 2 * g) * u, (d - 2 * g) * u);
      ctx.save();
      ctx.rotate(-Math.PI / 2.6);
      ctx.fillStyle = "#ffd5d1";
      ctx.font = FONT(900, 0.15);
      ctx.fillText("MORTGAGED", 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }
}

function drawCorner(ctx, sp, icons, i) {
  const u = PX;
  const ic = icons[iconKey(sp)];
  if (i === CELL) {
    // Bars in the inner part, "just visiting" round the edge.
    ctx.save();
    ctx.fillStyle = "#ece4cf";
    ctx.fillRect(-0.55 * u, -0.7 * u, 1.1 * u, 0.9 * u);
    ctx.fillStyle = "#30364a";
    for (let k = 0; k < 6; k++) ctx.fillRect((-0.5 + k * 0.2) * u, -0.7 * u, 0.04 * u, 0.9 * u);
    ctx.restore();
    ctx.fillStyle = "#1c2233";
    ctx.font = FONT(900, 0.17);
    ctx.fillText("HOLDING CELL", 0, 0.38 * u);
    ctx.font = FONT(600, 0.11);
    ctx.fillStyle = "#4d5468";
    ctx.fillText("JUST VISITING", 0, 0.58 * u);
    return;
  }
  if (ic) ctx.drawImage(ic, -0.38 * u, -0.62 * u, 0.76 * u, 0.76 * u);
  ctx.fillStyle = ICON_COLORS[iconKey(sp)] || "#1c2233";
  ctx.font = FONT(900, 0.2);
  ctx.fillText(sp.name.toUpperCase(), 0, 0.32 * u);
  ctx.font = FONT(600, 0.11);
  ctx.fillStyle = "#4d5468";
  const sub = { payday: `COLLECT $${PAYDAY}`, park: "FREE PARKING ZONE", busted: "GO TO THE CELL" }[sp.kind];
  if (sub) ctx.fillText(sub, 0, 0.53 * u);
}

function drawCenter(ctx) {
  const u = PX;
  const c0 = CORNER * u;
  const c1 = (SIZE - CORNER) * u;
  const w = c1 - c0;
  // Grass.
  const grass = ctx.createLinearGradient(c0, c0, c1, c1);
  grass.addColorStop(0, "#6fae5f");
  grass.addColorStop(1, "#4f8f48");
  ctx.fillStyle = grass;
  ctx.fillRect(c0 + 0.05 * u, c0 + 0.05 * u, w - 0.1 * u, w - 0.1 * u);
  // Ring road.
  const mid = HALF * u;
  const r0 = 2.75 * u;
  const r1 = 3.25 * u;
  ctx.fillStyle = "#3c4150";
  ctx.fillRect(mid - r1, mid - r1, r1 * 2, r1 * 2);
  ctx.fillStyle = "#6fae5f";
  ctx.fillRect(mid - r0, mid - r0, r0 * 2, r0 * 2);
  ctx.strokeStyle = "#f3e7a6";
  ctx.lineWidth = 0.025 * u;
  ctx.setLineDash([0.14 * u, 0.12 * u]);
  ctx.strokeRect(mid - 3 * u, mid - 3 * u, 6 * u, 6 * u);
  ctx.setLineDash([]);
  // Front plaza where the dice land.
  ctx.fillStyle = "#d8cfba";
  ctx.fillRect(mid - 2.75 * u, mid + 0.9 * u, 5.5 * u, 1.85 * u);
  ctx.strokeStyle = "#c4baa2";
  ctx.lineWidth = 0.02 * u;
  for (let x = -2.75; x <= 2.75; x += 0.5) {
    ctx.beginPath();
    ctx.moveTo(mid + x * u, mid + 0.9 * u);
    ctx.lineTo(mid + x * u, mid + 2.75 * u);
    ctx.stroke();
  }
  for (let z = 0.9; z <= 2.75; z += 0.5) {
    ctx.beginPath();
    ctx.moveTo(mid - 2.75 * u, mid + z * u);
    ctx.lineTo(mid + 2.75 * u, mid + z * u);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(mid, mid + 1.85 * u, 0.7 * u, 0, Math.PI * 2);
  ctx.fillStyle = "#e9e1cc";
  ctx.fill();
  ctx.strokeStyle = "#c9a43a";
  ctx.lineWidth = 0.05 * u;
  ctx.stroke();
  // City blocks behind it.
  ctx.fillStyle = "#59616f";
  ctx.fillRect(mid - 2.75 * u, mid + 0.62 * u, 5.5 * u, 0.28 * u);
  ctx.fillRect(mid - 0.14 * u, mid - 2.75 * u, 0.28 * u, 3.4 * u);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------- little helpers for meshes ----------

const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05, flatShading: true, ...extra });
function mesh(geo, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
const box = (w, h, d, m, x, y, z) => mesh(new THREE.BoxGeometry(w, h, d), m, x, y, z);

function wheel(r, width, m, x, y, z) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);
  const w = mesh(new THREE.CylinderGeometry(r, r, width, 14), m);
  w.rotation.x = Math.PI / 2;
  pivot.add(w);
  const hub = mesh(new THREE.CylinderGeometry(r * 0.45, r * 0.45, width + 0.004, 8), mat("#c9ccd6", { metalness: 0.6 }));
  hub.rotation.x = Math.PI / 2;
  pivot.add(hub);
  return pivot;
}

function rider(color, x, y, z, lean = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.z = lean;
  const shirt = mat(color);
  g.add(mesh(new THREE.CapsuleGeometry(0.05, 0.08, 4, 8), shirt, 0, 0.07, 0));
  const head = new THREE.Group();
  head.position.y = 0.2;
  head.add(mesh(new THREE.SphereGeometry(0.055, 12, 10), mat("#f1c7a0"), 0, 0, 0));
  const helmet = mesh(new THREE.SphereGeometry(0.062, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(color, { roughness: 0.3 }), 0, 0.005, 0);
  head.add(helmet);
  head.add(mesh(new THREE.BoxGeometry(0.012, 0.016, 0.016), mat("#1b2035"), 0.05, 0.005, 0.022));
  head.add(mesh(new THREE.BoxGeometry(0.012, 0.016, 0.016), mat("#1b2035"), 0.05, 0.005, -0.022));
  g.add(head);
  g.userData.head = head;
  return g;
}

// ---------- the pieces ----------

function shade(hex, f) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return `#${c.getHexString()}`;
}

function buildPiece(kind, color) {
  const g = new THREE.Group();
  const wheels = [];
  const tire = mat("#22252e", { roughness: 0.9 });
  const body = mat(color, { roughness: 0.35, metalness: 0.15 });
  const glass = mat("#9fd3ff", { roughness: 0.1, metalness: 0.3, emissive: "#16324a" });
  const white = mat("#f2f2f2");
  const chrome = mat("#c9ccd6", { metalness: 0.7, roughness: 0.25 });
  let rotor = null;
  let riderG = null;
  const addWheels = (pts, r, w) => pts.forEach(([x, z]) => {
    const wh = wheel(r, w, tire, x, r, z);
    wheels.push(wh);
    g.add(wh);
  });

  if (kind === "taxi") {
    g.add(box(0.5, 0.13, 0.26, body, 0, 0.12, 0));
    g.add(box(0.27, 0.12, 0.23, glass, -0.03, 0.245, 0));
    g.add(box(0.28, 0.025, 0.24, body, -0.03, 0.315, 0));
    g.add(box(0.12, 0.05, 0.07, mat("#ffd84d", { emissive: "#806000" }), -0.03, 0.35, 0));
    g.add(box(0.02, 0.04, 0.07, mat("#fffbe0", { emissive: "#fff2a0" }), 0.25, 0.13, 0.08));
    g.add(box(0.02, 0.04, 0.07, mat("#fffbe0", { emissive: "#fff2a0" }), 0.25, 0.13, -0.08));
    g.add(box(0.5, 0.03, 0.265, mat("#1c1c1c"), 0, 0.17, 0));
    addWheels([[0.15, 0.13], [0.15, -0.13], [-0.15, 0.13], [-0.15, -0.13]], 0.06, 0.05);
  } else if (kind === "bus") {
    g.add(box(0.62, 0.22, 0.27, body, 0, 0.2, 0));
    g.add(box(0.6, 0.08, 0.275, glass, 0, 0.24, 0));
    g.add(box(0.62, 0.03, 0.27, white, 0, 0.325, 0));
    g.add(box(0.02, 0.12, 0.2, glass, 0.31, 0.24, 0));
    g.add(box(0.025, 0.05, 0.16, mat("#ffe680", { emissive: "#9a7a00" }), 0.315, 0.35, 0));
    addWheels([[0.2, 0.135], [0.2, -0.135], [-0.2, 0.135], [-0.2, -0.135]], 0.065, 0.05);
  } else if (kind === "scooter") {
    g.add(box(0.3, 0.05, 0.1, body, 0, 0.1, 0));
    g.add(box(0.1, 0.13, 0.1, body, -0.11, 0.17, 0));
    g.add(box(0.13, 0.03, 0.09, mat("#2b2b2b"), -0.08, 0.245, 0));
    const col = mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.26, 6), chrome, 0.13, 0.2, 0);
    col.rotation.z = -0.25;
    g.add(col);
    g.add(box(0.02, 0.02, 0.2, chrome, 0.16, 0.33, 0));
    g.add(box(0.06, 0.08, 0.11, body, 0.14, 0.13, 0));
    addWheels([[0.15, 0], [-0.13, 0]], 0.06, 0.04);
    riderG = rider(shade(color, 0.8), -0.06, 0.25, 0, -0.15);
    g.add(riderG);
  } else if (kind === "bike") {
    const frameM = mat(color, { metalness: 0.3, roughness: 0.3 });
    for (const x of [0.16, -0.16]) {
      const piv = new THREE.Group();
      piv.position.set(x, 0.1, 0);
      piv.add(mesh(new THREE.TorusGeometry(0.09, 0.016, 6, 18), tire));
      piv.add(mesh(new THREE.TorusGeometry(0.03, 0.01, 4, 8), chrome));
      wheels.push(piv);
      g.add(piv);
    }
    const bar = (x, y, len, rot) => {
      const b = mesh(new THREE.CylinderGeometry(0.013, 0.013, len, 6), frameM, x, y, 0);
      b.rotation.z = rot;
      g.add(b);
    };
    bar(0, 0.17, 0.3, Math.PI / 2);
    bar(-0.07, 0.14, 0.16, -0.5);
    bar(0.09, 0.14, 0.16, 0.5);
    bar(0.15, 0.2, 0.2, -0.25);
    g.add(box(0.07, 0.02, 0.05, mat("#2b2b2b"), -0.07, 0.24, 0));
    g.add(box(0.02, 0.02, 0.16, chrome, 0.17, 0.3, 0));
    riderG = rider(shade(color, 0.8), -0.04, 0.24, 0, -0.35);
    g.add(riderG);
  } else if (kind === "skate") {
    g.add(box(0.42, 0.025, 0.13, body, 0, 0.07, 0));
    g.add(box(0.06, 0.025, 0.12, body, 0.22, 0.085, 0));
    g.add(box(0.06, 0.025, 0.12, body, -0.22, 0.085, 0));
    addWheels([[0.13, 0.05], [0.13, -0.05], [-0.13, 0.05], [-0.13, -0.05]], 0.03, 0.03);
    riderG = rider(shade(color, 0.8), 0, 0.17, 0, 0);
    const legs = mat("#2d3a5c");
    riderG.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.1, 6), legs, 0, -0.06, 0.035));
    riderG.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.1, 6), legs, 0, -0.06, -0.035));
    riderG.rotation.y = Math.PI / 2;
    g.add(riderG);
  } else if (kind === "copter") {
    const hull = mesh(new THREE.SphereGeometry(0.13, 14, 10), body, 0, 0.32, 0);
    hull.scale.set(1.35, 1, 1);
    g.add(hull);
    const cock = mesh(new THREE.SphereGeometry(0.09, 12, 8), glass, 0.1, 0.34, 0);
    cock.scale.set(1, 0.85, 1.1);
    g.add(cock);
    const tail = mesh(new THREE.CylinderGeometry(0.02, 0.04, 0.3, 6), body, -0.27, 0.35, 0);
    tail.rotation.z = Math.PI / 2;
    g.add(tail);
    g.add(box(0.06, 0.1, 0.02, body, -0.41, 0.39, 0));
    for (const z of [0.08, -0.08]) g.add(box(0.32, 0.015, 0.015, chrome, 0, 0.18, z));
    g.add(box(0.015, 0.06, 0.16, chrome, 0.08, 0.21, 0));
    g.add(box(0.015, 0.06, 0.16, chrome, -0.08, 0.21, 0));
    rotor = new THREE.Group();
    rotor.position.set(0, 0.47, 0);
    rotor.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.05, 6), chrome));
    rotor.add(box(0.72, 0.008, 0.045, mat("#2b2b2b"), 0, 0.02, 0));
    rotor.add(box(0.045, 0.008, 0.72, mat("#2b2b2b"), 0, 0.02, 0));
    g.add(rotor);
  }

  // Every piece stands on a coloured base so it's easy to tell whose it is.
  const base = new THREE.Group();
  base.add(mesh(new THREE.CylinderGeometry(0.25, 0.27, 0.04, 28), mat(color, { roughness: 0.4 }), 0, 0.02, 0));
  base.add(mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.01, 28), mat("#ffffff", { roughness: 0.4 }), 0, 0.045, 0));
  g.position.y = 0.05;
  const root = new THREE.Group();
  root.add(base);
  base.scale.setScalar(1.2);
  g.scale.setScalar(1.25);
  const hop = new THREE.Group();
  hop.add(g);
  root.add(hop);
  root.userData = { wheels, rotor, rider: riderG, model: g, hop, base };
  return root;
}

// ---------- the city in the middle ----------

function windowTexture(rng) {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext("2d");
  const e = document.createElement("canvas");
  e.width = 64;
  e.height = 128;
  const ex = e.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, 64, 128);
  ex.fillStyle = "#000";
  ex.fillRect(0, 0, 64, 128);
  for (let y = 6; y < 128; y += 16) {
    for (let x = 6; x < 64; x += 14) {
      ctx.fillStyle = "#3a4560";
      ctx.fillRect(x, y, 8, 9);
      if (rng() < 0.45) {
        ex.fillStyle = rng() < 0.8 ? "#ffcf6b" : "#bfe2ff";
        ex.fillRect(x, y, 8, 9);
      }
    }
  }
  const map = new THREE.CanvasTexture(c);
  const emap = new THREE.CanvasTexture(e);
  for (const t of [map, emap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
  }
  return { map, emap };
}

function logoTexture() {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 360;
  const ctx = c.getContext("2d");
  const grd = ctx.createLinearGradient(0, 0, 0, 360);
  grd.addColorStop(0, "#22407e");
  grd.addColorStop(1, "#101c38");
  ctx.fillStyle = grd;
  roundRect(ctx, 8, 8, 1008, 344, 36);
  ctx.fill();
  ctx.lineWidth = 14;
  ctx.strokeStyle = "#f6c343";
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `900 150px Archivo, "Segoe UI", system-ui, sans-serif`;
  ctx.fillStyle = "#7a5600";
  ctx.fillText("SUPREMACY", 512, 150);
  ctx.fillStyle = "#f6c343";
  ctx.fillText("SUPREMACY", 512, 140);
  ctx.font = `800 78px Archivo, "Segoe UI", system-ui, sans-serif`;
  ctx.fillStyle = "#ffffff";
  if ("letterSpacing" in ctx) ctx.letterSpacing = "38px";
  ctx.fillText("RIVALS", 530, 270);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function buildCity() {
  const city = new THREE.Group();
  const rng = seeded(7);
  const win = windowTexture(rng);
  const palette = ["#e7dccb", "#cfd8e6", "#f1c9a5", "#b9c7d8", "#e6b9b0", "#d9e4c8", "#c8bfe0"];
  const animated = { lights: [], cars: [] };

  const tower = (x, z, w, d, h, color) => {
    const map = win.map.clone();
    const emap = win.emap.clone();
    map.repeat.set(Math.max(1, Math.round(w / 0.3)), h / 0.6);
    emap.repeat.copy(map.repeat);
    const m = new THREE.MeshStandardMaterial({ color, map, emissiveMap: emap, emissive: "#ffd27a", emissiveIntensity: 0.55, roughness: 0.7 });
    const b = mesh(new THREE.BoxGeometry(w, h, d), m, x, TOP + h / 2, z);
    city.add(b);
    city.add(mesh(new THREE.BoxGeometry(w + 0.04, 0.04, d + 0.04), mat(shade(color, 0.7)), x, TOP + h + 0.02, z));
    return b;
  };

  // Rows of buildings behind the plaza, taller toward the middle.
  for (let ix = 0; ix < 7; ix++) {
    for (let iz = 0; iz < 3; iz++) {
      const x = -2.4 + ix * 0.8;
      const z = -2.35 + iz * 0.95;
      if (Math.abs(x) < 0.5) continue;
      if (rng() < 0.16) {
        // A tree instead.
        city.add(mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.16, 6), mat("#6b4a2b"), x, TOP + 0.08, z));
        city.add(mesh(new THREE.ConeGeometry(0.2, 0.42, 7), mat("#2f7d3a"), x, TOP + 0.36, z));
        continue;
      }
      const centre = 1 - Math.min(1, Math.abs(x) / 2.6);
      const h = 0.32 + rng() * 0.42 + centre * 0.65 + (2 - iz) * 0.14;
      tower(x + (rng() - 0.5) * 0.1, z + (rng() - 0.5) * 0.1, 0.5 + rng() * 0.12, 0.5 + rng() * 0.12, h, palette[Math.floor(rng() * palette.length)]);
    }
  }

  // The gold Supremacy tower in the middle.
  const gold = new THREE.MeshStandardMaterial({ color: "#f2c14b", metalness: 0.85, roughness: 0.25, emissive: "#3a2600" });
  const tiers = [[0.72, 0.95], [0.54, 0.7], [0.38, 0.5], [0.24, 0.32]];
  let y = TOP;
  for (const [w, h] of tiers) {
    const map = win.map.clone();
    const emap = win.emap.clone();
    map.repeat.set(3, h / 0.4);
    emap.repeat.copy(map.repeat);
    city.add(mesh(new THREE.BoxGeometry(w, h, w), new THREE.MeshStandardMaterial({ color: "#e0b54a", map, emissiveMap: emap, emissive: "#ffe39a", emissiveIntensity: 0.9, roughness: 0.25, metalness: 0.55 }), 0, y + h / 2, -1.2));
    city.add(mesh(new THREE.BoxGeometry(w + 0.06, 0.06, w + 0.06), gold, 0, y + h + 0.03, -1.2));
    y += h + 0.06;
  }
  city.add(mesh(new THREE.ConeGeometry(0.06, 0.5, 6), gold, 0, y + 0.25, -1.2));
  const beacon = mesh(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshStandardMaterial({ color: "#ff4b3e", emissive: "#ff2a1a", emissiveIntensity: 2 }), 0, y + 0.52, -1.2);
  city.add(beacon);
  animated.beacon = beacon;

  // The sign on the plaza.
  const sign = new THREE.Group();
  sign.position.set(0, TOP, 0.78);
  const logo = new THREE.MeshStandardMaterial({ map: logoTexture(), roughness: 0.45, emissive: "#ffffff", emissiveIntensity: 0.18 });
  logo.emissiveMap = logo.map;
  const panel = mesh(new THREE.BoxGeometry(2.7, 0.95, 0.06), [mat("#101c38"), mat("#101c38"), mat("#101c38"), mat("#101c38"), logo, logo], 0, 0.82, 0);
  sign.add(panel);
  for (const x of [-1.0, 1.0]) sign.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.4, 8), mat("#2a3348", { metalness: 0.5 }), x, 0.2, 0));
  city.add(sign);

  // Street lamps on the road corners and a few cars going round.
  for (const [x, z] of [[-3.35, -3.35], [3.35, -3.35], [-3.35, 3.35], [3.35, 3.35]]) {
    city.add(mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.5, 6), mat("#2a3348"), x, TOP + 0.25, z));
    const bulb = mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshStandardMaterial({ color: "#fff3c4", emissive: "#ffd66b", emissiveIntensity: 1.6 }), x, TOP + 0.52, z);
    city.add(bulb);
  }
  const carColors = ["#e8453c", "#f6c343", "#ffffff", "#2f8cf0", "#28b463"];
  for (let k = 0; k < 5; k++) {
    const car = new THREE.Group();
    const c = mat(carColors[k], { roughness: 0.35 });
    car.add(box(0.26, 0.07, 0.13, c, 0, 0.06, 0));
    car.add(box(0.14, 0.06, 0.11, mat("#9fd3ff", { emissive: "#16324a" }), -0.01, 0.12, 0));
    car.add(box(0.01, 0.025, 0.03, mat("#fff", { emissive: "#fff2a0", emissiveIntensity: 1.5 }), 0.13, 0.065, 0.04));
    car.add(box(0.01, 0.025, 0.03, mat("#fff", { emissive: "#fff2a0", emissiveIntensity: 1.5 }), 0.13, 0.065, -0.04));
    car.position.y = TOP;
    city.add(car);
    animated.cars.push({ car, s: k * 4.8, speed: 0.55 + k * 0.07 });
  }
  return { city, animated };
}

// Position along the ring road (a square loop) at distance s.
function roadAt(s) {
  const L = 6;
  const r = 3.0 - 0.12;
  s = ((s % (L * 4)) + L * 4) % (L * 4);
  const side = Math.floor(s / L);
  const t = (s % L) / L;
  const a = -r + t * 2 * r;
  if (side === 0) return { x: a, z: r, yaw: 0 };
  if (side === 1) return { x: r, z: -a, yaw: Math.PI / 2 };
  if (side === 2) return { x: -a, z: -r, yaw: Math.PI };
  return { x: -r, z: a, yaw: -Math.PI / 2 };
}

// ---------- dice ----------

const FACE_VALUES = [3, 4, 1, 6, 2, 5]; // +x, -x, +y, -y, +z, -z
const FACE_UP = [
  new THREE.Euler(0, 0, Math.PI / 2),
  new THREE.Euler(0, 0, -Math.PI / 2),
  new THREE.Euler(0, 0, 0),
  new THREE.Euler(Math.PI, 0, 0),
  new THREE.Euler(-Math.PI / 2, 0, 0),
  new THREE.Euler(Math.PI / 2, 0, 0),
];

function dieMaterials() {
  return FACE_VALUES.map((n) => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fbfbfd";
    ctx.fillRect(0, 0, 128, 128);
    const pips = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] }[n];
    ctx.fillStyle = n === 1 ? "#d7333f" : "#1b2035";
    for (const p of pips) {
      const x = 28 + ((p - 1) % 3) * 36;
      const y = 28 + Math.floor((p - 1) / 3) * 36;
      ctx.beginPath();
      ctx.arc(x, y, n === 1 ? 15 : 11, 0, Math.PI * 2);
      ctx.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.35 });
  });
}

function restQuat(value, yaw) {
  const q = new THREE.Quaternion().setFromEuler(FACE_UP[FACE_VALUES.indexOf(value)]);
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiply(q);
}

// ---------- the board ----------

export function createBoard3D({ icons: svgIcons, onSpaceClick }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const canvas = renderer.domElement;
  canvas.className = "board3d-canvas";

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
  scene.add(new THREE.HemisphereLight("#dfeaff", "#3a3f55", 1.6));
  const sun = new THREE.DirectionalLight("#fff1d6", 2.4);
  sun.position.set(-6, 12, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(innerWidth < 700 ? 1024 : 2048, innerWidth < 700 ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 30 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);

  // Table shadow catcher and the board itself.
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.35 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.3;
  ground.receiveShadow = true;
  scene.add(ground);
  const rim = mesh(new THREE.BoxGeometry(SIZE + 0.36, 0.34, SIZE + 0.36), mat("#1c2742", { roughness: 0.6 }), 0, -0.06, 0);
  scene.add(rim);
  scene.add(mesh(new THREE.BoxGeometry(SIZE + 0.42, 0.04, SIZE + 0.42), new THREE.MeshStandardMaterial({ color: "#d6a93a", metalness: 0.8, roughness: 0.3 }), 0, 0.1, 0));
  scene.add(mesh(new THREE.BoxGeometry(SIZE, 0.3, SIZE), mat("#24314f"), 0, 0, 0));

  const faceCanvas = document.createElement("canvas");
  faceCanvas.width = faceCanvas.height = TEX;
  const faceCtx = faceCanvas.getContext("2d");
  const faceTex = new THREE.CanvasTexture(faceCanvas);
  faceTex.colorSpace = THREE.SRGBColorSpace;
  faceTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const face = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE), new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.8 }));
  face.rotation.x = -Math.PI / 2;
  face.position.y = TOP + 0.001;
  face.receiveShadow = true;
  scene.add(face);

  const { city, animated } = buildCity();
  scene.add(city);

  // Glow over the space being bought or auctioned.
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: "#ffd84d", transparent: true, opacity: 0.4, depthWrite: false }));
  glow.rotation.x = -Math.PI / 2;
  glow.visible = false;
  scene.add(glow);

  // Gold marker over whoever's turn it is.
  const marker = mesh(new THREE.OctahedronGeometry(0.11), new THREE.MeshStandardMaterial({ color: "#ffd84d", emissive: "#b88a00", emissiveIntensity: 0.9, metalness: 0.6, roughness: 0.3 }));
  marker.scale.set(1, 1.6, 1);
  marker.castShadow = false;
  scene.add(marker);

  const buildings = new THREE.Group();
  scene.add(buildings);

  const dieMats = dieMaterials();
  const dice = [0, 1].map((k) => {
    const d = mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), dieMats);
    d.position.set(k ? 0.42 : -0.42, TOP + 0.21, 1.85);
    scene.add(d);
    return { mesh: d, anim: null, rest: new THREE.Vector3(k ? 0.42 : -0.42, TOP + 0.21, 1.85) };
  });

  // ---------- state ----------
  let view = null;
  let icons = {};
  let faceSig = "";
  let buildSig = "";
  const tokens = new Map(); // player id -> token
  const defaultPitch = () => (innerWidth < 700 ? 0.55 : 0.8);
  const cam = { yaw: 0, pitch: defaultPitch(), zoom: 1, target: new THREE.Vector3(0, 0, 0.1) };
  let host = null;
  let width = 0;
  let height = 0;
  let disposed = false;

  const playersById = () => Object.fromEntries((view?.players || []).map((p) => [p.id, p]));

  function redrawFace(force) {
    const players = playersById();
    const sig = JSON.stringify([Object.entries(view?.props || {}).map(([k, p]) => [k, p.owner && players[p.owner]?.color, p.mortgaged]), Object.keys(icons).length]);
    if (sig === faceSig && !force) return;
    faceSig = sig;
    drawBoard(faceCtx, view, icons, players);
    faceTex.needsUpdate = true;
  }
  loadIcons(svgIcons).then((loaded) => {
    icons = loaded;
    redrawFace(true);
  });
  if (document.fonts?.ready) document.fonts.ready.then(() => redrawFace(true));

  function rebuildBuildings() {
    const props = view?.props || {};
    const sig = JSON.stringify(Object.entries(props).filter(([, p]) => p.houses).map(([k, p]) => [k, p.houses]));
    if (sig === buildSig) return;
    buildSig = sig;
    buildings.clear();
    const green = mat("#3cc46a");
    const roof = mat("#1f7a3e");
    const red = mat("#e8453c", { roughness: 0.4 });
    for (const [k, p] of Object.entries(props)) {
      if (!p.houses) continue;
      const r = RECTS[k];
      const inward = [-r.out[0], -r.out[1]];
      const depth = CORNER;
      const bx = r.cx + inward[0] * (depth / 2 - BAND / 2 - 0.02);
      const bz = r.cz + inward[1] * (depth / 2 - BAND / 2 - 0.02);
      const tan = [r.out[1], -r.out[0]];
      if (p.houses === 5) {
        const t = new THREE.Group();
        t.add(mesh(new THREE.BoxGeometry(0.3, 0.42, 0.26), red, 0, 0.21, 0));
        t.add(mesh(new THREE.BoxGeometry(0.2, 0.14, 0.18), red, 0, 0.49, 0));
        t.add(mesh(new THREE.ConeGeometry(0.03, 0.18, 5), mat("#ffd84d", { metalness: 0.7 }), 0, 0.65, 0));
        t.position.set(bx, TOP, bz);
        t.rotation.y = Math.atan2(r.out[0], r.out[1]);
        buildings.add(t);
      } else {
        for (let h = 0; h < p.houses; h++) {
          const off = (h - (p.houses - 1) / 2) * 0.22;
          const hs = new THREE.Group();
          hs.add(mesh(new THREE.BoxGeometry(0.16, 0.13, 0.16), green, 0, 0.065, 0));
          const rf = mesh(new THREE.ConeGeometry(0.135, 0.1, 4), roof, 0, 0.18, 0);
          rf.rotation.y = Math.PI / 4;
          hs.add(rf);
          hs.position.set(bx + tan[0] * off, TOP, bz + tan[1] * off);
          buildings.add(hs);
        }
      }
    }
  }

  // Where a piece rests on a space, given who else is there.
  function slotFor(i, k, n, inCell) {
    const r = RECTS[i];
    const tan = [r.out[1], -r.out[0]];
    if (r.side === "corner") {
      if (i === CELL) {
        // Inside the cell, or "just visiting" along the edge.
        const inner = inCell ? 0.32 : -0.45;
        const t = (k - (n - 1) / 2) * 0.36;
        return [r.cx - r.out[0] * inner + tan[0] * t * 0.7, r.cz - r.out[1] * inner + tan[1] * t * 0.7];
      }
      const cols = n > 2 ? 2 : n;
      const row = Math.floor(k / 2);
      const col = k % 2;
      const tx = cols === 1 ? 0 : (col - 0.5) * 0.48;
      const tz = (row - (Math.ceil(n / 2) - 1) / 2) * 0.48;
      return [r.cx + tan[0] * tx - r.out[0] * tz, r.cz + tan[1] * tx - r.out[1] * tz];
    }
    const shift = SPACES[i].district ? 0.18 : 0.08;
    const along = n === 1 ? 0 : (k - (n - 1) / 2) * Math.min(0.34, 0.9 / (n - 1)) * 0.75;
    const deep = n > 2 ? ((k % 2) - 0.5) * 0.3 : 0;
    return [r.cx + r.out[0] * (shift + deep) + tan[0] * along, r.cz + r.out[1] * (shift + deep) + tan[1] * along];
  }
  const centerOf = (i) => [RECTS[i].cx + RECTS[i].out[0] * 0.15, RECTS[i].cz + RECTS[i].out[1] * 0.15];
  const restYaw = (i) => Math.atan2(-RECTS[i].travel[1], RECTS[i].travel[0]);

  function syncTokens() {
    const live = view.players.filter((p) => !p.out);
    for (const [id, t] of tokens) {
      const p = live.find((q) => q.id === id);
      if (!p || p.token !== t.kind || p.color !== t.color) {
        scene.remove(t.root);
        tokens.delete(id);
      }
    }
    for (const p of live) {
      let t = tokens.get(p.id);
      if (!t) {
        const root = buildPiece(p.token, p.color);
        scene.add(root);
        const [x, z] = centerOf(p.pos);
        root.position.set(x, TOP, z);
        t = { id: p.id, kind: p.token, color: p.color, root, at: p.pos, queue: [], hop: null, startAt: 0, yaw: restYaw(p.pos), phase: Math.random() * 6 };
        root.rotation.y = t.yaw;
        tokens.set(p.id, t);
      }
      t.inCell = p.inCell;
      if (!t.queue.length && !t.hop && t.at !== p.pos) t.queue = [p.pos];
    }
  }

  // Where each piece should rest, based on the space it is *shown* on (not the
  // space the game says it's on, which it may still be walking to). `extra`
  // pretends one piece has already arrived somewhere, for its final hop.
  function slotTargets(extra) {
    const byId = Object.fromEntries(view.players.map((p) => [p.id, p]));
    const groups = {};
    for (const t of tokens.values()) {
      const p = byId[t.id];
      if (!p || p.out) continue;
      const at = extra && extra.id === t.id ? extra.space : t.at;
      const inCell = at === p.pos && p.inCell;
      (groups[`${at}:${inCell ? 1 : 0}`] ||= []).push({ id: t.id, at, inCell });
    }
    const out = {};
    for (const set of Object.values(groups)) set.forEach((q, k) => (out[q.id] = slotFor(q.at, k, set.length, q.inCell)));
    return out;
  }

  // ---------- camera & input ----------

  // Fit the board snugly: find the distance at which its corners and the
  // tower top just fit in the frame, then apply the player's zoom.
  const FIT = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => new THREE.Vector3(x * (HALF + 0.2), 0, z * (HALF + 0.2)));
  FIT.push(new THREE.Vector3(0, 2.6, -1.2));
  function setCamera(dist) {
    const t = cam.target;
    camera.position.set(t.x + dist * Math.sin(cam.pitch) * Math.sin(cam.yaw), t.y + dist * Math.cos(cam.pitch), t.z + dist * Math.sin(cam.pitch) * Math.cos(cam.yaw));
    camera.lookAt(t);
    camera.updateMatrixWorld();
  }
  function placeCamera() {
    let lo = 4;
    let hi = 60;
    const v = new THREE.Vector3();
    for (let k = 0; k < 22; k++) {
      const mid = (lo + hi) / 2;
      setCamera(mid);
      const fits = FIT.every((p) => {
        v.copy(p).project(camera);
        return Math.abs(v.x) < 0.96 && Math.abs(v.y) < 0.94;
      });
      if (fits) hi = mid;
      else lo = mid;
    }
    setCamera(hi * cam.zoom);
  }

  function resize() {
    if (!host) return;
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h || (w === width && h === height)) return;
    width = w;
    height = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    placeCamera();
  }
  const ro = new ResizeObserver(resize);

  const pointers = new Map();
  let drag = null;
  canvas.addEventListener("pointerdown", (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) drag = { x: e.clientX, y: e.clientY, moved: 0, touch: e.pointerType === "touch" };
    else drag = null;
    if (e.pointerType !== "touch") canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    if (pointers.size === 2) {
      const pts = [...pointers.values()];
      const before = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const now = [...pointers.values()];
      const after = Math.hypot(now[0].x - now[1].x, now[0].y - now[1].y);
      if (before > 0) cam.zoom = THREE.MathUtils.clamp(cam.zoom * (before / after), 0.45, 1.4);
      placeCamera();
      return;
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!drag) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    cam.yaw -= dx * 0.008;
    if (!drag.touch) cam.pitch = THREE.MathUtils.clamp(cam.pitch - dy * 0.006, 0.2, 1.15);
    placeCamera();
  });
  const endPointer = (e) => {
    const wasDrag = drag;
    pointers.delete(e.pointerId);
    if (e.type === "pointerup" && wasDrag && wasDrag.moved < 8 && pointers.size === 0) {
      const rect = canvas.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, camera);
      const hit = new THREE.Vector3();
      if (ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -TOP), hit)) {
        const i = spaceAt(hit.x, hit.z);
        if (i !== null) onSpaceClick?.(i);
      }
    }
    if (!pointers.size) drag = null;
  };
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    cam.zoom = THREE.MathUtils.clamp(cam.zoom * (1 + Math.sign(e.deltaY) * 0.08), 0.45, 1.4);
    placeCamera();
  }, { passive: false });
  canvas.addEventListener("dblclick", () => resetView());

  function resetView() {
    cam.yaw = 0;
    cam.pitch = defaultPitch();
    cam.zoom = 1;
    placeCamera();
  }

  // ---------- animation loop ----------

  let last = performance.now();
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  const angleLerp = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

  function tick(now) {
    if (disposed) return;
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!canvas.isConnected || document.hidden) return;
    const time = now / 1000;

    // Cars and the tower light.
    for (const c of animated.cars) {
      c.s += c.speed * dt;
      const p = roadAt(c.s);
      c.car.position.x = p.x;
      c.car.position.z = p.z;
      c.car.rotation.y = p.yaw;
    }
    animated.beacon.material.emissiveIntensity = 1 + Math.max(0, Math.sin(time * 3)) * 2.5;

    // Dice.
    for (const d of dice) {
      if (!d.anim) continue;
      const a = d.anim;
      const t = Math.max(0, Math.min(1, (now - a.t0) / a.dur));
      const e = ease(t);
      d.mesh.position.lerpVectors(a.from, d.rest, e);
      const bounce = Math.abs(Math.cos(t * Math.PI * 2.5)) * Math.pow(1 - t, 1.6);
      d.mesh.position.y = TOP + 0.21 + bounce * 1.6;
      const spin = new THREE.Quaternion().setFromAxisAngle(a.axis, a.spin * Math.pow(1 - t, 2));
      d.mesh.quaternion.copy(a.end).multiply(spin);
      if (t >= 1) d.anim = null;
    }

    // Pieces.
    const targets = view ? slotTargets() : {};
    for (const t of tokens.values()) {
      const u = t.root.userData;
      let moving = false;
      if (!t.hop && t.queue.length && now >= t.startAt) {
        const next = t.queue.shift();
        const final = !t.queue.length;
        const [tx, tz] = final ? slotTargets({ id: t.id, space: next })[t.id] : centerOf(next);
        const from = t.root.position.clone();
        const dist = Math.hypot(tx - from.x, tz - from.z);
        const jump = dist > 1.8;
        t.hop = { from, to: new THREE.Vector3(tx, TOP, tz), t0: now, dur: jump ? 450 + dist * 45 : 190, h: jump ? 0.5 + dist * 0.12 : 0.32, space: next };
        if (dist > 0.01) t.yaw = Math.atan2(-(tz - from.z), tx - from.x);
      }
      if (t.hop) {
        moving = true;
        const h = t.hop;
        const k = Math.min(1, (now - h.t0) / h.dur);
        t.root.position.lerpVectors(h.from, h.to, k);
        u.hop.position.y = Math.sin(Math.PI * k) * h.h;
        u.hop.scale.set(1, 1, 1);
        if (k >= 1) {
          t.at = h.space;
          t.hop = null;
          t.land = now;
        }
      } else if (targets[t.id]) {
        const [tx, tz] = targets[t.id];
        const kk = 1 - Math.exp(-dt * 8);
        t.root.position.x += (tx - t.root.position.x) * kk;
        t.root.position.z += (tz - t.root.position.z) * kk;
        if (!t.queue.length) t.yaw = angleLerp(t.yaw, restYaw(t.at), 1 - Math.exp(-dt * 3));
      }
      // Squash a little on landing.
      if (t.land && now - t.land < 180) {
        const s = Math.sin(((now - t.land) / 180) * Math.PI) * 0.16;
        u.hop.scale.set(1 + s * 0.5, 1 - s, 1 + s * 0.5);
      } else if (!t.hop) u.hop.scale.set(1, 1, 1);
      t.root.rotation.y = angleLerp(t.root.rotation.y, t.yaw, moving ? 0.35 : 1 - Math.exp(-dt * 6));
      for (const w of u.wheels) w.rotation.z -= (moving ? 22 : 0) * dt;
      if (u.rotor) {
        u.rotor.rotation.y += (moving ? 40 : 16) * dt;
        u.model.position.y = 0.05 + Math.sin(time * 2 + t.phase) * 0.03 + 0.04;
      }
      if (u.rider) u.rider.userData.head.rotation.y = Math.sin(time * 0.9 + t.phase) * 0.35;
    }

    // Turn marker and the glow.
    const active = view && view.status === "playing" ? tokens.get(view.players[view.turn]?.id) : null;
    marker.visible = !!active;
    if (active) {
      marker.position.set(active.root.position.x, TOP + 0.95 + active.root.userData.hop.position.y + Math.sin(time * 3) * 0.06, active.root.position.z);
      marker.rotation.y = time * 1.8;
    }
    if (glow.visible) glow.material.opacity = 0.3 + Math.sin(time * 5) * 0.18;

    renderer.render(scene, camera);
  }
  requestAnimationFrame(tick);

  // ---------- what ui.js calls ----------

  return {
    canvas,
    mount(el) {
      if (host !== el) {
        if (host) ro.unobserve(host);
        host = el;
        ro.observe(el);
        width = height = 0;
      }
      if (canvas.parentNode !== el) el.appendChild(canvas);
      resize();
    },
    sync(v) {
      view = v;
      redrawFace();
      rebuildBuildings();
      syncTokens();
      const lit = v.phase === "buy" ? v.offer : v.phase === "auction" ? v.auction?.space : null;
      glow.visible = lit !== null && lit !== undefined && v.status === "playing";
      if (glow.visible) {
        const r = RECTS[lit];
        glow.scale.set(r.w - 0.06, r.d - 0.06, 1);
        glow.position.set(r.cx, TOP + 0.01, r.cz);
      }
      if (v.dice && !dice.some((d) => d.anim)) {
        dice.forEach((d, k) => {
          if (d.shown !== v.dice[k]) {
            d.mesh.quaternion.copy(restQuat(v.dice[k], k ? 0.3 : -0.2));
            d.shown = v.dice[k];
          }
        });
      }
    },
    walk(pid, path, delay = 0) {
      const t = tokens.get(pid);
      if (!t) return;
      t.queue = path.slice();
      t.startAt = performance.now() + delay;
    },
    roll(values) {
      const now = performance.now();
      dice.forEach((d, k) => {
        const yaw = (Math.random() - 0.5) * 1.2;
        d.anim = {
          t0: now + k * 60,
          dur: 900,
          from: new THREE.Vector3((k ? 0.9 : -0.9) + (Math.random() - 0.5) * 0.4, TOP + 1.8, 3.4),
          end: restQuat(values[k], yaw),
          axis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
          spin: 14 + Math.random() * 8,
        };
        d.shown = values[k];
      });
    },
    resetView,
    positions: () => [...tokens.values()].map((t) => ({ id: t.id, at: t.at, x: +t.root.position.x.toFixed(2), z: +t.root.position.z.toFixed(2) })),
    dispose() {
      disposed = true;
      ro.disconnect();
      renderer.dispose();
    },
  };
}
