import { useState } from "react";
import { TbBrandGmail, TbBrandYahoo, TbCheck, TbCopy, TbMail, TbMailOpened, TbX } from "react-icons/tb";
import { EMAIL_HREF, profile } from "../lib/portfolio";

const SUBJECT = encodeURIComponent("Hello from your 3D portfolio");

const METHODS = [
  { label: "Gmail", icon: TbBrandGmail, href: `https://mail.google.com/mail/?view=cm&fs=1&to=${profile.email}&su=${SUBJECT}` },
  { label: "Outlook", icon: TbMailOpened, href: `https://outlook.live.com/mail/0/deeplink/compose?to=${profile.email}&subject=${SUBJECT}` },
  { label: "Yahoo", icon: TbBrandYahoo, href: `https://compose.mail.yahoo.com/?to=${profile.email}&subject=${SUBJECT}` },
  { label: "Mail App", icon: TbMail, href: EMAIL_HREF },
];

/** Opened by using the phone: pick how you want to email — webmail compose links or the
 *  device's mail app, whatever the visitor actually uses on desktop or phone. */
const EmailPanel = ({ onClose }: { onClose: () => void }) => {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    try {
      void navigator.clipboard.writeText(profile.email);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked — the address is visible to copy by hand */
    }
  };
  return (
    <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-black/40 p-3 backdrop-blur-[2px]" onClick={onClose}>
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-black/70 shadow-lg shadow-black/40 backdrop-blur-md" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
          <h2 className="flex items-center gap-2 text-lg font-semibold tracking-wide text-white">
            <TbMail className="text-[#4ec2e2]" /> Send Brody an Email
          </h2>
          <button onClick={onClose} className="flex items-center gap-1 rounded-xl px-3 py-2 text-sm text-gray-200 hover:bg-white/10">
            <TbX size={18} /> Close
            <kbd className="ml-1 hidden rounded border border-white/20 bg-white/10 px-1.5 text-xs md:inline">E</kbd>
          </button>
        </div>
        <div className="p-4">
          <p className="mb-3 text-center text-sm text-gray-300">{profile.email}</p>
          <div className="grid grid-cols-2 gap-2">
            {METHODS.map((m) => (
              <a
                key={m.label}
                href={m.href}
                target={m.href.startsWith("http") ? "_blank" : undefined}
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-sm text-gray-100 transition hover:bg-[#4ec2e2]/20"
              >
                <m.icon size={18} className="text-[#4ec2e2]" /> {m.label}
              </a>
            ))}
          </div>
          <button
            onClick={copy}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-sm text-gray-100 transition hover:bg-white/10"
          >
            {copied ? <TbCheck size={18} className="text-[#2bd47d]" /> : <TbCopy size={18} className="text-[#4ec2e2]" />}
            {copied ? "Copied!" : "Copy Address"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default EmailPanel;
