import { Html } from "@react-three/drei";
import { addAfterEffect, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { Group, PerspectiveCamera, Quaternion, Scene, Vector2, Vector3 } from "three";
import { ChaseCamera } from "../../bitboard/camera";
import { Capture, clipType } from "../../bitboard/capture";
import { GEAR, SLOTS, type GearItem, type GearSlot } from "../../bitboard/gear";
import { idleFrame, Input, type InputFrame } from "../../bitboard/input";
import { padSchemeOf, getSettings as getBitboardSettings } from "../../bitboard/settings";
import { BailFx } from "../../bitboard/skater/bailFx";
import { LOOK_SPEED, NoClip } from "../../bitboard/skater/noclip";
import { Skater } from "../../bitboard/skater/skater";
import { TouchControls } from "../../bitboard/touch";
import { SkaterModel } from "../../bitboard/skater/model";
import { SkateSound } from "../../bitboard/sound";
import { Replay } from "../../bitboard/replay";
import { AstralRig, frameAstral, ripple, toDisplay } from "../../lib/astral";
import { arrive, blip, isMuted, setFlightAudio } from "../../lib/audio";
import { ORIGIN, SCALE, sceneYaw, toScene } from "../../lib/layout";
import { flagsFor, myChat, sendState, useChatLog } from "../../lib/net";
import { useQuality } from "../../lib/quality";
import { arrivalFor, getWorld, PLACE_IDS, plazaIdAt, themeAt } from "../../lib/sidewalk";
import { SkateFx } from "../../lib/skateFx";
import { Sparks } from "../../lib/sparks";
import { controls, getUi, landmarkById, landmarks, openPanel, pilot, setUi } from "../../lib/world";
import { DragLook } from "../../lib/look";
import { feedWake } from "../../lib/wake";

/**
 * You, riding: Bitboard itself. Its input (keyboard, controller, all its bindings), its skater
 * physics (bitboard/skater/skater.ts, stepped at its fixed 120 Hz), its rider model and poses, its
 * bails, its no clip flying (F, or the board button: off the board and fly anywhere; F again to drop
 * back on), and its chase camera, all run exactly as they do in the game, in metres, on the
 * sidewalk from lib/sidewalk.ts. This component only carries the result into the scene (scaled up and
 * turned, see lib/layout.ts) and draws the rider as astral dots (lib/astral.ts).
 *
 * Also runs click-and-drag looking round (lib/look.ts), what you're near, V (or the controller's
 * View button) to open it, the tour's jumps round the square, and the outbound multiplayer stream.
 */

/** Bitboard's physics step. */
const STEP = 1 / 120;
/** Bitboard's stock gear: the first of everything (the stock board, the beanie, the hoodie). */
const stock = () => Object.fromEntries(SLOTS.map(({ slot }) => [slot, GEAR[slot][0]])) as Record<GearSlot, GearItem>;

/** Bitboard's skate sounds: one for the page (it listens for the first key or tap to start). */
let skateSound: SkateSound | null = null;
/** Each place's key for the drone, in semitones from home (in the order of PLACE_IDS). */
const KEYS = [3, 5, 7, -2, 10, -5, 2, -4];

const TURN = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
const tmp = new Vector3();
const focus = new Vector3();

interface Rig {
  input: Input;
  skater: Skater;
  model: SkaterModel;
  bail: BailFx;
  chase: ChaseCamera;
  /** Bitboard's own camera, in metres; the scene's copies it */
  eye: PerspectiveCamera;
  /** everything of Bitboard's that draws (the rider, the dropped board, the bail), in metres */
  space: Group;
  astral: AstralRig;
  sparks: Sparks;
  /** Bitboard's instant replay (H, or a controller's Start): the last 20 s, with its own bar and camera */
  replay: Replay;
  replayKey: boolean;
  fx: SkateFx;
  /** the place whose pad you were on last frame */
  pad: string | null;
  flyer: NoClip | null;
  wasBailing: boolean;
  accumulator: number;
  pending: { pushPressed: boolean; bumpOut: InputFrame["bumpOut"]; resetPressed: boolean; keyGesture: InputFrame["keyGesture"] };
  openPressed: boolean;
  look: DragLook;
}

const wakeAt = new Vector3();

const walkDirection = (i: InputFrame, eye: PerspectiveCamera) => {
  const m = i.move ?? { x: 0, y: 0 };
  const look = eye.getWorldDirection(tmp).setY(0).normalize();
  return new Vector2(look.x * m.y - look.z * m.x, look.z * m.y + look.x * m.x);
};

const Ride = () => {
  const scene = useThree((s) => s.scene);
  const q = useQuality();
  const gl = useThree((s) => s.gl);
  useChatLog(); // re-render when you say something, so your own bubble appears
  const rig = useRef<Rig | null>(null);
  const tag = useRef<Group>(null);

  useEffect(() => {
    const world = getWorld();
    const input = new Input(window);
    // phones: Bitboard's own thumb sticks and buttons
    const touch = q.isTouch ? new TouchControls(document.body) : null;
    input.touch = touch;
    const skater = new Skater(world);
    const model = new SkaterModel();
    model.setGear(stock(), []);
    const bail = new BailFx();
    const eye = new PerspectiveCamera(62, 1, 0.05, 2000);
    const chase = new ChaseCamera(eye);
    chase.ground = (x, z, y) => world.groundAt(x, z, y).height;
    const space = new Group();
    space.position.copy(ORIGIN);
    space.quaternion.copy(TURN);
    space.scale.setScalar(SCALE);
    model.addTo(space as unknown as Scene);
    // the board left lying when you get off to fly, and the bail's effects, live in the world (as in Bitboard)
    space.add(bail.group, model.droppedBoard);
    scene.add(space);
    // the rider as dots: lots of them, so the figure reads clearly
    const astral = new AstralRig(space, q.tier === "high" ? 40000 : 12000, 0.013 * SCALE);
    scene.add(astral.points);
    // you arrive as a loose cloud of dust that gathers into the rider
    astral.scatter();
    astral.assemble();
    const sparks = new Sparks(q.tier === "high" ? 16000 : 4000);
    scene.add(sparks.points);
    const fx = new SkateFx(sparks);
    skateSound ??= new SkateSound();
    // instant replay, as in Bitboard: its bar, its free camera, PHOTO and SAVE CLIP (see capture.ts)
    const replay = new Replay(document.body, gl.domElement, (kind) => skateSound?.ui(kind));
    const capture = new Capture(gl.domElement, (message) => replay.flash(message));
    replay.onPhoto = () => capture.photo();
    replay.onClipStart = () => {
      if (capture.startClip()) return true;
      replay.flash("CLIPS DON'T WORK IN THIS BROWSER");
      return false;
    };
    replay.onClipEnd = (keep) => capture.stopClip(keep);
    replay.clipFormat = capture.canClip ? (clipType()?.ext.toUpperCase() ?? null) : null;
    replay.track(model.replayParts, model.replayChannels);
    replay.onBail = (vel) => bail.replay(model, vel);
    replay.onRewind = () => bail.clear();
    replay.onPose = (time) => model.drapeAgain(time);
    // (a photo or a clip's next frame is read straight after the frame's drawn)
    const stopCapture = addAfterEffect(() => capture.afterRender());
    chase.snap(skater);
    const r: Rig = {
      input,
      skater,
      model,
      bail,
      chase,
      eye,
      space,
      astral,
      sparks,
      replay,
      replayKey: false,
      fx,
      pad: null,
      flyer: null,
      wasBailing: false,
      accumulator: 0,
      pending: { pushPressed: false, bumpOut: 0, resetPressed: false, keyGesture: null },
      openPressed: false,
      look: new DragLook(gl.domElement),
    };
    rig.current = r;
    const key = (e: KeyboardEvent) => {
      if (e.code === "KeyV" && !e.repeat && !controls.typing) r.openPressed = true;
      if (e.code === "KeyH" && !e.repeat && !controls.typing) r.replayKey = true;
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      r.look.dispose();
      replay.stop();
      document.querySelector(".replay")?.remove();
      if (capture.recording) capture.stopClip(false);
      stopCapture();
      scene.remove(space, astral.points, sparks.points);
      astral.dispose();
      sparks.dispose();
      if (touch) document.querySelectorAll(".touch").forEach((el) => el.remove());
      rig.current = null;
    };
    // the input listens on the window for the page's life; built once
  }, [scene, gl, q.tier, q.isTouch]);

  useFrame((state, rawDt) => {
    const r = rig.current;
    if (!r) return;
    const cam = state.camera as PerspectiveCamera;
    const dt = Math.min(rawDt, 1 / 15);
    const t = state.clock.elapsedTime;
    const ui = getUi();
    const { skater, model, flyer } = r;
    const world = getWorld();

    // ---------- input: nothing reaches the rider while reading a panel or typing ----------
    const read = r.input.read();
    const free = !ui.panel && !controls.typing && !ui.chat;
    // the replay: H (or a controller's Start) while riding opens it; while it plays it has the
    // controls and the camera, and the game waits behind it
    if (free && !r.replay.active && (r.replayKey || (read.source === "gamepad" && read.pausePressed)) && r.replay.start()) {
      r.replay.lookFrom(r.eye);
      r.input.touch && (r.input.touch.visible = false);
    }
    r.replayKey = false;
    const replaying = r.replay.active && r.replay.update(read, dt, r.eye);
    let frame = free && !replaying ? read : idleFrame();
    if (ui.panel && (read.pausePressed || read.menuBack)) {
      setUi({ panel: null });
      blip("close");
    }
    r.input.padScheme = flyer ? "xl" : padSchemeOf(getBitboardSettings().padScheme);
    if (r.input.touch) {
      r.input.touch.visible = free && !r.replay.active;
      r.input.touch.flying = !!flyer;
    }
    model.goofy = r.input.stance === "goofy";
    skater.goofy = model.goofy;

    // ---------- the tour: put down on the square just in from a landmark ----------
    if (controls.goto && !replaying) {
      const lm = landmarkById(controls.goto);
      controls.goto = null;
      if (lm) {
        r.flyer = null;
        model.pickUpBoard();
        const a = arrivalFor(lm.ground.x, lm.ground.z);
        skater.respawnAt(new Vector3(a.x, 0, a.z), new Vector3(a.dx, 0, a.dz));
        r.chase.snap(skater);
        blip("enter");
      }
    }

    // ---------- off and on the board: Bitboard's no clip mode ----------
    if (free && !replaying && (frame.boardPressed || (r.flyer && frame.source === "gamepad" && frame.pushPressed))) {
      if (!r.flyer) {
        if (skater.mode !== "bail") {
          r.flyer = new NoClip(world);
          r.flyer.place(skater.pos, skater.vel, skater.forward);
          model.dropBoard();
          blip("open");
        }
      } else {
        const at = r.flyer.pos.clone().add(new Vector3(0, -0.75, 0));
        skater.dropInAt(at, r.flyer.forward.clone(), r.flyer.vel);
        r.flyer = null;
        model.pickUpBoard();
        r.chase.snap(skater);
        blip("close");
      }
      frame = { ...frame, pushPressed: false };
    }

    r.pending = {
      pushPressed: r.pending.pushPressed || frame.pushPressed,
      bumpOut: r.pending.bumpOut || frame.bumpOut,
      resetPressed: r.pending.resetPressed || frame.resetPressed,
      keyGesture: frame.keyGesture ?? r.pending.keyGesture,
    };
    if (r.flyer && r.pending.resetPressed) {
      r.flyer = null;
      model.pickUpBoard();
      skater.respawnSafe();
    }

    // ---------- physics, in Bitboard's even steps ----------
    r.accumulator += replaying ? 0 : dt;
    const steps = Math.ceil(r.accumulator / STEP - 1e-9);
    const h = steps > 0 ? r.accumulator / steps : 0;
    for (let i = 0; i < steps; i++) {
      if (r.flyer) r.flyer.step(walkDirection(frame, r.eye), frame.rise ?? 0, !!frame.grab, h);
      else skater.step({ ...frame, ...r.pending }, h);
      r.pending = { pushPressed: false, bumpOut: 0, resetPressed: false, keyGesture: null };
    }
    r.accumulator = 0;

    // ---------- pose ----------
    // (in the replay, it poses the rider itself)
    if (replaying) {
      // nothing to do here
    } else if (r.flyer) model.updateFloating(r.flyer, dt);
    else model.update(skater, dt);
    if (!replaying) model.stepPunch(dt);
    if (model.droppedBoard.visible) {
      const d = model.droppedBoard.position;
      model.stepDroppedBoard(world.heightAt(d.x, d.z, d.y + 0.5), dt);
    }
    const bailing = !r.flyer && skater.mode === "bail";
    if (replaying) r.bail.update(dt * r.replay.rate, world, r.eye);
    else {
      if (bailing && !r.wasBailing) r.bail.start(model, skater.vel, world);
      if (!bailing && r.wasBailing) r.bail.end(model, world);
      r.bail.apply(model);
      r.bail.update(dt, world, r.eye);
      // the replay keeps the last 20 s of the rider as drawn
      r.replay.record(dt, bailing && !r.wasBailing ? skater.vel : undefined);
      r.wasBailing = bailing;
    }

    // ---------- the camera: Bitboard's chase, carried into the scene ----------
    // flying, the right stick turns you, and so does dragging sideways
    const dragTurn = r.look.update(dt, !!r.flyer && !replaying);
    if (r.flyer && !replaying && (frame.look || dragTurn)) {
      const angle = (frame.look ?? 0) * LOOK_SPEED * dt + dragTurn;
      r.flyer.turn(angle);
      r.chase.turn(angle);
    }
    r.eye.aspect = cam.aspect;
    if (!replaying) r.chase.update(r.flyer ?? skater, dt, !!r.flyer);
    const followed = r.flyer ?? skater;
    toScene(r.eye.position.x, r.eye.position.y, r.eye.position.z, cam.position);
    cam.quaternion.copy(TURN).multiply(r.eye.quaternion);
    // dragged round the rider's chest (the replay has its own camera)
    if (!replaying) {
      const f = followed.pos;
      toScene(f.x, f.y, f.z, focus);
      r.look.apply(cam, focus.setY(focus.y + (r.flyer ? 0 : 1.1 * SCALE)), focus.y - (r.flyer ? 4 : 0.85 * SCALE));
    }
    if (Math.abs(cam.fov - r.eye.fov) > 0.01) {
      cam.fov = r.eye.fov;
      cam.updateProjectionMatrix();
    }
    if (cam.near !== 0.05) {
      cam.near = 0.05;
      cam.updateProjectionMatrix();
    }

    // ---------- the dot rider ----------
    r.astral.update(dt);
    frameAstral(r.astral.material, t, gl.domElement.height, cam.fov);

    // ---------- what the skating does: sparks, rings, the trail, shockwaves, and Bitboard's sounds ----------
    const riding = !r.flyer && !replaying;
    r.fx.update(skater, dt, t, riding);
    r.sparks.frame(t, gl.domElement.height, cam.fov);
    if (skateSound) {
      skateSound.muted = isMuted();
      skateSound.update(skater, dt, riding && !ui.panel);
    }

    // ---------- where you are, for everything that reacts to you ----------
    const p = followed.pos;
    toScene(p.x, p.y, p.z, pilot.pos);
    const v = followed.vel;
    pilot.vel.set(v.z * SCALE, v.y * SCALE, -v.x * SCALE);
    pilot.yaw = sceneYaw(followed.forward.x, followed.forward.z);
    pilot.speed = Math.hypot(v.x, v.y, v.z);
    pilot.flying = !!r.flyer;
    if (ui.flying !== pilot.flying) setUi({ flying: pilot.flying });
    if (tag.current) tag.current.position.copy(pilot.pos);

    // ---------- what are you near? ----------
    if (!replaying) {
      // on a place's pad, that place; otherwise whatever you're within reach of
      // rolling onto a place: a ring of light runs out through the dust, and the drone shifts key
      const pad = r.flyer ? null : plazaIdAt(p.x, p.z);
      if (pad !== r.pad) {
        r.pad = pad;
        const i = pad ? PLACE_IDS.indexOf(pad) : -1;
        if (pad) {
          ripple.pos.copy(pilot.pos);
          ripple.at = t;
          toDisplay(ripple.color.set(themeAt(p.x, p.z).edge), 0.1);
        }
        arrive(i >= 0 ? KEYS[i] : 0, !!pad);
      }
      let near: string | null = plazaIdAt(p.x, p.z);
      if (!near || !landmarkById(near)) {
        near = null;
        let best = Infinity;
        for (const lm of landmarks) {
          if (lm.kind === "project") continue;
          const d = pilot.pos.distanceTo(lm.pos) - lm.reach;
          if (d < 0 && d < best) {
            best = d;
            near = lm.id;
          }
        }
      }
      if (near !== ui.near) {
        if (near) blip("hover");
        setUi({ near });
      }
      if ((r.openPressed || read.settingsPressed) && !ui.panel && near) {
        openPanel(near);
        blip("open");
      }
    }
    r.openPressed = false;

    // the wake runs through your middle, not your feet, and a bit wider on the board, so you part the dust round you
    if (r.flyer) feedWake(pilot.pos, pilot.vel, t, 0);
    else feedWake(wakeAt.copy(pilot.pos).setY(pilot.pos.y + 0.9 * SCALE), pilot.vel, t, 0.45);
    setFlightAudio(pilot.flying ? pilot.speed * SCALE * 1.4 : pilot.speed * SCALE * 0.6, 0);
    sendState(r.flyer ? pilot.pos : toScene(skater.pos.x, skater.pos.y, skater.pos.z, tmp), pilot.yaw, flagsFor(pilot.speed > 0.3, false, !r.flyer));
  });

  // the bubble times itself out; this only says which line is the latest
  const chat = myChat.text ? { text: myChat.text, until: myChat.until } : null;
  return (
    <group ref={tag}>
      {chat && (
        <Html key={chat.until} position={[0, 5, 0]} center distanceFactor={14} zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
          <div className="glass max-w-[16rem] rounded-2xl px-3 py-1.5 text-center text-sm whitespace-normal text-white">{chat.text}</div>
        </Html>
      )}
    </group>
  );
};

export default Ride;
