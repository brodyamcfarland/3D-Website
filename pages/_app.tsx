import "../styles/globals.css";
import type { AppProps } from "next/app";
import Head from "next/head";
import { QualityContext, useDetectQuality } from "../lib/quality";

export default function App({ Component, pageProps }: AppProps) {
  const quality = useDetectQuality();
  return (
    <QualityContext.Provider value={quality}>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#000000" />
        <meta name="description" content="Brody McFarland — walk around a 3D bedroom, complete quests, shoot hoops and browse projects." />
      </Head>
      <Component {...pageProps} />
    </QualityContext.Provider>
  );
}
