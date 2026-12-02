// Build a single-file, offline prototype of the ESD system: open it by double-clicking, no Node, no server.
//
//   node tools/build-prototype.mjs <source esd-system folder> <version label> <output.html> [other-version file name]
//
// Every page, the stylesheet, the fonts, the shared front-end code, the business rules (lib/store.js),
// the demo data (lib/seed.js) and the QR encoder (lib/qr.js) are inlined. The HTTP API is replaced by an
// in-browser copy of server.js that stores its data in localStorage, so checks, tickets, master data,
// QR labels and CSV export all work. Two tabs of the same file stay in sync, like the real live updates.
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join, basename } from "node:path";

const [src, version, out, other] = process.argv.slice(2);
if (!src || !version || !out) {
  console.error("usage: node tools/build-prototype.mjs <esd-system dir> <version> <out.html> [other version file]");
  process.exit(1);
}
const read = (p) => readFileSync(join(src, p), "utf8");
const stripModule = (code) =>
  code
    .split("\n")
    .filter((line) => !/^import\s/.test(line))
    .join("\n")
    .replace(/^export\s+/gm, "");

// ------------------------------------------------------------------ stylesheet with fonts inlined
let css = read("public/assets/app.css");
css = css.replace(/url\("fonts\/([^"]+\.woff2)"\)/g, (_, file) => {
  const b64 = readFileSync(join(src, "public/assets/fonts", file)).toString("base64");
  return `url("data:font/woff2;base64,${b64}")`;
});

// ------------------------------------------------------------------ pages
const common = stripModule(read("public/assets/common.js"));
const PAGE_FILES = readdirSync(join(src, "public")).filter((f) => f.endsWith(".html"));
const pages = {};
for (const file of PAGE_FILES) {
  let html = read(`public/${file}`);
  html = html.replace(/<link rel="preload"[^>]*>\s*/g, "");
  html = html.replace(/<link rel="stylesheet" href="assets\/app\.css">\s*/, ""); // shared stylesheet is in the shell, once
  html = html.replace(/<script type="module">([\s\S]*?)<\/script>/g, (_, code) => {
    code = code.replace(/^import \{[^}]*\} from "\.\/assets\/common\.js";\s*$/m, () => common);
    code = code
      .replace(/location\.search/g, "__ESD.search")
      .replace(/history\.replaceState\(null, "", /g, "__ESD.replace(")
      .replace(/src="\/api\/qr\.svg\?text=\$\{encodeURIComponent\(url\)\}&scale=4"/g, 'src="${__ESD.qr(url)}"')
      .replace(/localStorage\.getItem\("esd\.base"\) \|\| location\.origin/g, 'localStorage.getItem("esd.base") || "http://10.1.2.3:8080"');
    return `<script type="module">${code}</script>`;
  });
  pages[file] = html;
}

// ------------------------------------------------------------------ business rules, demo data, QR, as one browser bundle
const libs = ["lib/qr.js", "lib/seed.js", "lib/store.js"].map((p) => stripModule(read(p))).join("\n");

