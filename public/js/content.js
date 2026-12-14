// 内容获取、输出构建、状态
import {
  state, el, fmtSize, nowTime, normPath, relPathOf, findNodeByPath,
  IGNORE_DIRS, IGNORE_FILES,
} from "./state.js";

export function countAllFiles(nodes) {
  let n = 0;
  for (const node of nodes) {
    if (node.type === "file") n++;
    else if (node.children) n += countAllFiles(node.children);
  }
  return n;
}

export function updateStatus() {
  const total = countAllFiles(state.tree);
  const picked = state.picked.size;
  if (!state.tree.length) el.selInfo.textContent = "未载入";
  else if (picked === 0) el.selInfo.textContent = total + " 个文件 · 未选内容";
  else el.selInfo.textContent = "已选 " + picked + " / " + total + " 个文件";
  el.fileCount.textContent = String(picked);
}

export async function ensureContent(paths) {
  const missing = paths.filter((p) => !state.contentCache.has(p));
  if (!missing.length) return;

  if (state.mode === "local") {
    await Promise.all(missing.map(async (p) => {
      const file = state.localFiles.get(p);
      if (!file) { state.contentCache.set(p, "[文件不可用]"); return; }
      try { state.contentCache.set(p, await file.text()); }
      catch (_) { state.contentCache.set(p, "[读取失败]"); }
    }));
    return;
  }

  if (state.mode === "server") {
    try {
      const res = await fetch("/api/files", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ root: state.root, paths: missing }),
      });
      const data = await res.json();
      if (Array.isArray(data.files))
        for (const f of data.files) state.contentCache.set(f.path, f.content ?? "");
      for (const p of missing)
        if (!state.contentCache.has(p)) state.contentCache.set(p, "[读取失败]");
    } catch (_) {
      for (const p of missing) state.contentCache.set(p, "[读取失败]");
    }
  }
}

function pruneTree(nodes, level, parentOff) {
  const out = [];
  for (const node of nodes) {
    const off = parentOff || state.excluded.has(node.path);
    if (off) continue;
    if (state.scope === "slim") {
      if (node.type === "dir" && IGNORE_DIRS.has(node.name)) continue;
      if (node.type === "file" && IGNORE_FILES.has(node.name)) continue;
    }
    if (node.type === "file") { out.push({ ...node, children: [] }); continue; }
    const atLimit = state.depth > 0 && level >= state.depth;
    const kids = atLimit ? [] : pruneTree(node.children || [], level + 1, false);
    out.push({ ...node, children: kids, truncated: atLimit && (node.children || []).length > 0 });
  }
  return out;
}

function formatText(nodes, rootLabel) {
  const lines = [rootLabel + "/"];
  const walk = (list, prefix) => {
    list.forEach((n, i) => {
      const last = i === list.length - 1;
      const conn = last ? "└── " : "├── ";
      let label = n.name;
      if (n.type === "dir") label += "/";
      if (n.truncated) label += " …";
      let sizeTag = "";
      if (n.type === "file") sizeTag = " [" + fmtSize(n._size || n.size) + "]";
      else if (n.type === "dir") {
        const cnt = n._count || 0, sz = n._size || 0;
        if (cnt > 0) sizeTag = " [合计 " + fmtSize(sz) + "，" + cnt + " 个文件]";
      }
      lines.push(prefix + conn + label + sizeTag);
      if (n.type === "dir" && n.children.length)
        walk(n.children, prefix + (last ? "    " : "│   "));
    });
  };
  walk(nodes, "");
  return lines.join("\n");
}

function formatPaths(nodes) {
  const out = [];
  const walk = (list, prefix) => {
    for (const n of list) {
      const p = prefix ? prefix + "/" + n.name : n.name;
      if (n.type === "file") out.push(p);
      else if (n.children && n.children.length) walk(n.children, p);
    }
  };
  walk(nodes, "");
  return out.join("\n");
}

function formatJSON(nodes, rootLabel) {
  const build = (n) => {
    const o = { name: n.name, type: n.type };
    if (n.type === "file") { o.size = n.size || 0; o.sizeHuman = fmtSize(n.size || 0); }
    else {
      o.fileCount = n._count || 0;
      o.dirSize = n._size || 0;
      o.dirSizeHuman = fmtSize(n._size || 0);
    }
    if (n.children && n.children.length) o.children = n.children.map(build);
    return o;
  };
  return JSON.stringify({ name: rootLabel, type: "dir", children: nodes.map(build) }, null, 2);
}

