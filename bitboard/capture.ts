/**
 * Photos and clips from the replay (see Replay: PHOTO and CLIP on its bar), saved to the player's
 * device to share. What's taken is the game's own picture, the canvas, never the menus over it.
 * The game draws at a low resolution and the screen blows it up (see Renderer.resize), so it's
 * blown up here the same way, each game pixel a sharp square, to a size that looks right posted
 * anywhere (CAPTURE_WIDTH across or more).
 *
 * A WebGL canvas can only be read in the same task it was drawn, so the main loop calls
 * `afterRender` straight after drawing each frame: a photo's taken then, and a clip's next frame
 * copied.
 */

/** About how wide (in pixels) a photo or clip comes out. */
const CAPTURE_WIDTH = 1920;
/** A clip's frame rate and bit rate. */
const CLIP_FPS = 60;
const CLIP_BITS = 12_000_000;

/** The video type a clip's recorded as: MP4 where the browser can (it posts anywhere), else WebM. */
export function clipType(supported: (type: string) => boolean = (t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)): { mime: string; ext: string } | null {
  const types = [
    { mime: 'video/mp4;codecs=avc1', ext: 'mp4' },
    { mime: 'video/mp4', ext: 'mp4' },
    { mime: 'video/webm;codecs=vp9', ext: 'webm' },
    { mime: 'video/webm', ext: 'webm' },
  ];
  return types.find((t) => supported(t.mime)) ?? null;
}

/** How many times over a game picture `width` across is blown up: whole times, to CAPTURE_WIDTH or more (never past 8). */
export function captureScale(width: number): number {
  return Math.max(1, Math.min(8, Math.ceil(CAPTURE_WIDTH / Math.max(1, width))));
}

/** A file name for a capture taken `now`: bitboard-2026-10-24-201530.png. */
export function captureName(now: Date, ext: string): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `bitboard-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}.${ext}`;
}

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export class Capture {
  private wantPhoto = false;
  private clip: { recorder: MediaRecorder; out: HTMLCanvasElement; ctx: CanvasRenderingContext2D; chunks: Blob[]; ext: string } | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    /** Says how it went ("PHOTO SAVED"). */
    private say: (message: string) => void = () => {},
  ) {}

  /** Whether clips can be recorded here at all. */
  get canClip(): boolean {
    return clipType() !== null && typeof this.canvas.captureStream === 'function';
  }

  get recording(): boolean {
    return this.clip !== null;
  }

  /** Takes a photo of the next frame drawn. */
  photo(): void {
    this.wantPhoto = true;
  }

  /** Starts recording a clip, frame by frame as they're drawn, till `stopClip`. False if it can't here. */
  startClip(): boolean {
    const type = clipType();
    if (!type || this.clip) return false;
    const out = this.scaled();
    const ctx = out.getContext('2d');
    if (!ctx || typeof out.captureStream !== 'function') return false;
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(out.captureStream(CLIP_FPS), { mimeType: type.mime, videoBitsPerSecond: CLIP_BITS });
    } catch {
      return false;
    }
    const clip = { recorder, out, ctx, chunks: [] as Blob[], ext: type.ext };
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) clip.chunks.push(e.data);
    };
    recorder.onstop = () => {
      if (clip.chunks.length === 0) return;
      download(new Blob(clip.chunks, { type: type.mime.split(';')[0] }), captureName(new Date(), clip.ext));
      this.say('CLIP SAVED');
    };
    this.clip = clip;
    this.draw(ctx, out);
    recorder.start(1000);
    return true;
  }

  /** Stops the clip and saves it (`keep`), or throws it away. */
  stopClip(keep = true): void {
    const clip = this.clip;
    if (!clip) return;
    this.clip = null;
    if (!keep) clip.recorder.onstop = null;
    if (clip.recorder.state !== 'inactive') clip.recorder.stop();
  }

  /** Straight after each frame's drawn (see main.ts): the photo asked for, the clip's next frame. */
  afterRender(): void {
    if (this.clip) this.draw(this.clip.ctx, this.clip.out);
    if (!this.wantPhoto) return;
    this.wantPhoto = false;
    const out = this.scaled();
    const ctx = out.getContext('2d');
    if (!ctx) return;
    this.draw(ctx, out);
    out.toBlob((blob) => {
      if (!blob) return this.say("COULDN'T SAVE THE PHOTO");
      download(blob, captureName(new Date(), 'png'));
      this.say('PHOTO SAVED');
    }, 'image/png');
  }

  /** A canvas the game's picture blown up fits. */
  private scaled(): HTMLCanvasElement {
    const k = captureScale(this.canvas.width);
    const out = document.createElement('canvas');
    // Even sides: video encoders want them.
    out.width = Math.ceil((this.canvas.width * k) / 2) * 2;
    out.height = Math.ceil((this.canvas.height * k) / 2) * 2;
    return out;
  }

  private draw(ctx: CanvasRenderingContext2D, out: HTMLCanvasElement): void {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.canvas, 0, 0, out.width, out.height);
  }
}
