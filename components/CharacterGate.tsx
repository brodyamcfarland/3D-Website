import { ReactNode, useEffect, useState } from "react";
import { TbCheck, TbLock, TbPencil, TbSearch, TbUserPlus, TbX } from "react-icons/tb";
import { sendSkin } from "../lib/net";
import { closeCharacterEditor, defaultSkin, getProfile, saveProfile, useEditingCharacter, useProfileStatus } from "../lib/profile";
import {
  AvatarSkin,
  cleanName,
  GARMENT_COLORS,
  NAME_MAX,
  PlayerProfile,
  sanitizeSkin,
  SKIN_TONES,
  unlockedHats,
  unlockedTops,
} from "../lib/profileShared";
import { type EarnedId, getUnlocks, isNewUnlock, markUnlockSeen, useUnlocks } from "../lib/unlocks";
import { useQuality } from "../lib/quality";
import { timeAgo } from "../lib/timeAgo";
import AvatarPreview from "./AvatarPreview";
import { FACE_ITEMS, HAT_ITEMS, LEG_ITEMS, TOP_ITEMS, type WardrobeItem } from "./wardrobeItems";

/**
 * One garment as a tappable sprite. 64px square — the old text chips were `px-2.5 py-1 text-xs`,
 * well under a comfortable touch target.
 */
const ItemCard = <T extends string>({
  item,
  active,
  color,
  tone,
  locked,
  isNew,
  onPick,
}: {
  item: WardrobeItem<T>;
  active: boolean;
  color: string;
  tone: string;
  locked: boolean;
  isNew: boolean;
  onPick: () => void;
}) => (
  <button
    type="button"
    // locked cards are still clickable: the tap is what asks "how do I get this?"
    onClick={onPick}
    title={locked ? item.hint : item.label}
    aria-label={locked ? `${item.label} — ${item.hint ?? "locked"}` : item.label}
    aria-pressed={active}
    aria-disabled={locked}
    // Locked and NEW never co-occur, so they share one banner slot along the top edge and the label
    // keeps the bottom to itself — the ribbon used to sit on top of the item's name. The card is
    // taller than it is wide so a banner plus a two-word name still has room to breathe.
    className={`relative flex h-[4.75rem] w-16 shrink-0 flex-col items-center justify-center overflow-hidden rounded-xl border transition ${
      locked || isNew ? "pb-1.5 pt-3.5" : ""
    } ${
      active
        ? "border-[#4ec2e2] bg-[#4ec2e2]/20"
        : locked
          ? "border-[#d4af37]/40 bg-[#d4af37]/5 hover:bg-[#d4af37]/15"
          : isNew
            ? "border-[#d4af37] bg-[#d4af37]/10 shadow-[0_0_14px_rgba(212,175,55,0.45)]"
            : "border-white/15 hover:bg-white/10"
    }`}
  >
    <span className={`h-8 w-8 shrink-0 ${locked ? "opacity-30" : ""}`}>
      <item.Thumb color={item.fixedColor ? "#9aa3ad" : color} tone={tone} />
    </span>
    <span className={`mt-0.5 max-w-full truncate px-1 text-[9px] leading-tight ${locked ? "text-gray-500" : active ? "text-white" : "text-gray-400"}`}>
      {item.label}
    </span>
    {/* the short version stamped on the item; the full sentence appears under the strip when tapped */}
    {locked && (
      <span className="absolute inset-x-0 top-0 flex items-center justify-center gap-0.5 bg-[#d4af37]/85 py-px text-[8px] font-bold leading-3 tracking-wider text-black">
        <TbLock size={8} className="shrink-0" />
        {item.ribbon ?? "LOCKED"}
      </span>
    )}
    {/* a full-width banner, not a corner dot — the card clips overflow, which cropped the old badge
        to a sliver */}
    {!locked && isNew && (
      <span className="absolute inset-x-0 top-0 animate-pulse bg-[#d4af37] py-px text-[9px] font-extrabold leading-3 tracking-widest text-black">NEW</span>
    )}
  </button>
);

