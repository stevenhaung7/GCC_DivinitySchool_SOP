// Starting master data and (optional) two weeks of demo history so the war room is not empty on day one.
// Replace stations, people and devices with your own in 主檔管理 — or edit data/master.json directly.
import { randomUUID } from "node:crypto";

export function seedMaster() {
  const zones = [
    { id: "SMT", name: "SMT 表面黏著", col: 1, row: 1, w: 4, h: 1 },
    { id: "DIP", name: "DIP 插件", col: 5, row: 1, w: 4, h: 1 },
    { id: "ASSY", name: "組裝 Assembly", col: 1, row: 2, w: 5, h: 1 },
    { id: "TEST", name: "測試 Test / Burn-in", col: 6, row: 2, w: 3, h: 1 },
    { id: "REPAIR", name: "維修 Repair", col: 1, row: 3, w: 3, h: 1 },
    { id: "PACK", name: "包裝 Packing", col: 4, row: 3, w: 3, h: 1 },
    { id: "IQC", name: "IQC 進料檢驗", col: 7, row: 3, w: 2, h: 1 },
  ];
  const plan = { SMT: 8, DIP: 8, ASSY: 12, TEST: 8, REPAIR: 5, PACK: 6, IQC: 3 };
  const stations = [];
  for (const z of zones) {
    for (let i = 1; i <= plan[z.id]; i++) {
      stations.push({
        id: `${z.id}-${String(i).padStart(2, "0")}`,
        name: `${z.name.split(" ")[0]} ${String(i).padStart(2, "0")} 站`,
        zone: z.id,
        line: z.id === "ASSY" ? `L${Math.ceil(i / 4)}` : "",
        items: [],
        active: true,
      });
    }
  }
  const items = [
    { id: "wrist", name: "腕帶測試 Wrist strap", short: "腕帶", kind: "person", mode: "passfail", freq: "shift", note: "以腕帶測試器測試，綠燈合格（系統阻抗 < 3.5×10⁷ Ω）", active: true },
    { id: "foot", name: "靜電鞋 / 腳跟帶測試", short: "靜電鞋", kind: "person", mode: "passfail", freq: "shift", note: "雙腳分別測試，皆綠燈合格（< 1×10⁹ Ω）", active: true },
    { id: "smock", name: "靜電衣、帽穿著", short: "靜電衣", kind: "person", mode: "passfail", freq: "shift", note: "扣子全扣、袖口包覆手腕、無破損", active: true },
    { id: "mat", name: "桌墊接地線連接", short: "桌墊接地", kind: "station", mode: "passfail", freq: "shift", note: "接地扣確實扣上、線材無斷裂", active: true },
    { id: "monitor", name: "接地監控器燈號", short: "監控器", kind: "station", mode: "passfail", freq: "shift", note: "綠燈、無警報聲", active: true },
    { id: "rh", name: "環境濕度", short: "濕度", kind: "station", mode: "measure", unit: "%RH", min: 30, max: 70, freq: "shift", note: "讀取區域溫濕度計", active: true },
    { id: "ionizer", name: "離子風扇平衡電壓", short: "離子風扇", kind: "station", mode: "measure", unit: "V", min: -35, max: 35, freq: "week", note: "以 CPM 量測偏移電壓，|偏移| ≦ 35 V", active: true },
    { id: "matres", name: "桌墊對地阻抗", short: "桌墊阻抗", kind: "station", mode: "measure", unit: "MΩ", min: null, max: 1000, freq: "week", note: "表面阻抗計量測點對地，< 1×10⁹ Ω（= 1000 MΩ）", active: true },
  ];
  const family = "王李張劉陳楊黃趙吳周徐孫馬朱胡郭何林羅高";
  const given = ["志明", "淑芬", "家豪", "雅婷", "俊傑", "怡君", "建宏", "美玲", "冠宇", "佳穎", "承翰", "欣怡", "宗翰", "詩涵", "柏宇", "宜蓁", "彥廷", "郁婷", "冠廷", "思妤"];
  const people = [];
  for (let i = 0; i < 48; i++) {
    const due = new Date();
    due.setDate(due.getDate() + ((i * 37) % 400) - 20);
    people.push({
      id: `C${String(10001 + i)}`,
      name: family[i % family.length] + given[(i * 7) % given.length],
      dept: "CIPS",
      role: i < 4 ? "組長" : "作業員",
      trainDue: due.toISOString().slice(0, 10),
    });
  }
  people.push({ id: "C00001", name: "ESD 管理員", dept: "CIPS", role: "ESD 工程師", trainDue: "2027-12-31" });
  const devices = [];
  let n = 1;
  const addDays = (d) => {
    const x = new Date();
    x.setDate(x.getDate() + d);
    return x.toISOString().slice(0, 10);
  };
  for (const s of stations) {
    if (["SMT", "ASSY", "REPAIR", "TEST"].includes(s.zone) && Number(s.id.slice(-2)) % 2 === 1) {
      devices.push({ id: `ION-${String(n++).padStart(3, "0")}`, type: "離子風扇", station: s.id, calDue: addDays(((n * 53) % 200) - 6) });
    }
  }
  for (const z of zones) {
    devices.push({ id: `WST-${z.id}`, type: "腕帶/鞋測試器", station: `${z.id}-01`, calDue: addDays((z.id.length * 61) % 300 - 3) });
    devices.push({ id: `THM-${z.id}`, type: "溫濕度計", station: `${z.id}-02`, calDue: addDays((z.id.length * 97) % 330 + 4) });
  }
  devices.push({ id: "CPM-01", type: "CPM 充電板監測器", station: "IQC-01", calDue: addDays(12) });
  devices.push({ id: "SRM-01", type: "表面阻抗計", station: "IQC-02", calDue: addDays(-2) });
  return {
    config: {
      siteName: "CIPS ESD 管理系統",
      dept: "CIPS",
      shifts: [
        { id: "D", name: "日班", start: "08:00", end: "20:00" },
        { id: "N", name: "夜班", start: "20:00", end: "08:00" },
      ],
      dueSoonDays: 7,
      slaHours: 4,
      adminPin: "0000",
    },
    zones,
    stations,
    people,
    devices,
    items,
  };
}

