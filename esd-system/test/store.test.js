import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Store } from "../lib/store.js";
import { qrMatrix } from "../lib/qr.js";

const fresh = () => new Store(mkdtempSync(join(tmpdir(), "esd-test-")), { demo: false });
const at = (h, m = 0, day = 15) => new Date(2026, 5, day, h, m, 0);
const passAll = (store, stationId) =>
  store.dueItems(stationId).map((it) => ({ item: it.id, value: it.mode === "passfail" ? true : it.id === "rh" ? 50 : it.id === "ionizer" ? 5 : 100 }));

test("night shift that crosses midnight belongs to the day it started", () => {
  const s = fresh();
  assert.deepEqual([s.shiftOf(at(9)).shift, s.shiftOf(at(9)).bizDate], ["D", "2026-06-15"]);
  assert.deepEqual([s.shiftOf(at(21)).shift, s.shiftOf(at(21)).bizDate], ["N", "2026-06-15"]);
  assert.deepEqual([s.shiftOf(at(7, 30)).shift, s.shiftOf(at(7, 30)).bizDate], ["N", "2026-06-14"]);
  assert.equal(s.shiftOf(at(8)).shift, "D");
});

test("measurements are judged against their limits", () => {
  const s = fresh();
  const rh = s.item("rh");
  assert.equal(s.judge(rh, 45), true);
  assert.equal(s.judge(rh, 25), false);
  assert.equal(s.judge(rh, 70), true);
  assert.equal(s.judge(rh, ""), false);
  assert.equal(s.judge(s.item("ionizer"), -36), false);
  assert.equal(s.judge(s.item("matres"), 999), true);
  assert.equal(s.judge(s.item("wrist"), true), true);
  assert.equal(s.judge(s.item("wrist"), false), false);
});

test("a failed check opens a ticket and turns the station red until closed and re-checked", () => {
  const s = fresh();
  const now = at(9);
  const results = passAll(s, "SMT-01").map((r) => (r.item === "wrist" ? { ...r, value: false } : r));
  const { check, tickets } = s.addCheck({ station: "SMT-01", person: "c10001", results }, now);
  assert.equal(check.pass, false);
  assert.equal(check.person, "C10001", "工號不分大小寫");
  assert.equal(tickets.length, 1);
  let st = s.summary(at(9, 5)).stations.find((x) => x.id === "SMT-01");
  assert.equal(st.status, "fail");
  assert.match(st.reason, /異常處理中/);

  assert.throws(() => s.updateTicket(tickets[0].id, { op: "close", by: "組長" }), /處理措施/);
  s.updateTicket(tickets[0].id, { op: "take", by: "組長" }, at(9, 10));
  s.updateTicket(tickets[0].id, { op: "close", by: "組長", action: "更換腕帶", cause: "線材斷裂" }, at(9, 20));
  st = s.summary(at(9, 25)).stations.find((x) => x.id === "SMT-01");
  assert.equal(st.status, "fail", "closed ticket but no passing re-check yet");
  assert.match(st.reason, /待複檢/);

  s.addCheck({ station: "SMT-01", person: "C10001", results: passAll(s, "SMT-01") }, at(9, 30));
  st = s.summary(at(9, 35)).stations.find((x) => x.id === "SMT-01");
  assert.equal(st.status, "ok");
});

test("weekly items are due once per week", () => {
  const s = fresh();
  assert.ok(s.dueItems("DIP-01").some((it) => it.id === "ionizer"));
  s.addCheck({ station: "DIP-01", person: "C10002", results: passAll(s, "DIP-01") });
  assert.ok(!s.dueItems("DIP-01").some((it) => it.id === "ionizer"));
  assert.ok(s.dueItems("DIP-01").some((it) => it.id === "wrist"), "shift items stay due");
});

test("summary counts completion over active stations", () => {
  const s = fresh();
  const now = new Date();
  const k0 = s.summary(now).kpi;
  assert.equal(k0.checked, 0);
  s.addCheck({ station: "PACK-01", person: "C10003", results: passAll(s, "PACK-01") }, now);
  const sum = s.summary(now);
  assert.equal(sum.kpi.checked, 1);
  assert.equal(sum.counts.ok + sum.counts.warn, 1);
  assert.equal(sum.kpi.stations, s.master.stations.length);
});

test("master data rejects duplicate codes; CSV export has a BOM and header", () => {
  const s = fresh();
  assert.throws(() => s.replaceCollection("people", [{ id: "A" }, { id: "A" }]), /重複/);
  assert.throws(() => s.replaceCollection("secrets", []), /未知/);
  s.addCheck({ station: "IQC-01", person: "C10004", results: [{ item: "rh", value: 50 }] });
  const csv = s.checksCsv({});
  assert.ok(csv.startsWith("﻿時間,"));
  assert.match(csv, /IQC-01/);
});

test("unknown station or person is refused", () => {
  const s = fresh();
  assert.throws(() => s.addCheck({ station: "NOPE", person: "C10001", results: [{ item: "rh", value: 50 }] }), /工站/);
  assert.throws(() => s.addCheck({ station: "SMT-01", person: "X9", results: [{ item: "rh", value: 50 }] }), /工號/);
});

test("QR encoder picks the smallest version", () => {
  assert.equal(qrMatrix("A").length, 21);
  assert.equal(qrMatrix("http://10.1.2.3:8080/check.html?s=SMT-01").length, 29);
  assert.throws(() => qrMatrix("x".repeat(400)), /too long/);
});

test("HTTP API: check, admin PIN, static files", async (t) => {
  const port = 18000 + Math.floor(Math.random() * 2000);
  const dir = mkdtempSync(join(tmpdir(), "esd-http-"));
  const server = spawn(process.execPath, [fileURLToPath(new URL("../server.js", import.meta.url))], { env: { ...process.env, PORT: String(port), ESD_DATA: dir, ESD_DEMO: "0", HOST: "127.0.0.1" }, stdio: "pipe" });
  t.after(() => server.kill());
  await new Promise((resolve) => server.stdout.on("data", (d) => String(d).includes("localhost") && resolve()));
  const base = `http://127.0.0.1:${port}`;
  const j = (path, opts) => fetch(base + path, opts).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));

  assert.equal((await j("/api/summary")).status, 200);
  const created = await j("/api/checks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ station: "SMT-02", person: "C10001", results: [{ item: "rh", value: 10 }] }) });
  assert.equal(created.status, 201);
  assert.equal(created.body.tickets.length, 1);
  assert.equal((await j("/api/master/people", { method: "PUT", body: "[]" })).status, 401);
  assert.equal((await j("/api/master/people", { method: "PUT", headers: { "x-admin-pin": "0000" }, body: JSON.stringify([{ id: "Z1", name: "測試" }]) })).status, 200);
  assert.equal((await j("/api/people/Z1")).body.name, "測試");
  assert.equal((await fetch(base + "/")).status, 200);
  assert.equal((await fetch(base + "/..%2f..%2fpackage.json")).status, 403);
  const qr = await fetch(base + "/api/qr.svg?text=hello");
  assert.match(await qr.text(), /^<svg/);
});
