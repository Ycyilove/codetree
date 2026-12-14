// 建树、渲染树、搜索、折叠、光标、焦点区域
import {
  state, el, cssEscape, relPathOf, findNodeByPath, saveProjectState,
} from "./state.js";

/* ── 建树 ─────────────────────────────────── */
export function buildTreeFromEntries(entries) {
  if (!entries.length) return { name: "project", nodes: [] };
  const rootName = entries[0].path.split("/").filter(Boolean)[0] || "project";
  const root = { type: "dir", name: rootName, path: "", children: [] };
  const nodeMap = new Map();
  nodeMap.set("", root);

  for (const e of entries) {
    const parts = e.path.split("/").filter(Boolean);
    if (parts.length > 1 && parts[0] === rootName) parts.shift();
    if (!parts.length) continue;
    let curPath = "";
    let parent = root;
    for (let i = 0; i < parts.length; i++) {
      const name = parts[i];
      curPath = curPath ? curPath + "/" + name : name;
      const isLast = i === parts.length - 1;
      let node = nodeMap.get(curPath);
      if (!node) {
        node = {
          type: isLast ? "file" : "dir",
          name, path: curPath,
          size: isLast ? e.size || 0 : 0,
          children: isLast ? undefined : [],
        };
        nodeMap.set(curPath, node);
        parent.children.push(node);
      }
      parent = node;
    }
    if (e.file) state.localFiles.set(curPath, e.file);
  }
  sortNodes(root);
  return { name: rootName, nodes: root.children };
}

export function sortNodes(node) {
  if (!node.children) return;
  node.children.sort((a, b) => {
    if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  });
  for (const c of node.children) sortNodes(c);
}

export function computeCounts(nodes) {
  for (const n of nodes) {
    if (n.type === "file") { n._count = 1; n._size = Number(n.size) || 0; }
    else {
      computeCounts(n.children || []);
      n._count = (n.children || []).reduce((s, c) => s + (c._count || 0), 0);
      n._size = (n.children || []).reduce((s, c) => s + (c._size || 0), 0);
    }
  }
}

export function collectFiles(nodes, out, parentOff) {
  for (const n of nodes) {
    const off = parentOff || (n.type === "dir" && state.excluded.has(n.path));
    if (n.type === "file") out.push({ node: n, off });
    else if (n.children && n.children.length) collectFiles(n.children, out, off);
  }
}

export function countExcluded(node) {
  if (!node.children) return 0;
  let n = 0;
  for (const c of node.children) {
    if (state.excluded.has(c.path)) n += c.type === "dir" ? c._count || 0 : 1;
    else if (c.type === "dir") n += countExcluded(c);
  }
  return n;
}

/* ── 渲染树 ───────────────────────────────── */
export function renderTree() {
  const host = el.tree;
  if (!host) return;
  host.innerHTML = "";

  if (!state.tree.length) {
    const p = document.createElement("p");
    p.className = "tree-empty";
    p.textContent = "拖入一个项目文件夹，或在上方输入路径。";
    host.appendChild(p);
    state.cursorList = [];
    updateCursorClass();
    return;
  }

  const q = state.search.trim().toLowerCase();

  if (q) {
    state.lastClickedFilePath = null; // 搜索清空 shift 多选起点
    const hits = [];
    const seen = new Set();
    const walk = (nodes, parentOff) => {
      for (const n of nodes) {
        const selfOff = parentOff || state.excluded.has(n.path);
        const rel = relPathOf(n).toLowerCase();
        const match = n.name.toLowerCase().includes(q) || rel.includes(q);
        if (match && !seen.has(n.path)) {
          seen.add(n.path);
          hits.push({ node: n, off: selfOff, isDir: n.type === "dir" });
        }
        if (n.type === "dir" && n.children) walk(n.children, selfOff);
      }
    };
    walk(state.tree, false);

    hits.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      const aName = a.node.name.toLowerCase() === q ? 0 : 1;
      const bName = b.node.name.toLowerCase() === q ? 0 : 1;
      if (aName !== bName) return aName - bName;
      const aPath = relPathOf(a.node), bPath = relPathOf(b.node);
      if (aPath.length !== bPath.length) return aPath.length - bPath.length;
      return aPath.localeCompare(bPath);
    });

    const limited = hits.slice(0, 400);
    if (!limited.length) {
      const p = document.createElement("p");
      p.className = "tree-empty";
      p.textContent = "没有匹配的文件或目录。";
      host.appendChild(p);
      state.cursorList = [];
      updateCursorClass();
      return;
    }
    for (const hit of limited) {
      if (hit.isDir) host.appendChild(buildSearchDirRow(hit.node, hit.off));
      else host.appendChild(buildFileRow(hit.node, 0, true, hit.off));
    }
    state.cursorList = limited.map((h) => h.node.path);
    if (!state.cursorList.includes(state.cursorPath))
      state.cursorPath = state.cursorList[0] || null;
    updateCursorClass();
    return;
  }

  host.appendChild(buildTreeFragment(state.tree, 0, false));
  state.cursorList = [];
  collectVisiblePaths(state.tree, state.cursorList);
  if (state.cursorPath && !state.cursorList.includes(state.cursorPath))
    state.cursorPath = state.cursorList[0] || null;
  updateCursorClass();
}

