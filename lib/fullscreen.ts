/** Toggle fullscreen on the document; in fullscreen the Player also locks the keyboard so Ctrl/Alt combos stay in-game. */
export const toggleFullscreen = () => {
  if (typeof document === "undefined") return;
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  else document.documentElement.requestFullscreen?.().catch(() => {});
};
