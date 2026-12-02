// ESD 管理系統 — zero-dependency Node.js server (Node 18+).
//   node server.js            → http://<this-machine>:8080
//   PORT=80 ESD_DATA=D:\esd-data node server.js
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { networkInterfaces } from "node:os";
import { Store, httpError } from "./lib/store.js";
import { qrSvg } from "./lib/qr.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || "0.0.0.0";
const DATA = process.env.ESD_DATA || join(HERE, "data");
const store = new Store(DATA, { demo: process.env.ESD_DEMO !== "0" });

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8" };

// ------------------------------------------------------------ live updates (Server-Sent Events)
const clients = new Set();
store.onChange((event) => {
  const line = `event: update\ndata: ${JSON.stringify({ type: event.type, ts: Date.now() })}\n\n`;
  for (const res of clients) res.write(line);
});
setInterval(() => {
  for (const res of clients) res.write(": ping\n\n");
}, 25000).unref();

// ------------------------------------------------------------ helpers
const send = (res, status, body, type = "application/json; charset=utf-8", extra = {}) => {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store", ...extra });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 2_000_000) throw httpError(413, "資料太大");
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw httpError(400, "JSON 格式錯誤");
  }
}
const requireAdmin = (req) => {
  if (req.headers["x-admin-pin"] !== store.master.config.adminPin) throw httpError(401, "管理密碼錯誤");
};

// ------------------------------------------------------------ routes
async function api(req, res, url) {
  const path = url.pathname;
  const method = req.method;
  const q = Object.fromEntries(url.searchParams);

  if (path === "/api/stream") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
    res.write("retry: 3000\n\n");
    clients.add(res);
    req.on("close", () => clients.delete(res));
    return;
  }
  if (method === "GET" && path === "/api/summary") return send(res, 200, store.summary());
  if (method === "GET" && path === "/api/master") return send(res, 200, store.publicMaster());
  if (method === "GET" && path === "/api/shift") return send(res, 200, store.shiftOf());

  let m;
  if (method === "GET" && (m = path.match(/^\/api\/stations\/([^/]+)$/))) {
    const id = decodeURIComponent(m[1]);
    const station = store.station(id);
    if (!station) throw httpError(404, "找不到工站");
    const cur = store.shiftOf();
    return send(res, 200, {
      station,
      zone: store.master.zones.find((z) => z.id === station.zone) || null,
      shift: cur,
      items: store.dueItems(id),
      checks: store.checks.filter((c) => c.station === id && c.bizDate === cur.bizDate && c.shift === cur.shift).map((c) => ({ ...c, name: store.person(c.person)?.name || c.person })),
      tickets: store.tickets.filter((t) => t.station === id && t.status !== "closed"),
      devices: store.master.devices.filter((d) => d.station === id),
    });
  }
  if (method === "GET" && (m = path.match(/^\/api\/people\/([^/]+)$/))) {
    const p = store.person(decodeURIComponent(m[1]));
    if (!p) throw httpError(404, "查無此工號");
    return send(res, 200, p);
  }
  if (method === "POST" && path === "/api/checks") {
    const body = await readBody(req);
    return send(res, 201, store.addCheck(body));
  }
  if (method === "GET" && path === "/api/checks") return send(res, 200, store.listChecks(q).slice(-5000));
  if (method === "GET" && path === "/api/export/checks.csv") {
    const name = `esd-checks-${q.from || "all"}-${q.to || "now"}.csv`;
    return send(res, 200, store.checksCsv(q), "text/csv; charset=utf-8", { "content-disposition": `attachment; filename="${name}"` });
  }
  if (method === "GET" && path === "/api/tickets") {
    const days = Number(q.days || 7);
    const since = Date.now() - days * 86400000;
    return send(res, 200, store.tickets.filter((t) => t.status !== "closed" || new Date(t.closedTs || t.ts).getTime() >= since).slice(-500));
  }
  if (method === "POST" && path === "/api/tickets") {
    const body = await readBody(req);
    if (!store.station(body.station)) throw httpError(400, "找不到工站");
    if (!String(body.title || "").trim()) throw httpError(400, "請填寫異常內容");
    return send(res, 201, store.openTicket({ station: body.station, title: body.title, detail: body.detail, person: body.by || null }));
  }
  if (method === "POST" && (m = path.match(/^\/api\/tickets\/([^/]+)$/))) {
    const body = await readBody(req);
    return send(res, 200, store.updateTicket(decodeURIComponent(m[1]), body));
  }
  if (method === "POST" && path === "/api/admin/login") {
    requireAdmin(req);
    return send(res, 200, { ok: true });
  }
  if (method === "PUT" && (m = path.match(/^\/api\/master\/(zones|stations|people|devices|items)$/))) {
    requireAdmin(req);
    store.replaceCollection(m[1], await readBody(req));
    return send(res, 200, { ok: true });
  }
  if (method === "PUT" && path === "/api/config") {
    requireAdmin(req);
    store.updateConfig(await readBody(req));
    return send(res, 200, { ok: true });
  }
  if (method === "GET" && path === "/api/qr.svg") {
    if (!q.text || q.text.length > 250) throw httpError(400, "text 參數錯誤");
    return send(res, 200, qrSvg(q.text, { scale: Number(q.scale || 4) }), "image/svg+xml", { "cache-control": "max-age=86400" });
  }
  throw httpError(404, "找不到 API");
}

async function staticFile(res, url) {
  let path = decodeURIComponent(url.pathname);
  if (path === "/") path = "/index.html";
  const file = normalize(join(HERE, "public", path));
  if (!file.startsWith(join(HERE, "public"))) throw httpError(403, "forbidden");
  try {
    const body = await readFile(file);
    const cache = extname(file) === ".woff2" ? "public, max-age=31536000, immutable" : "no-cache";
    send(res, 200, body, TYPES[extname(file)] || "application/octet-stream", { "cache-control": cache });
  } catch {
    throw httpError(404, "找不到頁面");
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://local");
  try {
    if (url.pathname.startsWith("/api/")) await api(req, res, url);
    else await staticFile(res, url);
  } catch (err) {
    const status = err.status || 500;
    if (status === 500) console.error(err);
    if (!res.headersSent) send(res, status, { error: err.message || "伺服器錯誤" });
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  const ips = Object.values(networkInterfaces()).flat().filter((n) => n && n.family === "IPv4" && !n.internal).map((n) => n.address);
  console.log(`ESD 管理系統已啟動  資料夾：${DATA}`);
  console.log(`  本機：  http://localhost:${PORT}`);
  for (const ip of ips) console.log(`  區網：  http://${ip}:${PORT}   ← 現場平板/手機與戰情電視用這個網址`);
});

export { server, store };
