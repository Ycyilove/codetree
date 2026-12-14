// 批量导入 / 操作指引 / 皮肤弹窗
import { state, el, toast } from "./state.js";
import { relPathOf, normPath, findNodeByPath } from "./state.js";
import { collectFiles, renderTree, updateCursorClass } from "./tree.js";
import { renderOutput, updateStatus } from "./content.js";
import { applySkin, setSkinOpacity, restoreSkin } from "./ui.js";

export function openImportModal() {
  const r = el.importResult;
  r.classList.remove("is-open", "ok", "warn", "err");
  r.textContent = "";
  const cancelBtn = document.getElementById("importCancel");
  if (cancelBtn) cancelBtn.textContent = "取消";
  el.importModal.classList.add("is-open");
  setTimeout(() => { el.importInput.focus(); el.importInput.select(); }, 40);
}
export function closeImportModal() {
  el.importModal.classList.remove("is-open");
  el.importInput.blur();
}
function parseImportInput(raw) {
  const lines = String(raw).split(/\r?\n/);
  const out = [];
  for (let line of lines) {
    line = line.trim();
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^={3,}\s*(.+?)\s*={3,}$/);
    out.push(m ? m[1].trim() : line);
  }
  return out;
}
function importResultShow(msg, kind) {
  const r = el.importResult;
  r.textContent = msg;
  r.classList.remove("ok", "warn", "err");
  r.classList.add("is-open", kind);
}
function buildImportIndex() {
  const all = [];
  collectFiles(state.tree, all, false);
  const exact = new Map();
  const fuzzy = new Map();
  for (const { node } of all) {
    const full = normPath(relPathOf(node));
    if (!full) continue;
    if (!exact.has(full)) exact.set(full, node);
    const parts = full.split("/").filter(Boolean);
    const addFuzzy = (key, n) => {
      const k = normPath(key);
      if (!k) return;
      if (exact.has(k)) return;
      if (!fuzzy.has(k)) fuzzy.set(k, n);
    };
    if (parts.length > 1) addFuzzy(parts.slice(1).join("/"), node);
    if (parts.length > 2) addFuzzy(parts.slice(2).join("/"), node);
    addFuzzy(node.name, node);
  }
  return { exact, fuzzy };
}
export async function doImport() {
  const inputPaths = parseImportInput(el.importInput.value);
  if (!inputPaths.length) { importResultShow("请输入至少一个文件路径。", "err"); return { matched: [], unmatched: [] }; }
  const { exact, fuzzy } = buildImportIndex();
  const matched = [], unmatched = [];
  const seen = new Set();
  for (const p of inputPaths) {
    const key = normPath(p);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const node = exact.get(key) || fuzzy.get(key);
    if (node) matched.push(node); else unmatched.push(p);
  }
  if (!matched.length) {
    importResultShow("没有匹配到任何文件（共输入 " + inputPaths.length + " 条）：\n" +
      unmatched.slice(0, 20).map((p) => "  · " + p).join("\n") +
      (unmatched.length > 20 ? "\n  … 还有 " + (unmatched.length - 20) + " 条" : ""), "err");

    const cancelBtn = document.getElementById("importCancel");
    if (cancelBtn) cancelBtn.textContent = "关闭";

    return { matched: [], unmatched };
  }
  for (const node of matched) state.picked.add(node.path);
  renderTree(); updateStatus(); renderOutput();
  let msg = "已导入 " + matched.length + " 个文件";
  let kind = "ok";
  if (unmatched.length) {
    kind = "warn";
    msg += "，" + unmatched.length + " 个未找到：\n" +
      unmatched.slice(0, 20).map((p) => "  · " + p).join("\n");
    if (unmatched.length > 20) msg += "\n  … 还有 " + (unmatched.length - 20) + " 条";
  }
  importResultShow(msg, kind);

  const cancelBtn = document.getElementById("importCancel");
  if (cancelBtn) cancelBtn.textContent = unmatched.length ? "关闭" : "取消";

  return { matched, unmatched };
}

export function openGuideModal() { el.guideModal.classList.add("is-open"); }
export function closeGuideModal() { el.guideModal.classList.remove("is-open"); }

export function openSkinModal() {
  el.skinModal.classList.add("is-open");
  el.skinOpacity.value = String(Math.round(state.skinOpacity * 100));
  el.skinOpacityVal.textContent = el.skinOpacity.value + "%";
}
export function closeSkinModal() { el.skinModal.classList.remove("is-open"); }

export function initSkinControls() {
  restoreSkin();
  el.skinBtn.addEventListener("click", openSkinModal);
  document.getElementById("skinClose").addEventListener("click", closeSkinModal);
  el.skinModal.addEventListener("mousedown", (e) => { if (e.target === el.skinModal) closeSkinModal(); });

  const skinInput = document.createElement("input");
  skinInput.type = "file";
  skinInput.accept = "image/*";
  skinInput.style.display = "none";
  document.body.appendChild(skinInput);
  document.getElementById("skinPick").addEventListener("click", () => skinInput.click());

  skinInput.addEventListener("change", () => {
    const file = skinInput.files && skinInput.files[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast("请选择图片文件"); return; }
    if (file.size > 4 * 1024 * 1024) toast("图片过大（建议 < 4MB）");
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result;
      applySkin(dataUrl, state.skinOpacity || 0.35);
      try { localStorage.setItem("codetree.skin.data", dataUrl); }
      catch (_) { toast("图片过大，未能持久化保存（本次仍生效）"); }
      toast("背景已应用");
    };
    reader.readAsDataURL(file);
    skinInput.value = "";
  });

  document.getElementById("skinClear").addEventListener("click", () => {
    applySkin(null, 0);
    try { localStorage.removeItem("codetree.skin.data"); } catch (_) {}
    toast("已移除背景");
  });

  el.skinOpacity.addEventListener("input", () => {
    const v = Number(el.skinOpacity.value) / 100;
    el.skinOpacityVal.textContent = el.skinOpacity.value + "%";
    setSkinOpacity(v);
  });
}

export function initImportControls() {
  el.importBtn.addEventListener("click", openImportModal);
  document.getElementById("importClose").addEventListener("click", closeImportModal);
  document.getElementById("importCancel").addEventListener("click", closeImportModal);
  el.importModal.addEventListener("mousedown", (e) => { if (e.target === el.importModal) closeImportModal(); });
  document.getElementById("importOnly").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const { matched, unmatched } = await doImport();
      // 有未匹配路径时保留弹窗，让用户手动关闭或修正后重新导入
      if (matched.length && unmatched.length === 0) {
        setTimeout(closeImportModal, 500);
      }
    } finally { btn.disabled = false; }
  });
}

export function initGuideControls() {
  el.guideBtn.addEventListener("click", openGuideModal);
  document.getElementById("guideClose").addEventListener("click", closeGuideModal);
  document.getElementById("guideOk").addEventListener("click", closeGuideModal);
  el.guideModal.addEventListener("mousedown", (e) => { if (e.target === el.guideModal) closeGuideModal(); });
}