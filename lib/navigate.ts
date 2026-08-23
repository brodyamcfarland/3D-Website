import type { NextRouter } from "next/router";

export const isExternal = (href: string) => /^(https?:|mailto:)/.test(href);

export const go = (router: NextRouter, href: string) => {
  if (isExternal(href)) window.location.assign(href);
  else router.push(href);
};
