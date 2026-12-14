// 全局键盘
import { state, el, toast, cssEscape, findNodeByPath } from "./state.js";
import {
  moveCursor, activatePath, locateDir, setFocusZone, focusInTree,
  renderTree, updateCursorClass,
} from "./tree.js";
import { copyCurrentSelection, cycleTab } from "./ui.js";
import {
  openImportModal, closeImportModal, openGuideModal, closeGuideModal,
  closeSkinModal,
} from "./modals.js";

export function initKeyboard(loadFromServer) {
  document.addEventListener("keydown", (e) => {
    const ae = document.activeElement;
    const inEditable =
      ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA" || ae.isContentEditable);

    if (el.guideModal && el.guideModal.classList.contains("is-open")) {
      if (e.key === "Escape") { e.preventDefault(); closeGuideModal(); }
      return;
    }
    if (el.importModal && el.importModal.classList.contains("is-open")) {
      if (e.key === "Escape") { e.preventDefault(); closeImportModal(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        const btn = document.getElementById("importOnly");
        if (btn) btn.click();
        return;
      }
      return;
    }
    if (el.skinModal && el.skinModal.classList.contains("is-open")) {
      if (e.key === "Escape") { e.preventDefault(); closeSkinModal(); return; }
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key === "/") {
      e.preventDefault();
      if (el.guideModal && el.guideModal.classList.contains("is-open")) closeGuideModal();
      else openGuideModal();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === "i" || e.key === "I")) {
      e.preventDefault(); openImportModal(); return;
    }

    if (e.key === "Enter" && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
      if (ae === el.pathInput) {
        e.preventDefault();
        if (el.pathInput.value.trim()) loadFromServer(el.pathInput.value);
        else toast("请输入文件夹路径");
        return;
      }
      if (ae === el.search) return;
      if (ae && ae.classList && ae.classList.contains("row")) return;
      if (!inEditable) { e.preventDefault(); el.search.focus(); el.search.select(); return; }
    }

    if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
      e.preventDefault();
      if (el.pathInput.disabled) { toast("当前模式不支持路径输入，请用「选择文件夹」或拖入"); return; }
      el.pathInput.focus(); el.pathInput.select(); return;
    }

    if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !inEditable) {
      e.preventDefault();
      if (el.pathInput.disabled) { toast("当前模式不支持路径输入，请用「选择文件夹」或拖入"); return; }
      el.pathInput.focus(); el.pathInput.select(); return;
    }

    if ((e.ctrlKey || e.metaKey) && (e.key === "c" || e.key === "C")) {
      if (inEditable) return;
      const sel = window.getSelection && window.getSelection();
      if (sel && sel.toString().length > 0) return;
      e.preventDefault(); copyCurrentSelection(); return;
    }

    if (e.key === "Escape") {
      if (inEditable) return;
      if (state.focusZone === "tabs") { e.preventDefault(); setFocusZone("tree"); return; }
      if (state.search) {
        e.preventDefault();
        el.search.value = ""; state.search = "";
        renderTree();
        return;
      }
      state.cursorPath = null;
      updateCursorClass();
      return;
    }

    if (!inEditable && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      const node = state.cursorPath ? findNodeByPath(state.tree, state.cursorPath) : null;
      const onDir = node && node.type === "dir" && focusInTree();
      if (!onDir) {
        e.preventDefault();
        if (e.key === "ArrowLeft") setFocusZone("tree");
        else setFocusZone("output");
        return;
      }
    }

    if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault(); cycleTab(e.shiftKey ? -1 : 1); return;
    }

    if (ae === el.search && (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "PageDown" || e.key === "PageUp")) {
      e.preventDefault();
      setFocusZone("tree");
      if (!state.cursorPath && state.cursorList.length) {
        state.cursorPath = state.cursorList[0];
        updateCursorClass();
      } else if (e.key === "ArrowDown" || e.key === "PageDown") moveCursor("ArrowDown");
      else moveCursor("ArrowUp");
      return;
    }

    if (!inEditable && state.cursorList.length && focusInTree()) {
      const navKeys = ["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End"];
      if (navKeys.includes(e.key)) { e.preventDefault(); moveCursor(e.key); return; }
      if (e.key === " ") {
        e.preventDefault();
        if (state.cursorPath) {
          const node = findNodeByPath(state.tree, state.cursorPath);
          const hitRow = el.tree.querySelector(
            '.row.is-dir-hit[data-path="' + cssEscape(state.cursorPath) + '"]'
          );
          if (node && node.type === "dir" && state.search.trim() && hitRow) {
            locateDir(node.path);
          } else {
            activatePath(state.cursorPath);
          }
        }
        return;
      }
      if ((e.key === "p" || e.key === "P") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (!state.cursorPath) return;
        const node = findNodeByPath(state.tree, state.cursorPath);
        if (node && node.type === "dir") {
          e.preventDefault();
          if (state.collapsed.has(node.path)) state.collapsed.delete(node.path);
          else state.collapsed.add(node.path);
          renderTree();
          updateCursorClass();
        }
        return;
      }
    }

    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      if (el.copyBtn) el.copyBtn.click();
      return;
    }
  });
}