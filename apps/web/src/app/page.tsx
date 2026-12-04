import { Navbar } from "../components/Navbar";
import { HeroSection } from "../components/HeroSection";
import { BootStory } from "../components/BootStory";
import { RuntimeWorkbench } from "../components/RuntimeWorkbench";
import { ArchitectureDiagrams } from "../components/ArchitectureDiagrams";
import { RuntimeReality } from "../components/RuntimeReality";
import { FooterClose } from "../components/FooterClose";

export default function HomePage() {
  return (
    <>
      <Navbar />
      <main id="top">
        <HeroSection />
        <BootStory />
        <RuntimeWorkbench />
        <ArchitectureDiagrams />
        <RuntimeReality />
      </main>
      <FooterClose />
    </>
  );
}
