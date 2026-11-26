import "../styles/globals.css";
import "../styles/bitboard.css";
import "../styles/bitboard-replay.css";
import type { AppProps } from "next/app";
import Head from "next/head";
import { manrope, syne } from "../lib/fonts";
import { QualityContext, useDetectQuality } from "../lib/quality";

export default function App({ Component, pageProps }: AppProps) {
  const quality = useDetectQuality();
  return (
    <QualityContext.Provider value={quality}>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#070708" />
        <meta name="description" content="Brody McFarland — fly through a world of drifting dust and explore his work, with whoever else is here." />
      </Head>
      <div className={`${syne.variable} ${manrope.variable} font-sans`}>
        <Component {...pageProps} />
      </div>
    </QualityContext.Provider>
  );
}