const RUNTIME = `
(function () {
  "use strict";
  const VERSION = ${JSON.stringify(version)};
  const PREFIX = "esdproto." + VERSION + ":";

  // ---- node:fs / node:path / node:crypto, backed by localStorage
  const ls = window.localStorage;
  const existsSync = (p) => ls.getItem(PREFIX + p) !== null;
  const mkdirSync = () => {};
  const readFileSync = (p) => { const v = ls.getItem(PREFIX + p); if (v === null) throw new Error("ENOENT " + p); return v; };
  const writeFileSync = (p, data) => ls.setItem(PREFIX + p, String(data));
  const appendFileSync = (p, data) => ls.setItem(PREFIX + p, (ls.getItem(PREFIX + p) || "") + String(data));
  const renameSync = (a, b) => { ls.setItem(PREFIX + b, ls.getItem(PREFIX + a)); ls.removeItem(PREFIX + a); };
  const join = (...parts) => parts.join("/").replace(/\\/+/g, "/");
  const randomUUID = () => (crypto.randomUUID ? crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === "x" ? r : (r & 3) | 8).toString(16); }));

  ${libs}

  // ---- the API, as in server.js
  let store = new Store("/data", { demo: true });
  const listeners = new Set();
  const notify = () => listeners.forEach((fn) => fn());
  const hook = () => store.onChange(notify);
  hook();
  // another tab of this prototype changed the data: reload it and tell the page
  let reloadTimer = 0;
  window.addEventListener("storage", (e) => {
    if (!e.key || !e.key.startsWith(PREFIX) || e.key.endsWith(".tmp")) return;
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => { store = new Store("/data", { demo: true }); hook(); notify(); }, 120);
  });

  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8" } });
  function requireAdmin(headers) {
    if ((headers["x-admin-pin"] || "") !== store.master.config.adminPin) throw httpError(401, "管理密碼錯誤");
  }
  function handle(method, url, body, headers) {
    const path = url.pathname;
    const q = Object.fromEntries(url.searchParams);
    let m;
    if (method === "GET" && path === "/api/summary") return json(200, store.summary());
    if (method === "GET" && path === "/api/master") return json(200, store.publicMaster());
    if (method === "GET" && path === "/api/shift") return json(200, store.shiftOf());
    if (method === "GET" && (m = path.match(/^\\/api\\/stations\\/([^/]+)$/))) {
      const id = decodeURIComponent(m[1]);
      const station = store.station(id);
      if (!station) throw httpError(404, "找不到工站");
      const cur = store.shiftOf();
      return json(200, {
        station,
        zone: store.master.zones.find((z) => z.id === station.zone) || null,
        shift: cur,
        items: store.dueItems(id),
        checks: store.checks.filter((c) => c.station === id && c.bizDate === cur.bizDate && c.shift === cur.shift).map((c) => ({ ...c, name: store.person(c.person)?.name || c.person })),
        tickets: store.tickets.filter((t) => t.station === id && t.status !== "closed"),
        devices: store.master.devices.filter((d) => d.station === id),
      });
    }
    if (method === "GET" && (m = path.match(/^\\/api\\/people\\/([^/]+)$/))) {
      const p = store.person(decodeURIComponent(m[1]));
      if (!p) throw httpError(404, "查無此工號");
      return json(200, p);
    }
    if (method === "POST" && path === "/api/checks") return json(201, store.addCheck(body));
    if (method === "GET" && path === "/api/checks") return json(200, store.listChecks(q).slice(-5000));
    if (method === "GET" && path === "/api/tickets") {
      const since = Date.now() - Number(q.days || 7) * 86400000;
      return json(200, store.tickets.filter((t) => t.status !== "closed" || new Date(t.closedTs || t.ts).getTime() >= since).slice(-500));
    }
    if (method === "POST" && path === "/api/tickets") {
      if (!store.station(body.station)) throw httpError(400, "找不到工站");
      if (!String(body.title || "").trim()) throw httpError(400, "請填寫異常內容");
      return json(201, store.openTicket({ station: body.station, title: body.title, detail: body.detail, person: body.by || null }));
    }
    if (method === "POST" && (m = path.match(/^\\/api\\/tickets\\/([^/]+)$/))) return json(200, store.updateTicket(decodeURIComponent(m[1]), body));
    if (method === "POST" && path === "/api/admin/login") { requireAdmin(headers); return json(200, { ok: true }); }
    if (method === "PUT" && (m = path.match(/^\\/api\\/master\\/(zones|stations|people|devices|items)$/))) { requireAdmin(headers); store.replaceCollection(m[1], body); return json(200, { ok: true }); }
    if (method === "PUT" && path === "/api/config") { requireAdmin(headers); store.updateConfig(body); return json(200, { ok: true }); }
    if (method === "GET" && path === "/api/qr.svg") return new Response(qrSvg(q.text || "", { scale: Number(q.scale || 4) }), { headers: { "content-type": "image/svg+xml" } });
    throw httpError(404, "找不到 API");
  }

  const realFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url, "http://prototype.local/");
    if (!url.pathname.startsWith("/api/")) return realFetch(input, init);
    const method = (init.method || "GET").toUpperCase();
    const headers = {};
    for (const [k, v] of Object.entries(init.headers || {})) headers[k.toLowerCase()] = v;
    let body = {};
    try { body = init.body ? JSON.parse(init.body) : {}; } catch { return json(400, { error: "JSON 格式錯誤" }); }
    await new Promise((r) => setTimeout(r, 40)); // feel like a network round trip
    try { return handle(method, url, body, headers); }
    catch (err) { return json(err.status || 500, { error: err.message || "錯誤" }); }
  };

  // Server-Sent Events, replaced by the same in-page notifications
  window.EventSource = class {
    constructor() {
      this.handlers = [];
      this.fire = () => this.handlers.forEach((fn) => fn({ data: "{}" }));
      listeners.add(this.fire);
      setTimeout(() => this.onopen && this.onopen(), 0);
    }
    addEventListener(type, fn) { if (type === "update") this.handlers.push(fn); }
    close() { listeners.delete(this.fire); }
  };

  // ---- routing inside one file: #/page.html?query
  const route = (() => {
    const h = decodeURIComponent(location.hash.replace(/^#\\/?/, ""));
    const [page, query = ""] = h.split("?");
    return { page: /^[\\w-]+\\.html$/.test(page) ? page : "index.html", search: query ? "?" + query : "" };
  })();
  const fileUrl = location.href.split("#")[0];
  function go(href, newTab) {
    const target = href.startsWith("?") ? route.page + href : href;
    if (newTab) { window.open(fileUrl + "#/" + target, "_blank"); return; }
    location.hash = "#/" + target;
    location.reload();
  }
  function downloadCsv(href) {
    const url = new URL(href, "http://prototype.local/");
    const q = Object.fromEntries(url.searchParams);
    const blob = new Blob([store.checksCsv(q)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "esd-checks-" + (q.from || "all") + "-" + (q.to || "now") + ".csv";
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a || e.defaultPrevented) return;
    const href = a.getAttribute("href");
    if (href.includes("/api/export/checks.csv")) { e.preventDefault(); downloadCsv(href); return; }
    if (/^[\\w-]+\\.html(\\?.*)?$/.test(href) || href.startsWith("?")) {
      if (/^esd-prototype-/.test(href)) return; // the link to the other version file
      e.preventDefault();
      go(href, a.target === "_blank" || e.ctrlKey || e.metaKey);
    }
  }, true);

  window.__ESD = {
    version: VERSION,
    page: route.page,
    search: route.search,
    replace: (href) => history.replaceState(null, "", "#/" + href),
    qr: (text) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(qrSvg(text, { scale: 4 })),
    reset() {
      Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k));
      location.reload();
    },
  };
})();
`;

