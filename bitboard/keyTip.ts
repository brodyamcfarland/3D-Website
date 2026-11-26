/**
 * A keyboard key in a little square beside a label ("WEATHER [V]"). Space-separated keys each
 * get their own square ("[ ]" is two). Hidden on touch screens, which have no keys (style.css).
 */
export function keyTip(keys: string): string {
  return keys
    .split(' ')
    .map((k) => `<span class="key-tip">${k}</span>`)
    .join('');
}

/** A controller button beside a label, in the controller's colour ("PIXEL SIZE [D-PAD ←→]"). */
export function padTip(button: string): string {
  return `<span class="key-tip key-tip-pad">${button}</span>`;
}