function collectVisiblePaths(nodes, out) {
  for (const n of nodes) {
    const selfOff = state.excluded.has(n.path);
    out.push(n.path);
    if (selfOff) continue;
    if (n.type === "dir" && !state.collapsed.has(n.path) && n.children)
      collectVisiblePaths(n.children, out);
  }
}

function buildTreeFragment(nodes, depth, parentOff) {
  const frag = document.createDocumentFragment();
  for (const node of nodes) {
    if (node.type === "dir") frag.appendChild(buildDirNode(node, depth, parentOff));
    else frag.appendChild(buildFileRow(node, depth, false, parentOff || state.excluded.has(node.path)));
  }
  return frag;
}

function buildSearchDirRow(node, off) {
  const row = document.createElement("div");
  row.className = "row is-dir is-search is-dir-hit" + (off ? " is-off" : "");
  row.style.paddingLeft = "8px";
  row.tabIndex = 0;
  row.setAttribute("role", "button");
  row.setAttribute("aria-label", "定位到目录 " + relPathOf(node));
  row.dataset.path = node.path;
  row.title = relPathOf(node) + "（点击定位）";

  const chev = document.createElement("span");
  chev.className = "chev is-open";
  row.appendChild(chev);

  const chk = document.createElement("span");
  const excludedKids = countExcluded(node), totalKids = node._count || 0;
  if (off) chk.className = "chk";
  else if (excludedKids > 0 && excludedKids < totalKids) chk.className = "chk is-half";
  else chk.className = "chk is-on";
  row.appendChild(chk);

  const name = document.createElement("span");
  name.className = "name";
  name.textContent = node.name + "/";
  row.appendChild(name);

  const hint = document.createElement("span");
  hint.className = "path-hint";
  const parentPath = relPathOf(node).split("/").slice(0, -1).join("/");
  hint.textContent = parentPath ? parentPath + "/" : ".";
  row.appendChild(hint);

  const size = document.createElement("span");
  size.className = "size";
  size.textContent = String(node._count || 0);
  row.appendChild(size);

  row.addEventListener("mousedown", () => { state.cursorPath = node.path; });
  row.addEventListener("click", (e) => { e.stopPropagation(); locateDir(node.path); });
  row.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); locateDir(node.path); }
  });
  return row;
}

export function locateDir(path) {
  const parts = path.split("/");
  let cur = "";
  for (let i = 0; i < parts.length; i++) {
    cur = cur ? cur + "/" + parts[i] : parts[i];
    state.collapsed.delete(cur);
  }
  state.collapsed.delete(path);
  el.search.value = "";
  state.search = "";
  state.cursorPath = path;
  renderTree();
  const row = el.tree.querySelector('[data-path="' + cssEscape(path) + '"]');
  if (row) { row.scrollIntoView({ block: "center" }); row.classList.add("is-cursor"); }
  updateCursorClass();
}

