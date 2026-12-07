// Tiny in-iframe event bus so a theme part (e.g. the "Add section" placeholder)
// can ask the visual-editor overlay to open a picker, without prop drilling.
const listeners = new Set();

export function onEditorEvent(handler) {
  listeners.add(handler);
  return () => listeners.delete(handler);
}

export function emitEditorEvent(name, detail) {
  listeners.forEach((handler) => {
    try {
      handler(name, detail);
    } catch {
      /* one bad listener must not break the editor */
    }
  });
}