// ------------------------------------------------------------------ boot: render the page for the current route
const BOOT = `
(function () {
  const PAGES = JSON.parse(document.getElementById("esd-pages").textContent);
  const html = PAGES[__ESD.page] || PAGES["index.html"];
  const doc = new DOMParser().parseFromString(html, "text/html");
  document.title = doc.title + "｜原型 " + __ESD.version;
  for (const el of [...doc.head.children]) if (!/^(SCRIPT|TITLE|META)$/.test(el.tagName)) document.head.append(document.importNode(el, true));
  for (const attr of [...doc.body.attributes]) document.body.setAttribute(attr.name, attr.value);
  const scripts = [];
  for (const node of [...doc.body.childNodes]) {
    if (node.nodeName === "SCRIPT") scripts.push(node);
    else document.body.append(document.importNode(node, true));
  }
  // the prototype strip, not shown on the war-room TV
  if (!/(^|[?&])tv=/.test(__ESD.search)) {
    const strip = document.getElementById("proto-strip").content.cloneNode(true);
    document.body.prepend(strip);
    document.getElementById("proto-reset").addEventListener("click", () => {
      if (confirm("清除這個原型在瀏覽器中的所有資料，重新產生示範資料？")) __ESD.reset();
    });
  }
  for (const old of scripts) {
    const s = document.createElement("script");
    if (old.type) s.type = old.type;
    s.textContent = old.textContent;
    document.body.append(s);
  }
})();
`;

const otherLink = other ? `<a class="proto-link" href="${other}">開啟另一版原型（${other.replace(/^esd-prototype-|\.html$/g, "")}）</a>` : "";
const shell = `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>ESD 管理系統原型 ${version}</title>
<style>
  .proto-strip { position: relative; z-index: 60; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; padding: 7px 16px; background: #1b1f2a; color: #e9ecf3; font: 500 12.5px/1.4 system-ui, -apple-system, "Segoe UI", "Microsoft JhengHei", "PingFang TC", sans-serif; }
  .proto-strip b { color: #fff; letter-spacing: 0.02em; }
  .proto-strip .proto-tag { padding: 1px 8px; border-radius: 999px; background: #fbb315; color: #111; font-weight: 800; font-size: 11.5px; }
  .proto-strip .proto-sp { flex: 1; }
  .proto-strip button, .proto-strip .proto-link { appearance: none; border: 1px solid rgba(255,255,255,.28); background: transparent; color: #fff; border-radius: 8px; padding: 3px 10px; font: inherit; cursor: pointer; text-decoration: none; }
  .proto-strip button:hover, .proto-strip .proto-link:hover { background: rgba(255,255,255,.1); }
  @media print { .proto-strip { display: none; } }
</style>
<style id="esd-app-css">${css}</style>
<script>${RUNTIME.replace(/<\/(script)/gi, "<\\/$1")}</script>
</head>
<body>
<template id="proto-strip"><div class="proto-strip" role="note"><span class="proto-tag">PROTOTYPE</span><b>ESD 管理系統 ${version} · 討論用原型</b><span>資料只存在這台電腦的瀏覽器；可開兩個分頁示範即時同步</span><span class="proto-sp"></span>${otherLink}<button type="button" id="proto-reset">重置示範資料</button></div></template>
<script type="application/json" id="esd-pages">${JSON.stringify(pages).replace(/<\//g, "<\\/")}</script>
<script>${BOOT}</script>
</body>
</html>
`;
writeFileSync(out, shell);
console.log(`wrote ${out}  ${(shell.length / 1024).toFixed(0)} KB  pages: ${Object.keys(pages).join(", ")}`);