function buildDirNode(node, depth, parentOff) {
  const selfOff = state.excluded.has(node.path);
  const off = parentOff || selfOff;
  const collapsed = state.collapsed.has(node.path);
  const wrap = document.createElement("div");

  const row = document.createElement("div");
  row.className = "row is-dir" + (off ? " is-off" : "");
  row.style.paddingLeft = 8 + depth * 13 + "px";
  row.tabIndex = 0;
  row.setAttribute("role", "checkbox");
  row.setAttribute("aria-checked", String(!off));
  row.setAttribute("aria-expanded", String(!collapsed));
  row.dataset.path = node.path;
  row.title = node.path;

  const chev = document.createElement("span");
  chev.className = "chev" + (collapsed ? "" : " is-open");
  row.appendChild(chev);

  const chk = document.createElement("span");
  const excludedKids = countExcluded(node), totalKids = node._count || 0;
  if (off) chk.className = "chk";
  else if (excludedKids > 0 && excludedKids < totalKids) chk.className = "chk is-half";
  else chk.className = "chk is-on";
  row.appendChild(chk);

  const name = document.createElement("span");
  name.className = "name";
  name.textContent = node.name;
  row.appendChild(name);

  const size = document.createElement("span");
  size.className = "size";
  size.textContent = String(node._count || 0);
  row.appendChild(size);
  wrap.appendChild(row);

  if (!collapsed && node.children && node.children.length)
    wrap.appendChild(buildTreeFragment(node.children, depth + 1, off));

  const toggleCollapse = () => {
    if (collapsed) state.collapsed.delete(node.path);
    else state.collapsed.add(node.path);
    saveProjectState();
    renderTree();
    updateCursorClass();
  };
  const toggleExclude = () => {
    if (parentOff) return;
    if (selfOff) state.excluded.delete(node.path);
    else state.excluded.add(node.path);
    saveProjectState();
    renderTree();
    updateCursorClass();
    // 避免 tree.js 直接依赖 content.js：通过事件通知外部刷新输出
    document.dispatchEvent(new CustomEvent("codetree:refresh-output"));
  };

  row.addEventListener("mousedown", () => { state.cursorPath = node.path; });
  row.addEventListener("click", (e) => {
    if (e.target.closest(".chev")) { e.stopPropagation(); toggleCollapse(); return; }
    toggleExclude();
  });
  row.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleExclude(); }
    else if (e.key === "p" || e.key === "P") { e.preventDefault(); toggleCollapse(); }
  });
  return wrap;
}

function buildFileRow(node, depth, isSearch, isOff) {
  const picked = state.picked.has(node.path);
  const row = document.createElement("div");
  row.className = "row is-file" + (picked ? " is-picked" : "") +
    (isSearch ? " is-search" : "") + (isOff ? " is-off" : "");
  row.style.paddingLeft = 8 + depth * 13 + "px";
  row.tabIndex = 0;
  row.setAttribute("role", "checkbox");
  row.setAttribute("aria-checked", String(picked));
  row.dataset.path = node.path;
  row.title = node.path;

  const chev = document.createElement("span");
  chev.className = "chev is-leaf";
  row.appendChild(chev);

  const chk = document.createElement("span");
  chk.className = "chk" + (picked ? " is-on" : "");
  row.appendChild(chk);

  const name = document.createElement("span");
  name.className = "name";
  name.textContent = node.name;
  row.appendChild(name);

  if (isSearch) {
    const hint = document.createElement("span");
    hint.className = "path-hint";
    hint.textContent = node.path;
    row.appendChild(hint);
  }

  const size = document.createElement("span");
  size.className = "size";
  size.textContent = node.size === undefined || node.size === null ? "" : fmtSizeInline(node.size);
  row.appendChild(size);

  const toggle = (evt) => {
    // node 是文件，shift 区间多选
    if (evt && evt.shiftKey && state.lastClickedFilePath) {
      const idxA = state.cursorList.indexOf(state.lastClickedFilePath);
      const idxB = state.cursorList.indexOf(node.path);
      if (idxA !== -1 && idxB !== -1) {
        const start = Math.min(idxA, idxB);
        const end = Math.max(idxA, idxB);
        // 遍历区间，cursorList 含目录，只对文件执行 togglePick
        for (let i = start; i <= end; i++) {
          const p = state.cursorList[i];
          const targetNode = findNodeByPath(state.tree, p);
          if (targetNode && targetNode.type === "file") togglePick(p);
        }
        return;
      }
    }
    // 普通点击：切换本文件勾选，记录本次点击文件路径作为 shift 起点
    togglePick(node.path);
    state.lastClickedFilePath = node.path;
  };
  row.addEventListener("mousedown", () => { state.cursorPath = node.path; });
  row.addEventListener("click", (e) => { toggle(e); });
  row.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(e); }
  });
  return row;
}

