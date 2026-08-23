import Head from "next/head";
import { ReactNode, useState } from "react";
import { profile } from "../lib/portfolio";
import Hud from "./Hud";
import Scene from "./Scene";

interface Props {
  title: string;
  children: ReactNode;
}

/** Full-screen page = HUD overlay + shared 3D scene with page-specific props inside. */
const Page = ({ title, children }: Props) => {
  const [loading, setLoading] = useState(false);
  return (
    <div className="relative h-dvh w-full select-none overflow-hidden overscroll-none bg-black text-white">
      <Head>
        <title>{`${title} · ${profile.name}`}</title>
      </Head>
      <Hud loading={loading} />
      <Scene setLoading={setLoading}>{children}</Scene>
    </div>
  );
};

export default Page;
