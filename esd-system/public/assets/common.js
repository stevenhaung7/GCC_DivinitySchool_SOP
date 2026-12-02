// Shared helpers for every page.
export const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export async function api(path, { method = "GET", body, pin } = {}) {
  const headers = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (pin) headers["x-admin-pin"] = pin;
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) throw new Error((data && data.error) || `HTTP ${res.status}`);
  return data;
}

export const ICONS = {
  ok: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7.2" fill="currentColor"/><path d="M4.6 8.3l2.2 2.2 4.6-4.8" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  warn: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.2l7.2 13H.8z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/><path d="M8 6v3.6" stroke="#0b0b0b" stroke-width="1.8" stroke-linecap="round"/><circle cx="8" cy="11.9" r="1" fill="#0b0b0b"/></svg>',
  fail: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7.2" fill="currentColor"/><path d="M5.3 5.3l5.4 5.4M10.7 5.3l-5.4 5.4" stroke="#fff" stroke-width="1.9" stroke-linecap="round"/></svg>',
  pending: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2.6 2"/></svg>',
};
export const STATUS = {
  ok: { label: "合格", cls: "s-ok" },
  warn: { label: "注意", cls: "s-warn" },
  fail: { label: "異常", cls: "s-fail" },
  pending: { label: "未點檢", cls: "s-pending" },
};
export const badge = (status, label) => `<span class="badge ${STATUS[status].cls}">${ICONS[status]}${esc(label ?? STATUS[status].label)}</span>`;

// The mark: the ground symbol inside a charged field — a stem drains into three bars.
export const LOGO =
  '<svg viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="lg-esd" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--accent-2)"/><stop offset="1" stop-color="var(--accent)"/></linearGradient></defs><rect x="1" y="1" width="30" height="30" rx="9" fill="url(#lg-esd)"/><path d="M16 6.5v10" stroke="var(--accent-ink)" stroke-width="2.4" stroke-linecap="round"/><path d="M8.5 17.5h15M11 21.5h10M13.6 25.5h4.8" stroke="var(--accent-ink)" stroke-width="2.4" stroke-linecap="round"/><circle cx="16" cy="6.5" r="2.1" fill="var(--accent-ink)"/></svg>';

const NAV_ICONS = {
  home: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 9 10 3.5 16.5 9v7a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z"/><path d="M8 17v-5h4v5"/></svg>',
  check: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="3" width="11" height="14.5" rx="2"/><path d="M7.5 3v1.6h5V3M7.6 10.6l1.8 1.8 3.4-3.6"/></svg>',
  dash: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="3.5" width="15" height="10.5" rx="1.8"/><path d="M7 17h6M10 14v3M5.8 11l2.6-2.6 2.2 1.6 3.4-3.4"/></svg>',
  tickets: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3 17.5 16H2.5z"/><path d="M10 8.5v3.2M10 14h.01"/></svg>',
  admin: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5.5h12M4 10h12M4 14.5h12"/><circle cx="7.5" cy="5.5" r="1.6" fill="var(--surface)"/><circle cx="12.5" cy="10" r="1.6" fill="var(--surface)"/><circle cx="8.5" cy="14.5" r="1.6" fill="var(--surface)"/></svg>',
};

export function pad(n) {
  return String(n).padStart(2, "0");
}
export function fmtTime(ts) {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function fmtDateTime(ts) {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function ago(ts, now = Date.now()) {
  const min = Math.max(0, Math.round((now - new Date(ts).getTime()) / 60000));
  if (min < 1) return "剛剛";
  if (min < 60) return `${min} 分鐘前`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} 小時 ${min % 60} 分前`;
  return `${Math.floor(h / 24)} 天前`;
}
export function duration(min) {
  if (min < 60) return `${min} 分`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h} 時 ${min % 60} 分` : `${Math.floor(h / 24)} 天 ${h % 24} 時`;
}
export const pct = (v, digits = 0) => (v === null || v === undefined ? "—" : `${(v * 100).toFixed(digits)}%`);

let toastTimer = 0;
export function toast(message, kind = "info", ms = 2600) {
  let el = document.querySelector(".toast");
  if (!el) {
    el = document.createElement("div");
    el.className = "toast";
    el.setAttribute("role", "status");
    document.body.append(el);
  }
  el.textContent = message;
  el.dataset.kind = kind;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), ms);
}

// Live updates from the server; falls back to polling when the stream drops.
export function live(onUpdate, { dot } = {}) {
  let es;
  let poll = 0;
  let debounce = 0;
  const fire = () => {
    clearTimeout(debounce);
    debounce = setTimeout(onUpdate, 250);
  };
  const connect = () => {
    es = new EventSource("/api/stream");
    es.addEventListener("update", fire);
    es.onopen = () => {
      dot?.toggleAttribute("data-on", true);
      clearInterval(poll);
      poll = 0;
    };
    es.onerror = () => {
      dot?.toggleAttribute("data-on", false);
      if (!poll) poll = setInterval(onUpdate, 30000);
    };
  };
  connect();
  // refresh once a minute anyway so ages and shift changes stay current
  setInterval(onUpdate, 60000);
  return () => es?.close();
}