// Deterministic pseudo-random numbers so a fresh demo always looks the same.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const FIX = [
  ["腕帶線材斷裂", "更換腕帶並重測合格"],
  ["腕帶過鬆、未貼合皮膚", "重新調整腕帶鬆緊，重測合格"],
  ["靜電鞋鞋底髒污", "清潔鞋底並重測合格"],
  ["腳跟帶未接觸皮膚／襪子", "重新配戴，重測合格"],
  ["空調除濕過度", "通知廠務調整加濕，追蹤至濕度回升"],
  ["離子風扇放電針積塵", "清潔放電針，重新量測偏移 ±12 V"],
  ["桌墊接地扣鬆脫", "重新固定接地扣，監控器恢復綠燈"],
];

export function seedHistory(master, store) {
  const rand = rng(20261201);
  const now = new Date();
  const checks = [];
  const tickets = [];
  const items = master.items;
  const failWeights = { wrist: 0.36, foot: 0.24, rh: 0.14, smock: 0.08, mat: 0.08, monitor: 0.05, ionizer: 0.03, matres: 0.02 };
  const people = master.people.filter((p) => p.role !== "ESD 工程師");
  const stations = master.stations;
  const start = new Date(now);
  start.setDate(start.getDate() - 13);
  start.setHours(0, 0, 0, 0);
  for (let d = new Date(start); d <= now; d.setDate(d.getDate() + 1)) {
    for (const shift of master.config.shifts) {
      const [h, m] = shift.start.split(":").map(Number);
      const shiftStart = new Date(d);
      shiftStart.setHours(h, m, 0, 0);
      if (shiftStart > now) continue;
      const isCurrent = now - shiftStart < 12 * 3600000;
      stations.forEach((station, si) => {
        if (rand() > (isCurrent ? 0.72 : 0.94)) return;
        const ts = new Date(shiftStart.getTime() + (5 + rand() * (isCurrent ? 50 : 70)) * 60000 + si * 9000);
        if (ts > now) return;
        const person = people[(si + (shift.id === "N" ? 24 : 0)) % people.length];
        const weekly = ts.getDay() === 1 && shift.id === "D";
        const failing = rand() < 0.055 ? pickWeighted(failWeights, rand) : null;
        const results = items
          .filter((it) => it.freq !== "week" || weekly)
          .map((it) => {
            const bad = it.id === failing;
            let value;
            if (it.mode === "passfail") value = !bad;
            else if (it.id === "rh") value = bad ? Math.round(22 + rand() * 6) : Math.round(42 + rand() * 16);
            else if (it.id === "ionizer") value = bad ? Math.round(45 + rand() * 30) : Math.round((rand() - 0.5) * 36);
            else value = bad ? Math.round(1800 + rand() * 4000) : Math.round(2 + rand() * 300);
            return { item: it.id, value, pass: store.judge(it, value) };
          });
        const { bizDate, shift: shiftId } = store.shiftOf(ts);
        const check = { id: randomUUID().slice(0, 8), ts: ts.toISOString(), bizDate, shift: shiftId, station: station.id, person: person.id, results, pass: results.every((r) => r.pass), note: "" };
        checks.push(check);
        for (const r of results.filter((x) => !x.pass)) {
          const it = items.find((x) => x.id === r.item);
          const fix = FIX[Math.floor(rand() * FIX.length)];
          const age = now - ts;
          const closed = !isCurrent || rand() < 0.3;
          const closeTs = new Date(ts.getTime() + (20 + rand() * 200) * 60000);
          const t = {
            id: `T${ts.toISOString().slice(2, 10).replace(/-/g, "")}-${randomUUID().slice(0, 4).toUpperCase()}`,
            ts: ts.toISOString(),
            station: station.id,
            checkId: check.id,
            item: it.id,
            person: person.id,
            title: `${it.name} 不合格`,
            detail: it.mode === "measure" ? `量測值 ${r.value} ${it.unit}` : "現場判定不合格",
            status: closed && closeTs < now ? "closed" : rand() < 0.5 ? "doing" : "open",
            owner: "",
            action: "",
            cause: "",
            history: [{ ts: ts.toISOString(), by: person.id, what: "開立" }],
          };
          if (t.status !== "open") {
            t.owner = people[si % 4].name;
            t.history.push({ ts: new Date(ts.getTime() + 8 * 60000).toISOString(), by: t.owner, what: `接手處理（${t.owner}）` });
          }
          if (t.status === "closed") {
            t.cause = fix[0];
            t.action = fix[1];
            t.closedTs = closeTs.toISOString();
            t.closedBy = t.owner;
            t.history.push({ ts: closeTs.toISOString(), by: t.owner, what: "結案" });
          }
          tickets.push(t);
        }
      });
    }
  }
  checks.sort((a, b) => (a.ts < b.ts ? -1 : 1));
  return { checks, tickets };
}

function pickWeighted(weights, rand) {
  let r = rand();
  for (const [k, w] of Object.entries(weights)) {
    if ((r -= w) <= 0) return k;
  }
  return "wrist";
}
