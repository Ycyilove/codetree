// 启动与事件绑定
import { state, el, toast, copyText, restoreProjectState } from "./state.js";
import {
  buildTreeFromEntries, computeCounts, renderTree, updateCursorClass, collectFiles,
} from "./tree.js";
import { updateStatus, renderOutput } from "./content.js";
import {
  switchTab, updateToolbar, initTheme, setTheme, initSplitter,
} from "./ui.js";
import {
  initSkinControls, initImportControls, initGuideControls,
} from "./modals.js";
import { initKeyboard } from "./keyboard.js";
import { initDrop } from "./drop.js";

/* ── 服务器载入 ─────────────────────────────── */
async function loadFromServer(rawPath) {
  if (location.protocol === "file:") {
    toast("路径模式需要 http:// 访问 —— 请改用「选择文件夹」或拖入文件夹");
    return;
  }
  const target = String(rawPath || "").trim();
  if (!target) { toast("请输入文件夹路径"); el.pathInput && el.pathInput.focus(); return; }

  if (el.loadBtn) { el.loadBtn.disabled = true; el.loadBtn.textContent = "读取中"; }
  try {
    const res = await fetch("/api/tree?path=" + encodeURIComponent(target));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "读取失败");
    if (!data.children || !data.children.length) { toast("这个文件夹里没有可读取的内容"); return; }

    state.picked.clear();
    state.contentCache.clear(); state.localFiles.clear();
    state.tree = []; state.search = ""; state.cursorPath = null; state.cursorList = [];
    state.lastClickedFilePath = null;
    if (el.search) el.search.value = "";
    if (el.out) el.out.scrollTop = 0;

    state.mode = "server";
    state.root = data.root;
    state.rootName = data.name || data.root;
    state.tree = data.children;
    computeCounts(state.tree);

    if (el.pathInput) el.pathInput.value = data.root;
    try { localStorage.setItem("codetree.lastPath", data.root); } catch (_) {}
    restoreProjectState();
    renderTree(); updateStatus(); renderOutput();
    toast("已载入 " + state.rootName);
  } catch (e) {
    toast("读取失败：" + e.message);
  } finally {
    if (el.loadBtn) { el.loadBtn.disabled = false; el.loadBtn.textContent = "读取"; }
  }
}

/* ── 本地载入 ───────────────────────────────── */
function loadFromFileList(files) {
  let list = Array.from(files);
  if (!list.length) return;
  if (list.length > 20000) { toast("文件过多，仅读取前 20000 个"); list = list.slice(0, 20000); }

  const entries = list.map((f) => ({
    path: (f.webkitRelativePath || f.name).replace(/\\/g, "/"),
    size: f.size, file: f,
  }));

  state.picked.clear();
  state.contentCache.clear(); state.localFiles.clear();
  state.tree = []; state.search = ""; state.cursorPath = null; state.cursorList = [];
  state.lastClickedFilePath = null;
  if (el.search) el.search.value = "";
  if (el.out) el.out.scrollTop = 0;
  state.mode = "local";

  const built = buildTreeFromEntries(entries);
  state.rootName = built.name;
  state.root = built.name;
  state.tree = built.nodes;
  computeCounts(state.tree);

  if (el.pathInput) el.pathInput.value = built.name + "/";
  restoreProjectState();
  renderTree(); updateStatus(); renderOutput();
  toast("已载入 " + built.name + "（本地读取，" + entries.length + " 个文件）");
}

/* ── 服务器可用性检测 ───────────────────────── */
async function checkServer() {
  if (location.protocol === "file:") return { available: false, reason: "file-protocol" };
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 2500);
    const r = await fetch("/api/info", { signal: ctl.signal });
    clearTimeout(timer);
    if (!r.ok) return { available: false, reason: "http-" + r.status };
    const info = await r.json().catch(() => ({}));
    return { available: true, info };
  } catch (_) {
    return { available: false, reason: "network" };
  }
}

function setPathModeEnabled(enabled, reason, info) {
  if (!el.pathInput || !el.loadBtn) return;
  el.pathInput.disabled = !enabled;
  el.loadBtn.disabled = !enabled;
  if (enabled) {
    el.pathInput.placeholder = info && info.cwd
      ? "输入路径，或试试 " + info.cwd
      : "输入文件夹路径，回车读取（支持任意位置）";
    el.loadBtn.title = "";
    return;
  }
  if (reason === "file-protocol") {
    el.pathInput.placeholder = "file:// 打开时不可用路径模式 —— 请改用「选择文件夹」或直接拖入";
  } else {
    el.pathInput.placeholder = "未连接到服务器 —— 请先启动 Node 服务，或改用「选择文件夹」";
  }
  el.loadBtn.title = "路径模式需要 Node 服务器";
}

function restoreLastPath() {
  let lastPath = "";
  try { lastPath = localStorage.getItem("codetree.lastPath") || ""; } catch (_) {}
  if (lastPath && el.pathInput) el.pathInput.value = lastPath;
}

