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

export const LOGO =
  '<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="1" y="1" width="30" height="30" rx="8" fill="var(--accent)"/><path d="M17.5 5L9 18h6l-1.5 9L23 13.5h-6.2z" fill="var(--accent-ink)"/></svg>';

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
    ["index.html", "首頁"],
    ["check.html", "現場點檢"],
    ["dashboard.html", "戰情看板"],
    ["tickets.html", "異常管理"],
    ["admin.html", "主檔管理"],
  ];
  return `<header class="topbar no-print">
    <a class="brand" href="index.html">${LOGO}<span data-site>ESD 管理系統</span></a>
    <nav>${links.map(([href, label]) => `<a href="${href}"${href === active ? ' aria-current="page"' : ""}>${label}</a>`).join("")}</nav>
    <div class="spacer"></div>${extra}
    <button class="icon-btn" data-theme-toggle title="切換深色/淺色" aria-label="切換深色/淺色"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M10 2.5a7.5 7.5 0 1 0 0 15z" fill="currentColor"/><circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></button>
  </header>`;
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
