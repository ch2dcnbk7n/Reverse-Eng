// Local preview of the combined site: builds it, then serves dist/ and each
// game's API at /api/<slug>/ with an in-memory store.
// Usage: node scripts/dev-server.mjs [port]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "./build.mjs";

const root = fileURLToPath(new URL("../dist/", import.meta.url));
const port = Number(process.argv[2]) || 8888;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };

const handlers = {};
for (const g of await build()) {
  const { createHandler } = await import(pathToFileURL(join(g.dir, "server", "handler.js")));
  const { createMemoryStore } = await import(pathToFileURL(join(g.dir, "server", "memory-store.js")));
  handlers[g.slug] = createHandler(createMemoryStore());
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  const api = url.pathname.match(/^\/api\/([^/]+)\//);
  if (api) {
    const handle = handlers[api[1]];
    if (!handle) return res.writeHead(404).end("Not found");
    const body = req.method === "POST" ? await new Promise((r) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => r(b)); }) : undefined;
    const out = await handle(new Request(url, { method: req.method, body }));
    res.writeHead(out.status, Object.fromEntries(out.headers));
    return res.end(await out.text());
  }
  let path = normalize(join(root, decodeURIComponent(url.pathname)));
  if (!path.startsWith(root)) return res.writeHead(403).end();
  if (path.endsWith("/") || !extname(path)) path = join(path, "index.html");
  try {
    const data = await readFile(path);
    res.writeHead(200, { "content-type": types[extname(path)] || "application/octet-stream" }).end(data);
  } catch {
    res.writeHead(404).end("Not found");
  }
}).listen(port, () => console.log(`Game Room on http://localhost:${port}`));
