import { ReactNode, useState } from "react";
import { TbUserPlus, TbX } from "react-icons/tb";
import { closeCharacterEditor, defaultSkin, getProfile, saveProfile, useEditingCharacter, useProfileStatus } from "../lib/profile";
import { AvatarSkin, cleanName, HAT_COLORS, LEG_COLORS, NAME_MAX, SKIN_TONES, TOP_COLORS } from "../lib/profileShared";
import { useQuality } from "../lib/quality";
import AvatarPreview from "./AvatarPreview";

const chip = (active: boolean) =>
  `rounded-xl border px-2.5 py-1 text-xs transition ${active ? "border-[#4ec2e2] bg-[#4ec2e2]/20 text-white" : "border-white/15 text-gray-300 hover:bg-white/10"}`;

/** Color picks always sit on their own row beneath the style buttons. */
const Swatches = ({ colors, value, onPick }: { colors: readonly string[]; value: string; onPick: (c: string) => void }) => (
  <div className="flex w-full flex-wrap gap-1.5 pt-1">
    {colors.map((c) => (
      <button
        key={c}
        aria-label="color"
        onClick={() => onPick(c)}
        className={`h-6 w-6 rounded-full border-2 transition ${value === c ? "scale-110 border-white" : "border-white/20 hover:border-white/60"}`}
        style={{ backgroundColor: c }}
      />
    ))}
  </div>
);

const Section = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="mb-2.5">
    <p className="mb-1 text-[10px] font-semibold uppercase tracking-widest text-gray-400">{label}</p>
    <div className="flex flex-wrap items-center gap-1.5">{children}</div>
  </div>
);

/** Pre-game screen: first visit builds a character (name + outfit), then you play.
 *  Identity is the per-device UUID — no signup. Reopens from the closet wardrobe to re-dress. */
const CharacterGate = () => {
  const status = useProfileStatus();
  const editing = useEditingCharacter();
  const { isTouch } = useQuality();
  const [name, setName] = useState(() => getProfile()?.name ?? "");
  const [skin, setSkin] = useState<AvatarSkin>(() => getProfile()?.skin ?? defaultSkin());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<AvatarSkin>) => setSkin((s) => ({ ...s, ...patch }));

  const valid = cleanName(name) !== null;

  const start = async () => {
    if (!valid || saving) return;
    setSaving(true);
    setError(null);
    const err = await saveProfile(cleanName(name)!, skin);
    setSaving(false);
    if (err) return setError(err);
    closeCharacterEditor();
    if (!isTouch) document.querySelector("canvas")?.requestPointerLock?.();
  };

  return (
    <div className="pointer-events-auto absolute inset-0 z-40 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      {status === "loading" ? (
        <p className="animate-pulse text-xs uppercase tracking-widest text-[#4ec2e2]">Loading Your Character…</p>
      ) : (
        <div className="max-h-[94dvh] w-full max-w-sm overflow-y-auto rounded-2xl border border-white/10 bg-black/70 p-5 shadow-lg shadow-black/40 backdrop-blur-md">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-semibold tracking-wide text-white">
              <TbUserPlus className="text-[#4ec2e2]" /> {editing ? "Edit Your Character" : "Create Your Character"}
            </h2>
            {editing && status === "ready" && (
              <button aria-label="Cancel" onClick={() => closeCharacterEditor()} className="rounded-xl p-1.5 text-gray-300 hover:bg-white/10">
                <TbX size={18} />
              </button>
            )}
          </div>
          <p className="mb-1 mt-0.5 text-xs text-gray-400">{editing ? "Change your name or outfit anytime from the wardrobe." : "This is you in the room — pick a name and an outfit."}</p>

          <div className="py-2">
            <AvatarPreview skin={skin} />
          </div>
          <p className="mb-2 text-center text-[10px] text-gray-500">Drag the Character to Spin</p>

          <Section label="Name">
            <input
              autoFocus={!isTouch}
              value={name}
              maxLength={NAME_MAX}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") void start();
              }}
              placeholder="Your Name"
              className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-center text-white outline-none placeholder:text-gray-500 focus:border-[#4ec2e2]/60"
            />
          </Section>

          <Section label="Skin Tone">
            <Swatches colors={SKIN_TONES} value={skin.tone} onPick={(tone) => set({ tone })} />
          </Section>

          <Section label="Hat">
            <button className={chip(skin.hat === "beanie")} onClick={() => set({ hat: "beanie" })}>
              Beanie
            </button>
            <button className={chip(skin.hat === "none")} onClick={() => set({ hat: "none" })}>
              No Hat
            </button>
            {skin.hat === "beanie" && <Swatches colors={HAT_COLORS} value={skin.hatColor} onPick={(hatColor) => set({ hatColor })} />}
          </Section>

          <Section label="Face">
            <button className={chip(skin.shades)} onClick={() => set({ shades: !skin.shades })}>
              Meme Shades {skin.shades ? "On" : "Off"}
            </button>
          </Section>

          <Section label="Shirt">
            <button className={chip(skin.top === "tee")} onClick={() => set({ top: "tee" })}>
              Tee
            </button>
            <button className={chip(skin.top === "hawaiian")} onClick={() => set({ top: "hawaiian" })}>
              Hawaiian
            </button>
            <button className={chip(skin.top === "bikini")} onClick={() => set({ top: "bikini" })}>
              Bikini
            </button>
            {skin.top !== "hawaiian" && <Swatches colors={TOP_COLORS} value={skin.topColor} onPick={(topColor) => set({ topColor })} />}
          </Section>

          <Section label="Pants">
            <button className={chip(skin.legs === "pants")} onClick={() => set({ legs: "pants" })}>
              Pants
            </button>
            <button className={chip(skin.legs === "shorts")} onClick={() => set({ legs: "shorts" })}>
              Short Shorts
            </button>
            <button className={chip(skin.legs === "baggy")} onClick={() => set({ legs: "baggy" })}>
              Big Boys
            </button>
            <button className={chip(skin.legs === "bikini")} onClick={() => set({ legs: "bikini" })}>
              Bikini
            </button>
            <Swatches colors={LEG_COLORS} value={skin.legsColor} onPick={(legsColor) => set({ legsColor })} />
          </Section>

          {error && <p className="mb-1 mt-2 text-center text-xs text-red-400">{error}</p>}
          <button
            onClick={() => void start()}
            disabled={!valid || saving}
            className="mt-2 w-full rounded-xl border border-[#4ec2e2]/60 bg-[#4ec2e2]/20 py-2.5 font-semibold tracking-wide text-white transition enabled:hover:bg-[#4ec2e2]/40 disabled:opacity-40"
          >
            {saving ? "Saving…" : editing ? "Save Changes" : "Create & Play"}
          </button>
          {!editing && <p className="mt-2 text-center text-[10px] text-gray-500">2–16 letters, numbers or spaces · one character per device · no signup</p>}
        </div>
      )}
    </div>
  );
};

export default CharacterGate;
