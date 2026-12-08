import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "../scripts/build.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const games = await build();

test("the home page links to every game", async () => {
  const home = await readFile(join(root, "dist", "index.html"), "utf8");
  assert.ok(games.length >= 2);
  for (const g of games) {
    assert.ok(home.includes(`href="/${g.slug}/"`), g.slug);
    assert.ok(home.includes(g.name), g.name);
  }
});

for (const g of games) {
  test(`${g.name}: the copy works from /${g.slug}/`, async () => {
    const dir = join(root, "dist", g.slug);
    const html = await readFile(join(dir, "index.html"), "utf8");
    assert.ok(html.includes(`<base href="/${g.slug}/" />`));
    assert.doesNotMatch(html.replace(/<base [^>]*>/, ""), /(href|src)="\/(?!\/)/, "no links left pointing at the site root");
    for (const [, file] of html.replace(/<base [^>]*>/, "").matchAll(/(?:href|src)="(?!https?:)([^"]+)"/g)) {
      assert.ok(existsSync(join(dir, file)), `${file} is in the copy`);
    }
    const web = await readFile(join(dir, "web.js"), "utf8");
    assert.ok(web.includes(`fetch(\`/api/${g.slug}/\${path}\``));
    assert.ok(!web.includes("fetch(`/api/${path}`"));
    const fn = await readFile(join(root, "netlify", "functions", `${g.slug}.mjs`), "utf8");
    assert.ok(fn.includes(`path: "/api/${g.slug}/*"`));
    assert.ok(fn.includes(JSON.stringify(g.store)));
  });

  test(`${g.name}: its server answers at /api/${g.slug}/`, async () => {
    const { createHandler } = await import(pathToFileURL(join(g.dir, "server", "handler.js")));
    const { createMemoryStore } = await import(pathToFileURL(join(g.dir, "server", "memory-store.js")));
    const handle = createHandler(createMemoryStore());
    const post = (route, body) =>
      handle(new Request(`http://x/api/${g.slug}/${route}`, { method: "POST", body: JSON.stringify(body) }));
    const created = await (await post("create", { name: "Ana" })).json();
    assert.match(created.code, /^[A-Z]{5}$/);
    const joined = await post("join", { code: created.code, name: "Ben" });
    assert.equal(joined.status, 200);
    const q = new URLSearchParams({ code: created.code, token: created.token, seq: -1 });
    const state = await (await handle(new Request(`http://x/api/${g.slug}/state?${q}`))).json();
    assert.equal(state.view.players.length, 2);
  });

  test(`${g.name}: its own tests still pass`, () => {
    execFileSync(process.execPath, ["--test", "test/*.test.js"], { cwd: g.dir, stdio: "pipe" });
  });
}