export function buildStructure() {
  const pruned = pruneTree(state.tree, 1, false);
  const rawLabel = state.rootName || state.root || "project";
  const label = String(rawLabel).replace(/\\/g, "/").replace(/\/+$/, "")
    .split("/").filter(Boolean).pop() || "project";
  if (state.format === "paths") return formatPaths(pruned);
  if (state.format === "json") return formatJSON(pruned, label);
  return formatText(pruned, label);
}

export function buildContent() {
  const paths = [...state.picked].sort();
  if (!paths.length) return "";
  return paths.map((p) => {
    const content = state.contentCache.get(p) ?? "";
    const node = findNodeByPath(state.tree, p);
    const clean = node ? relPathOf(node) : normPath(p);
    const rawSize = node && node.size ? node.size : content.length;
    return "====== " + clean + " [" + fmtSize(rawSize) + "] ======\n" + content;
  }).join("\n\n");
}

let outputToken = 0;

export async function renderOutput() {
  const token = ++outputToken;
  renderFilelist();

  if (!state.tree.length) {
    state.output = "";
    el.out.textContent =
      "还没有载入项目。\n\n" +
      "· 把项目文件夹拖到窗口里\n" +
      "· 或者点「选择文件夹」\n" +
      "· 或者在上方输入绝对路径后回车\n\n" +
      "读取完全在本地进行，路径模式需要先启动 Node 服务器。";
    el.out.classList.add("is-placeholder");
    const s1 = el.out.parentElement.querySelector("#stamp");
    if (s1) { s1.classList.remove("is-on"); s1.textContent = ""; }
    return;
  }

  if (state.tab === "files" && state.picked.size === 0) {
    state.output = "";
    el.out.textContent =
      "还没有选中任何文件。\n\n" +
      "在左侧点击文件前的复选框，把它的内容加进来。\n" +
      "点击目录前的复选框，可以把整个目录从目录结构中排除。";
    el.out.classList.add("is-placeholder");
    const s2 = el.out.parentElement.querySelector("#stamp");
    if (s2) { s2.classList.remove("is-on"); s2.textContent = ""; }
    return;
  }

  if ((state.tab === "files" || state.tab === "all") && state.picked.size) {
    await ensureContent([...state.picked]);
    if (token !== outputToken) return;
  }

  const parts = [];
  if (state.tab === "tree" || state.tab === "all") {
    const s = buildStructure();
    if (s) parts.push(s);
  }
  if (state.tab === "files" || state.tab === "all") {
    const c = buildContent();
    if (c) parts.push(c);
  }
  const text = parts.join("\n\n");
  state.output = text;
  el.out.textContent = text;
  el.out.classList.toggle("is-placeholder", !text);
  if (!text) el.out.textContent = "当前设置下没有可输出的内容。";

  const stamp = el.out.parentElement.querySelector("#stamp");
  if (stamp) {
    if (state.picked.size) {
      let pickedBytes = 0, pickedChars = 0;
      for (const p of state.picked) {
        const node = findNodeByPath(state.tree, p);
        pickedBytes += node && node.size ? node.size : 0;
        const c = state.contentCache.get(p);
        if (typeof c === "string") pickedChars += c.length;
      }
      stamp.classList.add("is-on");
      stamp.textContent =
        "已读取 " + state.picked.size + " 个文件 · " + fmtSize(pickedBytes) +
        " · 约 " + pickedChars.toLocaleString() + " 字符 · " +
        (state.mode === "server" ? "服务器模式，复制时会重新拉取" : "本地模式，刷新需重新选文件夹") +
        " · " + nowTime();
    } else {
      stamp.classList.remove("is-on");
      stamp.textContent = "";
    }
  }
}

function renderFilelist() {
  const host = el.filelist;
  if (!host) return;
  const show = state.tab === "files" && state.picked.size > 0;
  if (!show) { host.classList.remove("is-on"); host.textContent = ""; return; }
  host.classList.add("is-on");
  host.innerHTML = "";
  const count = document.createElement("span");
  count.className = "fcount";
  count.textContent = "已选 " + state.picked.size + " 个文件：";
  host.appendChild(count);
  const items = [...state.picked].map((p) => {
    const node = findNodeByPath(state.tree, p);
    return { raw: p, clean: node ? relPathOf(node) : normPath(p) };
  }).sort((a, b) => a.clean.localeCompare(b.clean));
  for (const { clean } of items) {
    const s = document.createElement("span");
    s.className = "fpath";
    s.textContent = clean;
    host.appendChild(s);
  }
}