/**
 * The colour row. Identical markup for every slot — a garment with a fixed print just fades the row
 * out instead of replacing it, so picking a colour (or a printed item) never resizes the section and
 * shuffles everything below it out from under your thumb.
 */
const Swatches = ({ value, disabled, disabledLabel, onPick }: { value: string; disabled: boolean; disabledLabel?: string; onPick: (c: string) => void }) => (
  <div className="relative mt-1.5 rounded-xl border border-white/10 bg-white/[0.03] p-1.5">
    <div className={`grid grid-cols-8 gap-1.5 transition-opacity ${disabled ? "pointer-events-none opacity-50" : ""}`}>
      {GARMENT_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`colour ${c}`}
          aria-pressed={!disabled && value === c}
          disabled={disabled}
          onClick={() => onPick(c)}
          className={`h-5 w-5 rounded-full border-2 transition ${
            !disabled && value === c ? "scale-110 border-white" : "border-white/20 hover:border-white/60"
          }`}
          style={{ backgroundColor: c }}
        />
      ))}
    </div>
    {/* the swatches stay put and just fade; this says why they're inert */}
    {disabled && (
      <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <span className="rounded-md bg-black/75 px-2 py-1 text-[10px] font-semibold text-gray-200">{disabledLabel}</span>
      </span>
    )}
  </div>
);

