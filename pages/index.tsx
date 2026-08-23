import { LAPTOP_SPOT } from "../components/Desk";
import Door from "../components/Door";
import Laptop from "../components/Laptop";
import Page from "../components/Page";
import Phone from "../components/Phone";

const Home = () => (
  <Page title="Home">
    <Laptop name="laptop" position={LAPTOP_SPOT} scale={0.7} onDesk rotationY={-0.35} />
    <Phone />
    <Door name="portfolio_door" />
  </Page>
);

export default Home;
