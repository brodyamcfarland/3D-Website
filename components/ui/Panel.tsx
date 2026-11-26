import type { ReactNode } from "react";
import {
  TbArrowLeft,
  TbArrowRight,
  TbArrowUpRight,
  TbBrandGithub,
  TbBrandLinkedin,
  TbBrandX,
  TbFileText,
  TbLock,
  TbMail,
  TbMapPin,
  TbPhone,
  TbX,
} from "react-icons/tb";
import { blip } from "../../lib/audio";
import { EMAIL_HREF, PORTFOLIO_URL, profile, projects, projectsIntro, RESUME_URL, skills, socials, type Project } from "../../lib/portfolio";
import { closePanel, flyTo, landmarkById, setUi, useUi } from "../../lib/world";

const SOCIAL_ICON: Record<string, ReactNode> = {
  github: <TbBrandGithub size={18} />,
  linkedin: <TbBrandLinkedin size={18} />,
  x: <TbBrandX size={18} />,
};

const Shell = ({ eyebrow, children, wide }: { eyebrow: string; children: ReactNode; wide?: boolean }) => (
  <div className="pointer-events-none absolute inset-0 z-30 flex items-end justify-center md:items-center md:justify-end md:pr-8">
    <div className="absolute inset-0 bg-gradient-to-t from-ink/80 via-ink/20 to-transparent md:bg-gradient-to-l md:from-ink/70 md:via-ink/10" />
    <section
      className={`glass anim-rise pointer-events-auto relative flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-b-none md:max-h-[86dvh] md:rounded-b-2xl ${wide ? "md:w-[560px]" : "md:w-[440px]"}`}
    >
      <header className="flex items-center justify-between border-b border-white/5 px-5 py-3">
        <p className="eyebrow">{eyebrow}</p>
        <button
          className="flex items-center gap-2 text-gray-500 transition-colors hover:text-white"
          onClick={() => {
            closePanel();
            blip("close");
          }}
          aria-label="Close"
        >
          <span className="kbd hidden md:inline-flex">Esc</span>
          <TbX size={18} />
        </button>
      </header>
      <div className="overflow-y-auto pb-[env(safe-area-inset-bottom)]">{children}</div>
    </section>
  </div>
);

const Stat = ({ value, label }: { value: string; label: string }) => (
  <div className="flex items-baseline gap-2">
    <span className="font-display text-xl font-bold text-white tabular-nums">{value}</span>
    <span className="text-[11px] text-gray-500">{label}</span>
  </div>
);

const ProjectBody = ({ p }: { p: Project }) => {
  const i = projects.indexOf(p);
  const prev = projects[(i + projects.length - 1) % projects.length];
  const next = projects[(i + 1) % projects.length];
  return (
    <>
      <div className="relative h-48 overflow-hidden bg-black md:h-60">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={p.image} alt="" className="h-full w-full object-cover object-top opacity-90" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#101114] via-transparent to-transparent" />
      </div>
      <div className="p-5 md:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 className="font-display text-2xl font-bold tracking-tight text-white">{p.title}</h2>
          <span className="text-[11px] text-gray-500 tabular-nums">
            {p.from} — {p.to}
          </span>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-gray-400">{p.blurb}</p>
        <div className="mt-4 flex flex-wrap gap-1.5">
          {p.stack.map((s) => (
            <span key={s} className="chip">
              {s}
            </span>
          ))}
        </div>
        <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 rounded-xl border border-white/5 bg-black/30 p-3.5">
          <Stat value={p.commits} label="commits by me" />
          <Stat value={p.activeDays} label="active days" />
          {p.teamTotal && <Stat value={p.teamTotal} label="team total" />}
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-white/5 pt-4">
          {p.links.map((l, k) => (
            <a key={l.href} href={l.href} target="_blank" rel="noreferrer" className={k === 0 ? "btn-primary" : "btn-ghost"}>
              {l.label} <TbArrowUpRight size={14} />
            </a>
          ))}
          {p.private && (
            <span className="flex items-center gap-1.5 text-[11px] text-gray-500">
              <TbLock size={12} /> Private repo
            </span>
          )}
        </div>
        <div className="mt-4 flex items-center justify-between gap-2">
          <button
            className="flex items-center gap-1.5 text-xs text-gray-400 transition-colors hover:text-white"
            onClick={() => {
              flyTo(prev.id);
              blip("hover");
            }}
          >
            <TbArrowLeft size={14} /> {prev.title}
          </button>
          <button
            className="flex items-center gap-1.5 text-xs text-gray-400 transition-colors hover:text-white"
            onClick={() => {
              flyTo(next.id);
              blip("hover");
            }}
          >
            {next.title} <TbArrowRight size={14} />
          </button>
        </div>
      </div>
    </>
  );
};

