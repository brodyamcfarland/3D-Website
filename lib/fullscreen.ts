interface WebkitDoc extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
}
interface WebkitEl extends HTMLElement {
  webkitRequestFullscreen?: () => void;
}

/** iOS never allows the Fullscreen API for pages; elsewhere it needs requestFullscreen (or the webkit prefix). */
export const fullscreenSupported = () => {
  if (typeof document === "undefined") return false;
  // iPhone / iPod never allow page fullscreen even though Safari exposes the webkit method
  if (/iPhone|iPod/.test(navigator.userAgent)) return false;
  const doc = document as Document & { webkitFullscreenEnabled?: boolean };
  if (doc.fullscreenEnabled === false || doc.webkitFullscreenEnabled === false) return false;
  const el = document.documentElement as WebkitEl;
  return !!(el.requestFullscreen || el.webkitRequestFullscreen);
};

/** Toggle fullscreen; in fullscreen the Player also locks the keyboard so Ctrl/Alt combos stay in-game. */
export const toggleFullscreen = () => {
  if (typeof document === "undefined") return;
  const doc = document as WebkitDoc;
  const el = document.documentElement as WebkitEl;
  if (document.fullscreenElement || doc.webkitFullscreenElement) {
    (document.exitFullscreen ?? doc.webkitExitFullscreen)?.call(document);
  } else {
    (el.requestFullscreen ?? el.webkitRequestFullscreen)?.call(el);
  }
};
