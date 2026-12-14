// 常量、state、DOM 引用与通用工具
export const IGNORE_DIRS = new Set([
  "node_modules","bower_components","vendor","Pods",".git",".svn",".hg",
  "dist","build",".next",".nuxt",".svelte-kit",".output",".cache",".parcel-cache",
  ".turbo",".vite","coverage",".nyc_output","__pycache__",".pytest_cache",
  ".mypy_cache",".ruff_cache",".venv","venv",".tox","target",".gradle",".dart_tool",
  ".idea",".vs","DerivedData",
]);

export const IGNORE_FILES = new Set([
  ".DS_Store","Thumbs.db","desktop.ini","package-lock.json","yarn.lock",
  "pnpm-lock.yaml","npm-shrinkwrap.json","Cargo.lock","poetry.lock",
  "Pipfile.lock","composer.lock","Gemfile.lock",
]);

export const MAX_LOCAL_FILES = 20000;

export const state = {
  mode: null,
  root: "",
  rootName: "",
  tree: [],
  localFiles: new Map(),
  picked: new Set(),
  excluded: new Set(),
  collapsed: new Set(),
  contentCache: new Map(),
  search: "",
  tab: "all",
  format: "text",
  scope: "slim",
  depth: 0,
  output: "",
  cursorPath: null,
  cursorList: [],
  skinOpacity: 0.35,
  focusZone: "tree",
  lastClickedFilePath: null, // 记录上一次点击的【文件】路径，shift 区间多选用
};

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

/* 选择器表：key -> CSS selector，或特殊 key "tabs" 返回数组 */
const EL_SELECTORS = {
  sidebar: "#sidebar",
  splitter: "#splitter",
  tree: "#tree",
  search: "#searchInput",
  selInfo: "#selInfo",
  selectAll: "#selectAllBtn",
  clearSel: "#clearSelBtn",
  pathInput: "#pathInput",
  loadBtn: "#loadBtn",
  pickBtn: "#pickBtn",
  themeBtn: "#themeBtn",
  fileInput: "#fileInput",
  tablist: "#tablist",
  toolbar: "#toolbar",
  fileCount: "#fileCount",
  filelist: "#filelist",
  out: "#out",
  copyBtn: "#copyBtn",
  toast: "#toast",
  importBtn: "#importBtn",
  importModal: "#importModal",
  importInput: "#importInput",
  importResult: "#importResult",
  skinBtn: "#skinBtn",
  skinModal: "#skinModal",
  skinPreview: "#skinPreview",
  skinOpacity: "#skinOpacity",
  skinOpacityVal: "#skinOpacityVal",
  guideBtn: "#guideBtn",
  guideModal: "#guideModal",
};

/*
 * 关键修复：el 使用 Proxy 惰性查询。
 * 无论模块何时求值、DOM 何时就绪，访问 el.xxx 都返回当前 DOM 节点，
 * 不再出现“模块加载时 DOM 未解析 → el.loadBtn 为 null → 绑定事件抛错 → 全部按钮失效”。
 */
export const el = new Proxy({}, {
  get(_target, key) {
    if (key === "tabs") {
      return Array.from(document.querySelectorAll(".tab"));
    }
    if (key === "toolbar") {
      // toolbar 自身是 #toolbar，但 .seg 查询在调用方做
      return document.querySelector("#toolbar");
    }
    const sel = EL_SELECTORS[key];
    if (!sel) return undefined;
    return document.querySelector(sel);
  },
  set(_target, key, value) {
    // 允许极少数场景直接赋值（如外部缓存），实际不使用
    return true;
  },
});

export function fmtSize(n) {
  const v = Number(n) || 0;
  if (v <= 0) return "0B";
  if (v < 1024) return v + "B";
  if (v < 1048576) return (v / 1024).toFixed(1) + "K";
  if (v < 1073741824) return (v / 1048576).toFixed(1) + "M";
  return (v / 1073741824).toFixed(2) + "G";
}

let toastTimer;
export function toast(msg) {
  const t = el.toast;
  if (!t) return;
  t.textContent = msg;
  t.classList.add("is-open");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("is-open"), 2000);
}

export function nowTime() {
  return new Date().toLocaleTimeString("zh-CN", { hour12: false });
}

export async function copyText(text) {
  if (!text) return false;
  try {
    const ae = document.activeElement;
    if (ae && typeof ae.blur === "function") {
      if (typeof ae.setSelectionRange === "function" && ae.value != null) {
        const len = ae.value.length;
        ae.setSelectionRange(len, len);
      }
      ae.blur();
    }
  } catch (_) {}
  if (navigator.clipboard && window.isSecureContext) {
    try { await navigator.clipboard.writeText(text); return true; } catch (_) {}
  }
  const ta = document.createElement("textarea");
  ta.value = text; ta.setAttribute("readonly", "");
  ta.style.position = "fixed"; ta.style.top = "-1000px"; ta.style.left = "-1000px";
  document.body.appendChild(ta);
  ta.focus(); ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch (_) { ok = false; }
  document.body.removeChild(ta);
  return ok;
}

export function cssEscape(s) {
  if (window.CSS && CSS.escape) return CSS.escape(s);
  return String(s).replace(/["\\]/g, "\\$&");
}

export function normPath(p) {
  let s = String(p || "").replace(/\\/g, "/").trim();
  while (/^\.\//.test(s)) s = s.slice(2);
  s = s.replace(/^\/+/, "");
  s = s.replace(/\/{2,}/g, "/");
  s = s.replace(/\/+$/, "");
  return s;
}

export function relPathOf(node) {
  if (!node || !node.path) return "";
  let p = String(node.path).replace(/\\/g, "/");
  if (state.mode === "server" && state.root) {
    const root = String(state.root).replace(/\\/g, "/").replace(/\/+$/, "");
    if (p === root) return "";
    if (p.startsWith(root + "/")) p = p.slice(root.length + 1);
  }
  while (/^\.\//.test(p)) p = p.slice(2);
  p = p.replace(/^\/+/, "");
  p = p.replace(/\/{2,}/g, "/");
  p = p.replace(/\/+$/, "");
  return p;
}

export function findNodeByPath(nodes, target) {
  for (const n of nodes) {
    if (n.path === target) return n;
    if (n.type === "dir" && n.children) {
      const hit = findNodeByPath(n.children, target);
      if (hit) return hit;
    }
  }
  return null;
}

/* ── 项目状态持久化：collapsed / excluded 目录状态 ───────────────── */
export function getProjectStorageKey() {
  // 用当前项目根作为隔离 key，不同项目状态互不干扰
  // 先 encodeURIComponent 再 btoa，避免中文路径直接 btoa 抛错
  const raw = String(state.root || "").slice(0, 120);
  const rootKey = btoa(unescape(encodeURIComponent(raw)));
  return `codetree.proj.${rootKey}`;
}

export function saveProjectState() {
  try {
    const storeKey = getProjectStorageKey();
    const payload = {
      collapsed: Array.from(state.collapsed),
      excluded: Array.from(state.excluded),
    };
    localStorage.setItem(storeKey, JSON.stringify(payload));
  } catch (e) {
    // 存储满等异常静默忽略
  }
}

export function restoreProjectState() {
  try {
    const storeKey = getProjectStorageKey();
    const raw = localStorage.getItem(storeKey);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (Array.isArray(data.collapsed)) state.collapsed = new Set(data.collapsed);
    if (Array.isArray(data.excluded)) state.excluded = new Set(data.excluded);
  } catch (e) {
    // 解析/存储异常静默忽略
  }
}