const AboutBody = () => (
  <div className="p-5 md:p-6">
    <div className="flex items-center gap-4">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/world/hero.png" alt="" className="size-16 rounded-full border border-white/10 bg-white object-cover" />
      <div>
        <h2 className="font-display text-2xl font-bold tracking-tight text-white">{profile.name}</h2>
        <p className="eyebrow mt-1">
          {profile.title} · {profile.location}
        </p>
      </div>
    </div>
    <p className="mt-4 text-sm leading-relaxed text-gray-400">{projectsIntro}</p>
    <p className="mt-3 text-sm leading-relaxed text-gray-400">
      This world is the same idea as the 2-D site&apos;s background — a field of drifting silver dust — built out into three dimensions: a starry plaza you
      skate, with a corner of ledges, rails and stairs for every project, painted in that project&apos;s own colours. F gets you off the board to fly across.
    </p>
    <div className="mt-5 flex flex-wrap items-center gap-2">
      <button
        className="btn-primary"
        onClick={() => {
          flyTo(projects[0].id);
          blip("open");
        }}
      >
        Start the tour <TbArrowRight size={14} />
      </button>
      <a className="btn-ghost" href={RESUME_URL} target="_blank" rel="noreferrer">
        <TbFileText size={14} /> Resume
      </a>
      {socials.map((s) => (
        <a key={s.id} className="icon-btn" href={s.href} target="_blank" rel="noreferrer" aria-label={s.label}>
          {SOCIAL_ICON[s.id]}
        </a>
      ))}
    </div>
  </div>
);

const SkillsBody = () => (
  <div className="p-5 md:p-6">
    <h2 className="font-display text-2xl font-bold tracking-tight text-white">The toolkit</h2>
    <p className="mt-2 text-sm leading-relaxed text-gray-400">What I reach for, front to back — the constellation outside, by name.</p>
    <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
      {skills.map((s, i) => (
        <div
          key={s.id}
          className="anim-rise flex items-center gap-2.5 rounded-xl border border-white/5 bg-white/[0.03] px-2.5 py-2 transition-colors duration-300 hover:border-accent/30"
          style={{ animationDelay: `${i * 25}ms` }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={s.texture} alt="" className="size-6 rounded-full" />
          <span className="truncate text-[13px] text-gray-200">{s.label}</span>
        </div>
      ))}
    </div>
  </div>
);

const Row = ({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) => (
  <div className="flex items-center gap-4">
    <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-accent">{icon}</span>
    <div className="min-w-0">
      <p className="text-[10px] tracking-[0.25em] text-gray-500 uppercase">{label}</p>
      {children}
    </div>
  </div>
);

const ContactBody = () => (
  <div className="p-5 md:p-6">
    <h2 className="font-display text-3xl font-bold tracking-tight text-white">Let&apos;s build something.</h2>
    <p className="mt-2 text-sm leading-relaxed text-gray-400">{profile.blurb}</p>
    <div className="mt-6 flex flex-col gap-4">
      <Row icon={<TbMail size={18} />} label="Email">
        <a href={EMAIL_HREF} className="block truncate text-sm text-gray-200 transition-colors hover:text-accent">
          {profile.email}
        </a>
      </Row>
      <Row icon={<TbPhone size={18} />} label="Phone">
        <a href={profile.phoneHref} className="block truncate text-sm text-gray-200 transition-colors hover:text-accent">
          {profile.phone}
        </a>
      </Row>
      <Row icon={<TbMapPin size={18} />} label="Location">
        <p className="text-sm text-gray-200">{profile.location}</p>
      </Row>
    </div>
    <div className="mt-6 flex flex-wrap items-center gap-2">
      <a className="btn-primary" href={EMAIL_HREF}>
        Send an email <TbArrowUpRight size={14} />
      </a>
      {socials.map((s) => (
        <a key={s.id} className="icon-btn" href={s.href} target="_blank" rel="noreferrer" aria-label={s.label}>
          {SOCIAL_ICON[s.id]}
        </a>
      ))}
    </div>
  </div>
);

const ExitBody = () => (
  <div className="p-5 md:p-6">
    <h2 className="font-display text-2xl font-bold tracking-tight text-white">Back to flat land?</h2>
    <p className="mt-2 text-sm leading-relaxed text-gray-400">The 2-D site has everything here in a quicker read, plus a contact form.</p>
    <div className="mt-5 flex flex-wrap gap-2">
      <a className="btn-primary" href={PORTFOLIO_URL}>
        Open the 2-D site <TbArrowUpRight size={14} />
      </a>
      <button
        className="btn-ghost"
        onClick={() => {
          setUi({ panel: null });
          blip("close");
        }}
      >
        Keep skating
      </button>
    </div>
  </div>
);

/** Whatever landmark you opened, as a card in the site's own style. */
const Panel = () => {
  const { panel } = useUi();
  if (!panel) return null;
  const lm = landmarkById(panel);
  if (!lm) return null;

  switch (lm.kind) {
    case "project": {
      const p = projects.find((x) => x.id === lm.id)!;
      return (
        <Shell key={p.id} eyebrow="Project" wide>
          <ProjectBody p={p} />
        </Shell>
      );
    }
    case "hero":
      return (
        <Shell eyebrow="About">
          <AboutBody />
        </Shell>
      );
    case "skills":
      return (
        <Shell eyebrow="Skills" wide>
          <SkillsBody />
        </Shell>
      );
    case "contact":
      return (
        <Shell eyebrow="Contact">
          <ContactBody />
        </Shell>
      );
    case "exit":
      return (
        <Shell eyebrow="Exit">
          <ExitBody />
        </Shell>
      );
  }
};

export default Panel;