/** A whole slot: the sprite strip plus its colour row. */
const Slot = <T extends string>({
  label,
  items,
  value,
  color,
  tone,
  unlocked,
  newIds,
  onPick,
  onColor,
}: {
  label: string;
  items: WardrobeItem<T>[];
  value: T;
  color: string;
  tone: string;
  unlocked: readonly string[];
  newIds: readonly string[];
  onPick: (id: T) => void;
  onColor: (c: string) => void;
}) => {
  const current = items.find((i) => i.id === value);
  const isLocked = (item: WardrobeItem<T>) => !!item.locked && !unlocked.includes(item.id);
  // Tapping a locked item explains what earns *that* item. Kept out of the way until asked for —
  // the strip would otherwise carry a permanent banner for something you may not care about.
  const [asked, setAsked] = useState<T | null>(null);
  const lockedHint = items.find((i) => i.id === asked && isLocked(i))?.hint;
  return (
    <div className="mb-2.5">
      <p className="mb-1 text-[10px] font-semibold uppercase tracking-widest text-gray-400">{label}</p>
      {/* horizontal strip: swipe on touch, wheel/drag on desktop */}
      <div className="-mx-1 flex snap-x gap-1.5 overflow-x-auto px-1 pb-1">
        {items.map((item) => (
          <ItemCard
            key={item.id}
            item={item}
            active={value === item.id}
            color={color}
            tone={tone}
            locked={isLocked(item)}
            isNew={newIds.includes(item.id)}
            onPick={() => {
              if (isLocked(item)) return setAsked(item.id);
              setAsked(null);
              // wearing it is what retires the NEW badge
              if (newIds.includes(item.id)) markUnlockSeen(item.id as EarnedId);
              onPick(item.id);
            }}
          />
        ))}
      </div>
      {lockedHint && (
        <p className="mt-1 flex items-center justify-center gap-1.5 rounded-lg border border-[#d4af37]/30 bg-[#d4af37]/10 px-2 py-1 text-[10px] font-semibold text-[#d4af37]">
          <TbLock size={11} className="shrink-0" /> {lockedHint}
        </p>
      )}
      <Swatches
        value={color}
        disabled={!!current?.fixedColor}
        disabledLabel={`${current?.label ?? "This"} does not have colors`}
        onPick={onColor}
      />
    </div>
  );
};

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
  // seeded through sanitizeSkin so a fit saved before an item was gated drops the locked pieces
  // instead of wedging every future save into a 403
  const [skin, setSkin] = useState<AvatarSkin>(() => sanitizeSkin(getProfile()?.skin ?? defaultSkin(), getUnlocks()));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [devAccounts, setDevAccounts] = useState<DevAccount[]>([]);
  const unlocks = useUnlocks();
  const set = (patch: Partial<AvatarSkin>) => setSkin((s) => ({ ...s, ...patch }));

  const [faceAsked, setFaceAsked] = useState<string | null>(null);
  const faceHint = FACE_ITEMS.find((i) => i.id === faceAsked && !unlocks[i.id === "cig" ? "cig" : "shades"])?.hint;
  const unlockedHatIds = unlockedHats(unlocks);
  const unlockedTopIds = unlockedTops(unlocks);
  // NEW clears per item as soon as you put it on (see lib/unlocks.ts)
  const newIds = (["weenie", "flame", "robin", "surfgod", "jersey"] as const).filter(isNewUnlock);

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
    // peers only saw the skin from the join packet, so tell the room about the new fit
    sendSkin(skin);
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
            <div className="flex w-full flex-wrap gap-1.5">
              {SKIN_TONES.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`skin tone ${c}`}
                  aria-pressed={skin.tone === c}
                  onClick={() => set({ tone: c })}
                  className={`h-7 w-7 rounded-full border-2 transition ${skin.tone === c ? "scale-110 border-white" : "border-white/20 hover:border-white/60"}`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </Section>

          <Slot
            label="Hat"
            items={HAT_ITEMS}
            value={skin.hat}
            color={skin.hatColor}
            tone={skin.tone}
            unlocked={unlockedHatIds}
            newIds={newIds}
            onPick={(hat) => set({ hat })}
            onColor={(hatColor) => set({ hatColor })}
          />

          {/* face accessories toggle independently, so this strip multi-selects instead of picking one —
              except the two pairs of shades, which are one or the other */}
          <div className="mb-2.5">
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-widest text-gray-400">Face</p>
            <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
              {FACE_ITEMS.map((item) => {
                // the cigarette comes from the "dave yo" button; both pairs of shades from the Hall of Fame
                const need: EarnedId = item.id === "cig" ? "cig" : "shades";
                const locked = !unlocks[need];
                const on = item.id === "shades" ? skin.shades : item.id === "mini" ? !!skin.miniShades : !!skin.cig;
                return (
                  <ItemCard
                    key={item.id}
                    item={item}
                    active={on}
                    color={skin.topColor}
                    tone={skin.tone}
                    locked={locked}
                    isNew={isNewUnlock(need)}
                    onPick={() => {
                      if (locked) return setFaceAsked(item.id);
                      setFaceAsked(null);
                      if (!on) markUnlockSeen(need);
                      // putting one pair of shades on takes the other off — you get one or the other
                      set(
                        item.id === "shades"
                          ? { shades: !skin.shades, miniShades: false }
                          : item.id === "mini"
                            ? { miniShades: !skin.miniShades, shades: false }
                            : { cig: !skin.cig },
                      );
                    }}
                  />
                );
              })}
            </div>
            {faceHint && (
              <p className="mt-1 flex items-center justify-center gap-1.5 rounded-lg border border-[#d4af37]/30 bg-[#d4af37]/10 px-2 py-1 text-[10px] font-semibold text-[#d4af37]">
                <TbLock size={11} className="shrink-0" /> {faceHint}
              </p>
            )}
          </div>

          <Slot
            label="Shirt"
            items={TOP_ITEMS}
            value={skin.top}
            color={skin.topColor}
            tone={skin.tone}
            unlocked={unlockedTopIds}
            newIds={newIds}
            onPick={(top) => set({ top })}
            onColor={(topColor) => set({ topColor })}
          />

          <Slot
            label="Pants"
            items={LEG_ITEMS}
            value={skin.legs}
            color={skin.legsColor}
            tone={skin.tone}
            unlocked={LEG_ITEMS.map((i) => i.id)}
            newIds={newIds}
            onPick={(legs) => set({ legs })}
            onColor={(legsColor) => set({ legsColor })}
          />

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
