// 标签、toolbar、toast、复制、主题、分栏、选中状态
import { state, el, toast, nowTime, copyText, findNodeByPath, relPathOf, cssEscape } from "./state.js";
import { renderTree, updateCursorClass, moveCursor, setFocusZone, focusInTree } from "./tree.js";
import { renderOutput, updateStatus } from "./content.js";

export function switchTab(tabName) {
  state.tab = tabName;
  for (const t of el.tabs) {
    const on = t.dataset.tab === tabName;
    t.classList.toggle("is-on", on);
    t.setAttribute("aria-selected", String(on));
    t.classList.remove("is-tab-focus");
  }
  updateToolbar();
  renderOutput();
}

export function cycleTab(dir) {
  const names = el.tabs.map((t) => t.dataset.tab);
  const cur = names.indexOf(state.tab);
  const next = (cur + dir + names.length) % names.length;
  switchTab(names[next]);
  const btn = el.tabs[next];
  if (btn) {
    btn.classList.add("is-tab-focus");
    clearTimeout(cycleTab._timer);
    cycleTab._timer = setTimeout(() => btn.classList.remove("is-tab-focus"), 700);
  }
  toast("标签：" + (state.tab === "all" ? "全部" : state.tab === "tree" ? "目录结构" : "文件内容"));
}

export function updateToolbar() {
  const tab = state.tab;
  for (const f of el.toolbar.querySelectorAll(".field")) {
    const scope = f.dataset.show;
    const visible =
      (tab === "tree" && scope === "tree") ||
      (tab === "files" && scope === "files") ||
      (tab === "all" && (scope === "tree" || scope === "files"));
    f.hidden = !visible;
  }
}

export async function copyCurrentSelection() {
  const zone = state.focusZone;
  if (zone === "tree" && state.cursorPath) {
    const node = findNodeByPath(state.tree, state.cursorPath);
    if (node) {
      const clean = relPathOf(node);
      const rel = node.type === "dir" ? clean + "/" : clean;
      const ok = await copyText(rel);
      toast(ok ? "已复制路径 · " + rel : "复制失败，请手动选择");
      return;
    }
  }
  if (!state.output) { toast("没有可复制的内容"); return; }
  if (state.picked.size) state.contentCache.clear();
  const label = el.copyBtn.textContent;
  el.copyBtn.disabled = true;
  el.copyBtn.textContent = "复制中";
  try {
    await renderOutput();
    const ok = await copyText(state.output);
    if (ok) toast("已复制 · " + state.output.length.toLocaleString() + " 字符 · " + nowTime());
    else toast("复制失败，请手动选择输出区内容");
  } finally {
    el.copyBtn.disabled = false;
    el.copyBtn.textContent = label;
  }
}

/* 主题 */
export function setTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  try { localStorage.setItem("codetree.theme", theme); } catch (_) {}
}

export function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem("codetree.theme"); } catch (_) {}
  if (saved) { setTheme(saved); return; }
  if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) setTheme("dark");
}

/* 分栏拖拽 */
export function initSplitter() {
  let dragging = false;
  el.splitter.addEventListener("mousedown", (e) => {
    dragging = true;
    el.splitter.classList.add("is-dragging");
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    e.preventDefault();
  });
  window.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    const total = window.innerWidth;
    const w = Math.max(210, Math.min(total - 320, e.clientX));
    el.sidebar.style.width = w + "px";
  });
  window.addEventListener("mouseup", () => {
    if (!dragging) return;
    dragging = false;
    el.splitter.classList.remove("is-dragging");
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    try { localStorage.setItem("codetree.sidebarW", el.sidebar.style.width); } catch (_) {}
  });
  try {
    const saved = localStorage.getItem("codetree.sidebarW");
    if (saved) el.sidebar.style.width = saved;
  } catch (_) {}
}

/* 皮肤 */
const SKIN_KEY = "codetree.skin.data";
const SKIN_OP_KEY = "codetree.skin.opacity";

export function applySkin(dataUrl, opacity) {
  const root = document.documentElement;
  const body = document.body;
  if (dataUrl) {
    root.style.setProperty("--skin-image", `url("${dataUrl}")`);
    root.style.setProperty("--skin-opacity", String(opacity));
    root.setAttribute("data-skin", "on");
    if (body) body.setAttribute("data-skin", "on");
  } else {
    root.style.removeProperty("--skin-image");
    root.style.setProperty("--skin-opacity", "0");
    root.removeAttribute("data-skin");
    if (body) body.removeAttribute("data-skin");
  }
  state.skinOpacity = opacity;
  if (el.skinPreview) {
    if (dataUrl) {
      el.skinPreview.style.backgroundImage = `url("${dataUrl}")`;
      el.skinPreview.textContent = "";
    } else {
      el.skinPreview.style.backgroundImage = "";
      el.skinPreview.textContent = "还没有设置背景";
    }
  }
}

export function restoreSkin() {
  let data = null, op = 0.35;
  try { data = localStorage.getItem("codetree.skin.data"); } catch (_) {}
  try { op = parseFloat(localStorage.getItem("codetree.skin.opacity")) || 0.35; } catch (_) {}
  if (data) applySkin(data, op);
  if (el.skinOpacity) el.skinOpacity.value = String(Math.round(op * 100));
  if (el.skinOpacityVal) el.skinOpacityVal.textContent = Math.round(op * 100) + "%";
}

export function setSkinOpacity(v) {
  document.documentElement.style.setProperty("--skin-opacity", String(v));
  state.skinOpacity = v;
  try { localStorage.setItem(SKIN_OP_KEY, String(v)); } catch (_) {}
}