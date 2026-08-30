import Page from "../components/Page";

/**
 * The whole site is one route. Rooms are React subtrees swapped inside a Canvas that never
 * unmounts (lib/rooms.ts), not pages — so a doorway costs a fade rather than a reload, and the
 * renderer, the audio and the multiplayer socket all survive the trip. ?room= deep-links into one.
 */
const Home = () => <Page />;

export default Home;