export const user = {
  get: () => localStorage.getItem("esd.user") || "",
  set: (name) => localStorage.setItem("esd.user", name.trim()),
};

export function modal(html, { onOpen } = {}) {
  return new Promise((resolve) => {
    const back = document.createElement("div");
    back.className = "modal-back";
    back.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
    const title = back.querySelector("h1, h2, h3");
    if (title) {
      title.id ||= `dlg-${Date.now().toString(36)}`;
      back.firstElementChild.setAttribute("aria-labelledby", title.id);
    }
    document.body.append(back);
    const close = (value) => {
      back.remove();
      resolve(value);
    };
    back.addEventListener("click", (e) => {
      if (e.target === back) close(null);
      const btn = e.target.closest("[data-close]");
      if (btn) close(btn.dataset.close === "ok" ? collect(back) : null);
    });
    back.addEventListener("keydown", (e) => {
      if (e.key === "Escape") close(null);
    });
    back.querySelector("form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      close(collect(back));
    });
    onOpen?.(back);
    (back.querySelector("[autofocus]") || back.querySelector("input,select,textarea,button"))?.focus();
  });
}
function collect(root) {
  const out = {};
  root.querySelectorAll("[name]").forEach((el) => (out[el.name] = el.value));
  return out;
}

export function topbar(active, extra = "") {
  const links = [
    ["index.html", "首頁", "home"],
    ["check.html", "現場點檢", "check"],
    ["dashboard.html", "戰情看板", "dash"],
    ["tickets.html", "異常管理", "tickets"],
    ["admin.html", "主檔管理", "admin"],
  ];
  return `<header class="topbar no-print">
    <a class="brand" href="index.html" aria-label="回首頁">${LOGO}<span class="word"><b data-site>ESD 管理系統</b><small>Ground Control</small></span></a>
    <div class="spacer"></div>
    <nav id="mainNav" aria-label="主要導覽">${links.map(([href, label, icon]) => `<a href="${href}"${href === active ? ' aria-current="page"' : ""}>${NAV_ICONS[icon]}${label}</a>`).join("")}</nav>
    ${extra}
    <button class="icon-btn" data-theme-toggle title="切換深色／淺色" aria-label="切換深色／淺色"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5a7.5 7.5 0 1 0 0 15z" fill="currentColor"/><circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></button>
    <button class="icon-btn menu-btn" aria-label="開啟選單" aria-controls="mainNav" aria-expanded="false" data-menu><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3.5 6h13M3.5 10h13M3.5 14h13"/></svg></button>
  </header>`;
}

// The top bar names the site on every page, whichever page renders it.
let brandOnce = null;
function brandName() {
  brandOnce ||= fetch("/api/master")
    .then((r) => (r.ok ? r.json() : null))
    .then((m) => m && document.querySelectorAll(".topbar [data-site]").forEach((el) => (el.textContent = m.config.siteName)))
    .catch(() => {});
}
setTimeout(brandName, 0);

document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-menu]");
  const nav = document.getElementById("mainNav");
  if (!nav) return;
  if (btn) {
    const open = !nav.hasAttribute("data-open");
    nav.toggleAttribute("data-open", open);
    btn.setAttribute("aria-expanded", String(open));
  } else if (!e.target.closest("#mainNav")) {
    nav.removeAttribute("data-open");
    document.querySelector("[data-menu]")?.setAttribute("aria-expanded", "false");
  }
});

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
// Animate a number in an element from its last value to the next; format(n) renders it.
export function countUp(el, to, format = (n) => String(Math.round(n)), ms = 900) {
  if (!el) return;
  const from = Number(el.dataset.value ?? to);
  el.dataset.value = String(to);
  if (calm() || from === to || !Number.isFinite(from)) {
    el.textContent = format(to);
    return;
  }
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / ms);
    const e = 1 - Math.pow(1 - t, 4);
    el.textContent = format(from + (to - from) * e);
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
export function vibrate(pattern) {
  try {
    navigator.vibrate?.(pattern);
  } catch {}
}

export function initTheme(defaultTheme) {
  const saved = localStorage.getItem("esd.theme") || defaultTheme;
  if (saved) document.documentElement.dataset.theme = saved;
  document.addEventListener("click", (e) => {
    if (!e.target.closest("[data-theme-toggle]")) return;
    const dark = document.documentElement.dataset.theme
      ? document.documentElement.dataset.theme === "dark"
      : matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.dataset.theme = dark ? "light" : "dark";
    localStorage.setItem("esd.theme", document.documentElement.dataset.theme);
    document.dispatchEvent(new Event("themechange"));
  });
}

export async function siteName() {
  try {
    const m = await api("/api/master");
    document.querySelectorAll("[data-site]").forEach((el) => (el.textContent = m.config.siteName));
    document.title = `${document.title.split("｜")[0]}｜${m.config.siteName}`;
    return m;
  } catch {
    return null;
  }
}
