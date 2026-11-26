import { type PerspectiveCamera, Quaternion, Vector3 } from "three";

/**
 * Click and drag to look around (mouse or pen; on phones the thumbs are Bitboard's sticks).
 *
 * On the board, a drag swings the camera round the rider, and it eases back behind them a moment
 * after you let go, so the chase camera is never lost for long. Flying, a sideways drag turns you
 * (the same as the controller's right stick), and up and down tilts the view.
 *
 * The mouse moves in its own uneven steps, never in time with the frames, so nothing jumps
 * straight to where it's dragged: the view glides after it (about a sixtieth of a second's lag per
 * step, which reads as smooth rather than slow), a flyer's turn is spread over the next few
 * frames the same way, and the point it swings round follows the rider smoothly rather than in
 * the physics' fixed steps.
 *
 * A press that barely moves is still a click, so the cards and portals still open (see the `delta`
 * checks on their onClick).
 */

/** radians per pixel dragged */
const YAW_PER_PX = 0.0055;
const PITCH_PER_PX = 0.0042;
/** how far up and down you can tilt (radians): up enough to see the sky, down enough to see the deck */
const PITCH = { min: -0.55, max: 1.05 };
/** a press has to move this far (px) before it's a drag, not a click */
const SLOP = 5;
/** after letting go, how long the view holds before it eases back (s), and how fast */
const HOLD = 0.9;
const RETURN = 2.8;
/** how quickly the view catches up with the drag (1/s): higher is snappier */
const SMOOTH = 16;
/** how quickly the point it swings round catches up with the rider (1/s); further than SNAP (scene units), it jumps */
const FOLLOW = 14;
const SNAP = 30;

const UP = new Vector3(0, 1, 0);
const right = new Vector3();
const off = new Vector3();
const qYaw = new Quaternion();
const qPitch = new Quaternion();

export class DragLook {
  /** where the drag has put the swing round the rider (radians), on top of the chase camera */
  yaw = 0;
  pitch = 0;
  /** the swing as shown, gliding after yaw and pitch */
  private shownYaw = 0;
  private shownPitch = 0;
  /** sideways drag not yet spent turning the flyer */
  private turn = 0;
  /** where the swing's centred, following the rider smoothly */
  private centre = new Vector3();
  private centred = false;
  private dt = 1 / 60;
  private down = false;
  private x = 0;
  private y = 0;
  private moved = 0;
  private idle = 0;
  private readonly cleanup: () => void;

  constructor(private el: HTMLElement) {
    const press = (e: PointerEvent) => {
      if (e.pointerType === "touch" || e.button !== 0) return;
      this.down = true;
      this.moved = 0;
      this.x = e.clientX;
      this.y = e.clientY;
    };
    const move = (e: PointerEvent) => {
      if (!this.down) return;
      const dx = e.clientX - this.x,
        dy = e.clientY - this.y;
      this.x = e.clientX;
      this.y = e.clientY;
      this.moved += Math.abs(dx) + Math.abs(dy);
      if (this.moved < SLOP) return;
      el.style.cursor = "grabbing";
      this.turn += dx * YAW_PER_PX;
      this.yaw -= dx * YAW_PER_PX;
      this.pitch = Math.min(PITCH.max, Math.max(PITCH.min, this.pitch - dy * PITCH_PER_PX));
      this.idle = 0;
    };
    const release = () => {
      if (!this.down) return;
      this.down = false;
      el.style.cursor = "";
    };
    el.addEventListener("pointerdown", press);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", release);
    window.addEventListener("blur", release);
    this.cleanup = () => {
      el.removeEventListener("pointerdown", press);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("blur", release);
      el.style.cursor = "";
    };
  }

  /**
   * Once a frame. `flying`: the sideways drag is handed back (to turn the flyer with) instead of
   * swinging the camera. Returns that turn (radians, + is right).
   */
  update(dt: number, flying: boolean): number {
    this.dt = dt;
    const k = 1 - Math.exp(-dt * SMOOTH);
    // the flyer's turn, a share of what's left of it each frame
    const turn = this.turn * k;
    this.turn -= turn;
    if (flying) {
      // flying turns you, so there's no swing to keep
      this.yaw *= Math.exp(-dt * 10);
    }
    if (!this.down) this.idle += dt;
    if (this.idle > HOLD) {
      const back = Math.exp(-dt * RETURN);
      this.yaw *= back;
      // flying, the tilt stays where you put it a while longer
      this.pitch *= flying ? Math.exp(-dt * RETURN * 0.35) : back;
    }
    this.shownYaw += (this.yaw - this.shownYaw) * k;
    this.shownPitch += (this.pitch - this.shownPitch) * k;
    if (!flying) this.turn = 0;
    return flying ? turn : 0;
  }

  /**
   * Swing the scene camera (already placed by the chase camera) round `focus`, never below `floor`
   * (scene y). Turns its position and its facing together, so the rider stays framed.
   */
  apply(cam: PerspectiveCamera, focus: Vector3, floor: number) {
    // the centre follows the rider smoothly (or jumps, if they've jumped: a respawn, a teleport)
    if (!this.centred || this.centre.distanceTo(focus) > SNAP) this.centre.copy(focus);
    else this.centre.lerp(focus, 1 - Math.exp(-this.dt * FOLLOW));
    this.centred = true;
    if (Math.abs(this.shownYaw) < 1e-4 && Math.abs(this.shownPitch) < 1e-4) return;
    right.set(1, 0, 0).applyQuaternion(cam.quaternion).setY(0);
    if (right.lengthSq() < 1e-6) return;
    right.normalize();
    qPitch.setFromAxisAngle(right, this.shownPitch);
    qYaw.setFromAxisAngle(UP, this.shownYaw);
    qYaw.multiply(qPitch);
    off.subVectors(cam.position, this.centre).applyQuaternion(qYaw);
    cam.position.copy(this.centre).add(off);
    cam.quaternion.premultiply(qYaw);
    if (cam.position.y < floor) cam.position.y = floor;
  }

  dispose() {
    this.cleanup();
  }
}
