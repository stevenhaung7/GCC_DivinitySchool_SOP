// Data store and business rules for the ESD system.
// Storage is plain files in a data folder: master.json (configuration and master data),
// checks.jsonl (one check record per line, append-only) and tickets.json.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { seedMaster, seedHistory } from "./seed.js";

export const COLLECTIONS = ["zones", "stations", "people", "devices", "items"];

export class Store {
  constructor(dir, { demo = true } = {}) {
    this.dir = dir;
    this.listeners = new Set();
    mkdirSync(dir, { recursive: true });
    this.masterPath = join(dir, "master.json");
    this.checksPath = join(dir, "checks.jsonl");
    this.ticketsPath = join(dir, "tickets.json");
    if (!existsSync(this.masterPath)) {
      this.master = seedMaster();
      this.writeJson(this.masterPath, this.master);
      this.checks = [];
      this.tickets = [];
      if (demo) {
        const { checks, tickets } = seedHistory(this.master, this);
        this.checks = checks;
        this.tickets = tickets;
        writeFileSync(this.checksPath, checks.map((c) => JSON.stringify(c)).join("\n") + (checks.length ? "\n" : ""));
      }
      this.writeJson(this.ticketsPath, this.tickets);
    } else {
      this.master = JSON.parse(readFileSync(this.masterPath, "utf8"));
      this.checks = existsSync(this.checksPath)
        ? readFileSync(this.checksPath, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line))
        : [];
      this.tickets = existsSync(this.ticketsPath) ? JSON.parse(readFileSync(this.ticketsPath, "utf8")) : [];
    }
  }

  writeJson(path, value) {
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, JSON.stringify(value, null, 2));
    renameSync(tmp, path);
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit(event) {
    for (const fn of this.listeners) fn(event);
  }

  // ------------------------------------------------------------ time and shifts
  // A shift that crosses midnight belongs to the date it started on.
  shiftOf(date = new Date()) {
    const minutes = date.getHours() * 60 + date.getMinutes();
    const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
    for (const s of this.master.config.shifts) {
      const start = toMin(s.start);
      const end = toMin(s.end);
      const inside = start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
      if (!inside) continue;
      const biz = new Date(date);
      if (start > end && minutes < end) biz.setDate(biz.getDate() - 1);
      return { shift: s.id, shiftName: s.name, bizDate: ymd(biz), start: s.start, end: s.end };
    }
    return { shift: "D", shiftName: "", bizDate: ymd(date) };
  }

  // ------------------------------------------------------------ lookups
  publicMaster() {
    const { adminPin, ...config } = this.master.config;
    return { ...this.master, config };
  }
  station(id) {
    return this.master.stations.find((s) => s.id === id);
  }
  person(id) {
    return this.master.people.find((p) => p.id.toLowerCase() === String(id).trim().toLowerCase());
  }
  item(id) {
    return this.master.items.find((i) => i.id === id);
  }
  itemsFor(station) {
    const ids = station.items?.length ? station.items : this.master.items.filter((i) => i.active !== false).map((i) => i.id);
    return ids.map((id) => this.item(id)).filter((i) => i && i.active !== false);
  }

  // Items still due at this station now: every shift item, plus weekly items not yet passed this ISO week.
  dueItems(stationId, now = new Date()) {
    const station = this.station(stationId);
    if (!station) return [];
    const week = isoWeek(now);
    return this.itemsFor(station).filter((item) => {
      if (item.freq !== "week") return true;
      return !this.checks.some((c) => c.station === stationId && isoWeek(new Date(c.ts)) === week && c.results.some((r) => r.item === item.id && r.pass));
    });
  }

  judge(item, value) {
    if (item.mode === "passfail") return value === true || value === "pass";
    const n = Number(value);
    if (value === "" || value === null || value === undefined || !Number.isFinite(n)) return false;
    if (item.min !== undefined && item.min !== null && item.min !== "" && n < Number(item.min)) return false;
    if (item.max !== undefined && item.max !== null && item.max !== "" && n > Number(item.max)) return false;
    return true;
  }

  // ------------------------------------------------------------ writes
  addCheck({ station: stationId, person: personId, results, note = "" }, now = new Date()) {
    const station = this.station(stationId);
    if (!station) throw httpError(400, "找不到工站");
    const person = this.person(personId);
    if (!person) throw httpError(400, "找不到工號");
    if (!Array.isArray(results) || !results.length) throw httpError(400, "沒有點檢結果");
    const judged = results.map((r) => {
      const item = this.item(r.item);
      if (!item) throw httpError(400, `未知點檢項目 ${r.item}`);
      const value = item.mode === "passfail" ? r.value === true || r.value === "pass" : r.value === "" ? null : Number(r.value);
      return { item: item.id, value, pass: this.judge(item, value) };
    });
    const { shift, bizDate } = this.shiftOf(now);
    const check = {
      id: randomUUID().slice(0, 8),
      ts: now.toISOString(),
      bizDate,
      shift,
      station: station.id,
      person: person.id,
      results: judged,
      pass: judged.every((r) => r.pass),
      note: String(note).slice(0, 300),
    };
    this.checks.push(check);
    appendFileSync(this.checksPath, JSON.stringify(check) + "\n");
    const opened = [];
    for (const r of judged.filter((x) => !x.pass)) {
      const item = this.item(r.item);
      opened.push(
        this.openTicket(
          {
            station: station.id,
            checkId: check.id,
            item: item.id,
            person: person.id,
            title: `${item.name} 不合格`,
            detail: item.mode === "measure" ? `量測值 ${r.value ?? "未填"} ${item.unit || ""}（標準 ${limitText(item)}）` : "現場判定不合格",
          },
          now,
          false,
        ),
      );
    }
    if (opened.length) this.saveTickets();
    this.emit({ type: "check", check, tickets: opened.map((t) => t.id) });
    return { check, tickets: opened };
  }

  openTicket({ station, checkId = null, item = null, person = null, title, detail = "" }, now = new Date(), save = true) {
    const ticket = {
      id: `T${now.toISOString().slice(2, 10).replace(/-/g, "")}-${randomUUID().slice(0, 4).toUpperCase()}`,
      ts: now.toISOString(),
      station,
      checkId,
      item,
      person,
      title: String(title).slice(0, 120),
      detail: String(detail).slice(0, 500),
      status: "open",
      owner: "",
      action: "",
      cause: "",
      history: [{ ts: now.toISOString(), by: person || "system", what: "開立" }],
    };
    this.tickets.push(ticket);
    if (save) {
      this.saveTickets();
      this.emit({ type: "ticket", ticket });
    }
    return ticket;
  }

  updateTicket(id, { op, by = "", owner, action, cause }, now = new Date()) {
    const t = this.tickets.find((x) => x.id === id);
    if (!t) throw httpError(404, "找不到異常單");
    const who = String(by).slice(0, 40) || "未具名";
    if (op === "take") {
      t.status = "doing";
      t.owner = String(owner || who).slice(0, 40);
      t.history.push({ ts: now.toISOString(), by: who, what: `接手處理（${t.owner}）` });
    } else if (op === "close") {
      if (!String(action || "").trim()) throw httpError(400, "結案需填寫處理措施");
      t.status = "closed";
      t.action = String(action).slice(0, 500);
      t.cause = String(cause || "").slice(0, 300);
      t.closedTs = now.toISOString();
      t.closedBy = who;
      t.history.push({ ts: now.toISOString(), by: who, what: "結案" });
    } else if (op === "reopen") {
      t.status = "open";
      delete t.closedTs;
      t.history.push({ ts: now.toISOString(), by: who, what: "重新開啟" });
    } else if (op === "note") {
      t.history.push({ ts: now.toISOString(), by: who, what: String(action || "").slice(0, 300) });
    } else throw httpError(400, "未知操作");
    this.saveTickets();
    this.emit({ type: "ticket", ticket: t });
    return t;
  }

  saveTickets() {
    this.writeJson(this.ticketsPath, this.tickets);
  }

  replaceCollection(name, rows) {
    if (!COLLECTIONS.includes(name)) throw httpError(400, "未知資料表");
    if (!Array.isArray(rows)) throw httpError(400, "資料格式錯誤");
    const ids = new Set();
    for (const row of rows) {
      if (!row || typeof row.id !== "string" || !row.id.trim()) throw httpError(400, "每一筆都需要代碼 (id)");
      if (ids.has(row.id)) throw httpError(400, `代碼重複：${row.id}`);
      ids.add(row.id);
    }
    this.master[name] = rows;
    this.writeJson(this.masterPath, this.master);
    this.emit({ type: "master", name });
  }

  updateConfig(patch) {
    const allowed = ["siteName", "dept", "shifts", "dueSoonDays", "slaHours"];
    for (const key of allowed) if (key in patch) this.master.config[key] = patch[key];
    if (patch.adminPin && String(patch.adminPin).length >= 4) this.master.config.adminPin = String(patch.adminPin);
    this.writeJson(this.masterPath, this.master);
    this.emit({ type: "master", name: "config" });
  }

  // ------------------------------------------------------------ the war-room summary
  summary(now = new Date()) {
    const cur = this.shiftOf(now);
    const dueSoon = (this.master.config.dueSoonDays ?? 7) * 86400000;
    const slaMs = (this.master.config.slaHours ?? 4) * 3600000;
    const active = this.master.stations.filter((s) => s.active !== false);
    const shiftChecks = this.checks.filter((c) => c.bizDate === cur.bizDate && c.shift === cur.shift);
    const openTickets = this.tickets.filter((t) => t.status !== "closed");

    const deviceState = (d) => {
      if (!d.calDue) return "ok";
      const due = new Date(d.calDue + "T23:59:59").getTime();
      if (due < now.getTime()) return "overdue";
      if (due - now.getTime() < dueSoon) return "soon";
      return "ok";
    };
    const devices = this.master.devices.map((d) => ({ ...d, state: deviceState(d) }));

    const stations = active.map((s) => {
      const mine = shiftChecks.filter((c) => c.station === s.id);
      const latestByPerson = new Map();
      for (const c of mine) latestByPerson.set(c.person, c);
      const latest = [...latestByPerson.values()];
      const tickets = openTickets.filter((t) => t.station === s.id);
      const devs = devices.filter((d) => d.station === s.id);
      let status = "pending";
      let reason = "本班尚未點檢";
      if (tickets.length) {
        status = "fail";
        reason = `異常處理中：${tickets[0].title}`;
      } else if (latest.some((c) => !c.pass)) {
        status = "fail";
        reason = "點檢不合格，待複檢合格";
      } else if (latest.length) {
        const bad = devs.find((d) => d.state !== "ok");
        status = bad ? "warn" : "ok";
        reason = bad ? `${bad.type} ${bad.id} 校驗${bad.state === "overdue" ? "已逾期" : "即將到期"}` : "本班點檢合格";
      }
      const last = mine[mine.length - 1];
      return {
        id: s.id,
        name: s.name,
        zone: s.zone,
        line: s.line,
        status,
        reason,
        checks: mine.length,
        people: latest.map((c) => ({ id: c.person, name: this.person(c.person)?.name || c.person, pass: c.pass, ts: c.ts })),
        lastTs: last?.ts || null,
        openTickets: tickets.map((t) => ({ id: t.id, title: t.title, ts: t.ts, status: t.status })),
        devices: devs.filter((d) => d.state !== "ok").map((d) => ({ id: d.id, type: d.type, state: d.state, calDue: d.calDue })),
      };
    });

    const counts = { ok: 0, warn: 0, fail: 0, pending: 0 };
    for (const s of stations) counts[s.status]++;
    const checkedStations = stations.filter((s) => s.checks > 0).length;

    // trend: completion and first-pass rate per business date (both shifts), last 14 days
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      days.push(ymd(d));
    }
    const shiftsPerDay = this.master.config.shifts.length;
    const trend = days.map((day) => {
      const dayChecks = this.checks.filter((c) => c.bizDate === day);
      const covered = new Set(dayChecks.map((c) => `${c.shift}|${c.station}`)).size;
      const expected = active.length * (day === cur.bizDate ? this.master.config.shifts.findIndex((s) => s.id === cur.shift) + 1 : shiftsPerDay);
      return {
        day,
        checks: dayChecks.length,
        completion: expected ? Math.min(1, covered / expected) : null,
        passRate: dayChecks.length ? dayChecks.filter((c) => c.pass).length / dayChecks.length : null,
        fails: dayChecks.filter((c) => !c.pass).length,
      };
    });

    // top failing items, last 30 days
    const since = now.getTime() - 30 * 86400000;
    const failCount = new Map();
    for (const c of this.checks) {
      if (new Date(c.ts).getTime() < since) continue;
      for (const r of c.results) if (!r.pass) failCount.set(r.item, (failCount.get(r.item) || 0) + 1);
    }
    const topFails = [...failCount.entries()]
      .map(([id, n]) => ({ id, name: this.item(id)?.name || id, short: this.item(id)?.short || "", count: n }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    const people = this.master.people.map((p) => {
      if (!p.trainDue) return { ...p, state: "ok" };
      const due = new Date(p.trainDue + "T23:59:59").getTime();
      return { ...p, state: due < now.getTime() ? "overdue" : due - now.getTime() < dueSoon * 4 ? "soon" : "ok" };
    });

    const recent = [
      ...this.checks.slice(-40).map((c) => ({
        kind: "check",
        ts: c.ts,
        station: c.station,
        pass: c.pass,
        who: this.person(c.person)?.name || c.person,
        text: c.pass ? "點檢合格" : `點檢不合格：${c.results.filter((r) => !r.pass).map((r) => this.item(r.item)?.short || this.item(r.item)?.name || r.item).join("、")}`,
      })),
      ...this.tickets
        .flatMap((t) => t.history.filter((h) => h.what !== "開立").map((h) => ({ kind: "ticket", ts: h.ts, station: t.station, pass: h.what === "結案", who: h.by, text: `${t.title}：${h.what}` }))),
    ]
      .sort((a, b) => (a.ts < b.ts ? 1 : -1))
      .slice(0, 25);

    const todayChecks = this.checks.filter((c) => c.bizDate === cur.bizDate);
    return {
      now: now.toISOString(),
      site: this.master.config.siteName,
      dept: this.master.config.dept,
      shift: cur,
      kpi: {
        stations: active.length,
        checked: checkedStations,
        completion: active.length ? checkedStations / active.length : 0,
        passRate: todayChecks.length ? todayChecks.filter((c) => c.pass).length / todayChecks.length : null,
        todayChecks: todayChecks.length,
        openTickets: openTickets.length,
        overdueTickets: openTickets.filter((t) => now.getTime() - new Date(t.ts).getTime() > slaMs).length,
        devicesOverdue: devices.filter((d) => d.state === "overdue").length,
        devicesSoon: devices.filter((d) => d.state === "soon").length,
        peopleOverdue: people.filter((p) => p.state === "overdue").length,
      },
      counts,
      zones: this.master.zones,
      stations,
      trend,
      topFails,
      recent,
      tickets: openTickets
        .map((t) => ({ ...t, ageMin: Math.round((now.getTime() - new Date(t.ts).getTime()) / 60000), overdue: now.getTime() - new Date(t.ts).getTime() > slaMs }))
        .sort((a, b) => (a.ts < b.ts ? -1 : 1)),
      devices: devices.filter((d) => d.state !== "ok").sort((a, b) => (a.calDue < b.calDue ? -1 : 1)),
      people: people.filter((p) => p.state !== "ok"),
      slaHours: this.master.config.slaHours ?? 4,
    };
  }

  listChecks({ from, to, station } = {}) {
    return this.checks.filter((c) => (!from || c.bizDate >= from) && (!to || c.bizDate <= to) && (!station || c.station === station));
  }

  checksCsv(query) {
    const rows = [["時間", "業務日", "班別", "區域", "工站", "工號", "姓名", "結果", "項目", "量測/判定", "單位", "項目結果", "備註"]];
    for (const c of this.listChecks(query)) {
      const st = this.station(c.station);
      const p = this.person(c.person);
      for (const r of c.results) {
        const item = this.item(r.item);
        rows.push([
          new Date(c.ts).toLocaleString("zh-TW", { hour12: false }),
          c.bizDate,
          c.shift,
          st?.zone || "",
          c.station,
          c.person,
          p?.name || "",
          c.pass ? "合格" : "不合格",
          item?.name || r.item,
          item?.mode === "passfail" ? (r.value ? "合格" : "不合格") : r.value ?? "",
          item?.unit || "",
          r.pass ? "OK" : "NG",
          c.note || "",
        ]);
      }
    }
    return "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
  }
}

// ------------------------------------------------------------ helpers
export function ymd(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return `${d.getUTCFullYear()}-W${Math.ceil(((d - yearStart) / 86400000 + 1) / 7)}`;
}
export function limitText(item) {
  const has = (v) => v !== undefined && v !== null && v !== "";
  if (has(item.min) && has(item.max)) return `${item.min}～${item.max} ${item.unit || ""}`.trim();
  if (has(item.max)) return `≦ ${item.max} ${item.unit || ""}`.trim();
  if (has(item.min)) return `≧ ${item.min} ${item.unit || ""}`.trim();
  return "—";
}
function csvCell(v) {
  const s = String(v ?? "");
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}
