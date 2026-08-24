import { ReactNode, useEffect, useState } from "react";
import { TbCheck, TbPencil, TbSearch, TbUserPlus, TbX } from "react-icons/tb";
import { closeCharacterEditor, defaultSkin, getProfile, saveProfile, useEditingCharacter, useProfileStatus } from "../lib/profile";
import { AvatarSkin, cleanName, HAT_COLORS, LEG_COLORS, NAME_MAX, PlayerProfile, SKIN_TONES, TOP_COLORS } from "../lib/profileShared";
import { useQuality } from "../lib/quality";
import { timeAgo } from "../lib/timeAgo";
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

// ---------- dev-only account picker (next dev only — the API 404s in production) ----------
const IS_DEV = process.env.NODE_ENV === "development";
type DevAccount = { clientId: string; profile: PlayerProfile };

/** Adopt an existing account: this device takes over its clientId, then a full reload
 *  so everything keyed off the identity (quests, stats, whiteboard) starts fresh from it. */
const pickDevAccount = (a: DevAccount) => {
  try {
    localStorage.setItem("wb:client", a.clientId);
    localStorage.setItem("wb:profile", JSON.stringify(a.profile));
  } catch {
    /* private mode */
  }
  location.reload();
};

const DevAccountList = ({ accounts, onRenamed }: { accounts: DevAccount[]; onRenamed: (clientId: string, profile: PlayerProfile) => void }) => {
  const [query, setQuery] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const q = query.trim().toLowerCase();
  const shown = q ? accounts.filter((a) => a.profile.name.toLowerCase().includes(q)) : accounts;

  const startEdit = (a: DevAccount) => {
    setEditId(a.clientId);
    setDraft(a.profile.name);
    setErr(null);
  };
  const rename = async (a: DevAccount) => {
    const name = cleanName(draft);
    if (busy) return;
    if (!name) return setErr("that name won't work — try another");
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/dev/profiles", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId: a.clientId, name }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { profile: PlayerProfile };
      onRenamed(a.clientId, data.profile);
      setEditId(null);
    } catch {
      setErr("rename failed");
    }
    setBusy(false);
  };

  return (
    <div className="mb-3 rounded-xl border border-amber-400/30 bg-amber-400/5 p-3">
      <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-amber-300/90">Dev · Pick An Account</p>
      <div className="relative mb-1.5">
        <TbSearch size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
          placeholder="Search names…"
          className="w-full rounded-lg border border-white/10 bg-white/5 py-1.5 pl-7 pr-2.5 text-xs text-white outline-none placeholder:text-gray-500 focus:border-amber-300/50"
        />
      </div>
      <div className="flex max-h-40 flex-col gap-1 overflow-y-auto pr-1">
        {shown.map((a) => (
          <div key={a.clientId} className="flex items-center gap-1">
            {editId === a.clientId ? (
              <>
                <input
                  autoFocus
                  value={draft}
                  maxLength={NAME_MAX}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter") void rename(a);
                    if (e.key === "Escape") setEditId(null);
                  }}
                  className="min-w-0 flex-1 rounded-lg border border-amber-300/50 bg-white/5 px-2.5 py-1.5 text-xs text-white outline-none"
                />
                <button aria-label="Save name" disabled={busy} onClick={() => void rename(a)} className="rounded-lg p-1.5 text-amber-300 hover:bg-white/10 disabled:opacity-40">
                  <TbCheck size={14} />
                </button>
                <button aria-label="Cancel rename" onClick={() => setEditId(null)} className="rounded-lg p-1.5 text-gray-400 hover:bg-white/10">
                  <TbX size={14} />
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => pickDevAccount(a)}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-white/10 px-2.5 py-1.5 text-left text-xs text-gray-200 transition hover:border-amber-300/50 hover:bg-white/10"
                >
                  <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/20" style={{ backgroundColor: a.profile.skin.tone }} />
                  <span className="h-3.5 w-3.5 shrink-0 rounded-sm border border-white/20" style={{ backgroundColor: a.profile.skin.top === "hawaiian" ? "#e0433f" : a.profile.skin.topColor }} />
                  <span className="flex-1 truncate font-medium text-white">{a.profile.name}</span>
                  <span className="shrink-0 text-[9px] text-gray-500">{timeAgo(a.profile.createdAt)}</span>
                </button>
                <button aria-label="Rename" onClick={() => startEdit(a)} className="shrink-0 rounded-lg p-1.5 text-gray-400 transition hover:bg-white/10 hover:text-amber-300">
                  <TbPencil size={14} />
                </button>
              </>
            )}
          </div>
        ))}
        {!shown.length && <p className="py-1 text-center text-[10px] text-gray-500">no accounts match</p>}
      </div>
      {err && <p className="mt-1 text-center text-[10px] text-red-400">{err}</p>}
      <p className="mt-1.5 text-[9px] text-gray-500">pick to play as them · pencil to rename · or make a new character below</p>
    </div>
  );
};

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
  const [devAccounts, setDevAccounts] = useState<DevAccount[]>([]);
  const set = (patch: Partial<AvatarSkin>) => setSkin((s) => ({ ...s, ...patch }));

  // dev only: offer the accounts already in the DB instead of forcing a fresh character
  useEffect(() => {
    if (!IS_DEV || editing) return;
    let alive = true;
    fetch("/api/dev/profiles", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ accounts: DevAccount[] }>) : null))
      .then((d) => {
        if (alive && d?.accounts?.length) setDevAccounts(d.accounts);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [editing]);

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

          {!editing && devAccounts.length > 0 && (
            <DevAccountList
              accounts={devAccounts}
              onRenamed={(clientId, profile) => setDevAccounts((prev) => prev.map((a) => (a.clientId === clientId ? { ...a, profile } : a)))}
            />
          )}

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
            <button className={chip(skin.hat === "chef")} onClick={() => set({ hat: "chef" })}>
              Chef
            </button>
            <button className={chip(skin.hat === "batman")} onClick={() => set({ hat: "batman" })}>
              Batman
            </button>
            <button className={chip(skin.hat === "none")} onClick={() => set({ hat: "none" })}>
              No Hat
            </button>
            {/* the toque and the cowl have their own fixed colours */}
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
            <button className={chip(skin.top === "hoodie")} onClick={() => set({ top: "hoodie" })}>
              Hoodie
            </button>
            <button className={chip(skin.top === "deepv")} onClick={() => set({ top: "deepv" })}>
              Deep V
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
            <button className={chip(skin.legs === "beach")} onClick={() => set({ legs: "beach" })}>
              Beach Boy
            </button>
            <button className={chip(skin.legs === "bikini")} onClick={() => set({ legs: "bikini" })}>
              Bikini
            </button>
            {/* beach-boy shorts wear the hawaiian print, so there's no colour to pick */}
            {skin.legs !== "beach" && <Swatches colors={LEG_COLORS} value={skin.legsColor} onPick={(legsColor) => set({ legsColor })} />}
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