/* ── 事件绑定：逐项 null 防御，任一缺失不中断 ── */
function bindEvents() {
  const on = (node, ev, fn) => { if (node && node.addEventListener) node.addEventListener(ev, fn); };

  on(el.loadBtn, "click", () => loadFromServer(el.pathInput.value));
  on(el.pathInput, "keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); loadFromServer(el.pathInput.value); }
    else if (e.key === "Escape") el.pathInput.blur();
  });

  on(el.pickBtn, "click", () => el.fileInput && el.fileInput.click());
  on(el.fileInput, "change", (e) => {
    if (e.target.files && e.target.files.length) loadFromFileList(e.target.files);
    e.target.value = "";
  });

  on(el.search, "input", () => {
    state.search = el.search.value;
    renderTree();
  });
  on(el.search, "keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (el.search.value) {
        el.search.value = ""; state.search = "";
        renderTree();
      } else el.search.blur();
    }
  });

  on(el.selectAll, "click", () => {
    if (!state.tree.length) return;
    const all = [];
    collectFiles(state.tree, all, false);
    for (const { node } of all) state.picked.add(node.path);
    renderTree(); updateStatus(); renderOutput();
    toast("已选中 " + state.picked.size + " 个文件");
  });
  on(el.clearSel, "click", () => {
    state.picked.clear();
    renderTree(); updateStatus(); renderOutput();
  });

  // 标签
  for (const btn of el.tabs) on(btn, "click", () => switchTab(btn.dataset.tab));

  // toolbar seg
  if (el.toolbar) {
    for (const seg of el.toolbar.querySelectorAll(".seg")) {
      on(seg, "click", (e) => {
        const btn = e.target.closest("button");
        if (!btn || btn.classList.contains("is-on")) return;
        const group = seg.dataset.group;
        for (const b of seg.querySelectorAll("button")) b.classList.toggle("is-on", b === btn);
        state[group] = group === "depth" ? Number(btn.dataset.val) : btn.dataset.val;
        renderOutput();
      });
    }
  }

  // 复制
  on(el.copyBtn, "click", async () => {
    if (!state.output) { toast("没有可复制的内容"); return; }
    const label = el.copyBtn.textContent;
    el.copyBtn.disabled = true; el.copyBtn.textContent = "复制中";
    if (state.picked.size) state.contentCache.clear();
    try {
      await renderOutput();
      const ok = await copyText(state.output);
      if (ok) toast("已复制 · " + state.output.length.toLocaleString() + " 字符 · " + new Date().toLocaleTimeString("zh-CN", { hour12: false }));
      else toast("复制失败，请手动选择输出区内容");
    } finally {
      el.copyBtn.disabled = false; el.copyBtn.textContent = label;
    }
  });

  // 主题
  on(el.themeBtn, "click", () => {
    const cur = document.documentElement.getAttribute("data-theme");
    setTheme(cur === "dark" ? "light" : "dark");
  });

  // 区域焦点
  on(el.tree, "mousedown", () => {
    state.focusZone = "tree";
    el.tree.classList.add("is-zone-focus");
    el.out.classList.remove("is-zone-focus");
  });
  on(el.out, "mousedown", () => {
    state.focusZone = "output";
    el.out.classList.add("is-zone-focus");
    el.tree.classList.remove("is-zone-focus");
  });
  on(el.tablist, "mousedown", () => {
    state.focusZone = "tabs";
    el.tree.classList.remove("is-zone-focus");
    el.out.classList.remove("is-zone-focus");
  });
}

/* ── 事件解耦：tree.js 通过 custom event 请求刷新 ── */
function bindTreeHooks() {
  document.addEventListener("codetree:refresh-output", () => renderOutput());
  document.addEventListener("codetree:update-status", () => updateStatus());
}

/* ── 启动 ───────────────────────────────────── */
async function boot() {
  try { updateToolbar(); } catch (e) { console.error("updateToolbar", e); }
  if (el.tree) el.tree.classList.add("is-zone-focus");

  // 初始化各子系统，逐个 try，互不阻断
  try { initTheme(); } catch (e) { console.error("initTheme", e); }
  try { initSplitter(); } catch (e) { console.error("initSplitter", e); }
  try { initSkinControls(); } catch (e) { console.error("initSkinControls", e); }
  try { initImportControls(); } catch (e) { console.error("initImportControls", e); }
  try { initGuideControls(); } catch (e) { console.error("initGuideControls", e); }
  try { initDrop(); } catch (e) { console.error("initDrop", e); }

  bindTreeHooks();
  bindEvents();
  try { initKeyboard(loadFromServer); } catch (e) { console.error("initKeyboard", e); }

  restoreLastPath();

  let server;
  try { server = await checkServer(); } catch (_) { server = { available: false, reason: "network" }; }
  setPathModeEnabled(server.available, server.reason, server.info);

  if (!server.available && !state.tree.length) {
    if (el.out) {
      el.out.textContent =
        "当前以 " + location.protocol.replace(":", "") + " 方式打开，只能使用本地读取。\n\n" +
        "▸ 点上方「选择文件夹」，或把项目文件夹直接拖到窗口里\n" +
        "▸ 想用路径模式，请先启动服务器：npm start，然后访问 http://localhost:3000\n\n" +
        "两种方式都完全在本地进行，不会上传任何内容。\n" +
        "按 Ctrl/Cmd + / 查看完整操作指引。";
      el.out.classList.add("is-placeholder");
    }
    return;
  }
  renderOutput();
}

/* 无论 readyState 如何，都先绑定 hooks；boot 用 DOMContentLoaded 或立即执行 */
bindTreeHooks();

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => { boot().catch((e) => console.error("boot", e)); }, { once: true });
} else {
  boot().catch((e) => console.error("boot", e));
}