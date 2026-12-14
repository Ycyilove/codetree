// 拖放读取
import { state } from "./state.js";
import { buildTreeFromEntries, computeCounts } from "./tree.js";
import { toast, el, MAX_LOCAL_FILES } from "./state.js";
import { renderTree, updateCursorClass } from "./tree.js";
import { updateStatus, renderOutput } from "./content.js";

export function initDrop() {
  let depth = 0;
  document.addEventListener("dragenter", (e) => {
    e.preventDefault();
    if (!e.dataTransfer) return;
    const types = Array.from(e.dataTransfer.types || []);
    if (!types.includes("Files")) return;
    depth++;
    document.body.classList.add("is-dropping");
  });
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("dragleave", () => {
    depth = Math.max(0, depth - 1);
    if (depth === 0) document.body.classList.remove("is-dropping");
  });
  document.addEventListener("drop", (e) => {
    e.preventDefault();
    depth = 0;
    document.body.classList.remove("is-dropping");
    if (!e.dataTransfer || !e.dataTransfer.items) return;

    const entries = [];
    for (const item of e.dataTransfer.items) {
      if (item.kind !== "file") continue;
      const entry = item.webkitGetAsEntry && item.webkitGetAsEntry();
      if (entry) entries.push(entry);
    }
    if (!entries.length) return;

    const collected = [];
    Promise.all(entries.map((en) => walkEntry(en, "", collected)))
      .then(() => {
        if (!collected.length) { toast("没有读到文件"); return; }
        if (collected.length > MAX_LOCAL_FILES) {
          toast("文件过多，仅读取前 " + MAX_LOCAL_FILES + " 个");
          collected.length = MAX_LOCAL_FILES;
        }
        state.picked.clear();
        state.excluded.clear();
        state.collapsed.clear();
        state.contentCache.clear();
        state.localFiles.clear();
        state.tree = [];
        state.search = "";
        state.cursorPath = null;
        state.cursorList = [];
        el.search.value = "";
        el.out.scrollTop = 0;

        state.mode = "local";
        const built = buildTreeFromEntries(collected);
        state.rootName = built.name;
        state.root = built.name;
        state.tree = built.nodes;
        computeCounts(state.tree);

        el.pathInput.value = built.name + "/";
        renderTree(); updateStatus(); renderOutput();
        toast("已载入 " + built.name + "（" + collected.length + " 个文件）");
      })
      .catch(() => toast("读取失败"));
  });

  function walkEntry(entry, prefix, out) {
    const p = prefix ? prefix + "/" + entry.name : entry.name;
    if (entry.isFile) {
      return new Promise((resolve) => {
        entry.file((file) => { out.push({ path: p, size: file.size, file }); resolve(); }, () => resolve());
      });
    }
    if (entry.isDirectory) {
      const reader = entry.createReader();
      const readBatch = () => new Promise((resolve) => reader.readEntries(resolve, () => resolve([])));
      return (async () => {
        let batch;
        do {
          batch = await readBatch();
          await Promise.all(batch.map((en) => walkEntry(en, p, out)));
        } while (batch.length);
      })();
    }
    return Promise.resolve();
  }
}