function fmtSizeInline(n) {
  const v = Number(n) || 0;
  if (v <= 0) return "0B";
  if (v < 1024) return v + "B";
  if (v < 1048576) return (v / 1024).toFixed(1) + "K";
  if (v < 1073741824) return (v / 1048576).toFixed(1) + "M";
  return (v / 1073741824).toFixed(2) + "G";
}

/* ── 选中 / 光标 / 焦点 ───────────────────── */
export function togglePick(path) {
  if (state.picked.has(path)) state.picked.delete(path);
  else state.picked.add(path);
  renderTree();
  updateStatusSafe();
  refreshOutputSafe();
}

function updateStatusSafe() {
  document.dispatchEvent(new CustomEvent("codetree:update-status"));
}
function refreshOutputSafe() {
  document.dispatchEvent(new CustomEvent("codetree:refresh-output"));
}

export function updateCursorClass() {
  for (const r of el.tree.querySelectorAll(".row.is-cursor")) r.classList.remove("is-cursor");
  if (!state.cursorPath) return;
  const row = el.tree.querySelector('[data-path="' + cssEscape(state.cursorPath) + '"]');
  if (row) row.classList.add("is-cursor");
}

export function moveCursor(key) {
  const list = state.cursorList;
  if (!list.length) return;
  let idx = list.indexOf(state.cursorPath);
  const PAGE = 12;
  switch (key) {
    case "ArrowDown": idx = idx < 0 ? 0 : Math.min(idx + 1, list.length - 1); break;
    case "ArrowUp": idx = idx < 0 ? list.length - 1 : Math.max(idx - 1, 0); break;
    case "PageDown": idx = idx < 0 ? 0 : Math.min(idx + PAGE, list.length - 1); break;
    case "PageUp": idx = idx < 0 ? 0 : Math.max(idx - PAGE, 0); break;
    case "Home": idx = 0; break;
    case "End": idx = list.length - 1; break;
  }
  state.cursorPath = list[idx];
  updateCursorClass();
  const row = el.tree.querySelector('[data-path="' + cssEscape(state.cursorPath) + '"]');
  if (row) row.scrollIntoView({ block: "nearest" });
}

export function activatePath(path) {
  const node = findNodeByPath(state.tree, path);
  if (!node) return;
  if (node.type === "file") togglePick(path);
  else {
    if (state.excluded.has(path)) state.excluded.delete(path);
    else state.excluded.add(path);
    renderTree();
    updateCursorClass();
    refreshOutputSafe();
  }
}

export function setFocusZone(zone) {
  state.focusZone = zone;
  el.tree.classList.toggle("is-zone-focus", zone === "tree");
  el.out.classList.toggle("is-zone-focus", zone === "output");
  if (zone === "tree") {
    el.tree.focus({ preventScroll: true });
    if (!state.cursorPath && state.cursorList.length) {
      state.cursorPath = state.cursorList[0];
      updateCursorClass();
    }
  } else if (zone === "output") {
    el.out.focus({ preventScroll: true });
  }
}

export function focusInTree() {
  const ae = document.activeElement;
  if (state.focusZone !== "tree") return false;
  return ae === el.tree || ae === document.body ||
    (ae && ae.classList && ae.classList.contains("row"));
}