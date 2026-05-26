import { Nav } from "@/components/Nav";
import { Hero } from "@/components/Hero";
import { EMGWaveform } from "@/components/EMGWaveform";
import { ClassificationDemo } from "@/components/ClassificationDemo";
import { UseCases } from "@/components/UseCases";
import { MetricsBar } from "@/components/MetricsBar";
import { FeatureGrid } from "@/components/FeatureGrid";
import { ArchDiagram } from "@/components/ArchDiagram";
import { MarketSection } from "@/components/MarketSection";
import { OurStory } from "@/components/OurStory";
import { TeamSection } from "@/components/TeamSection";
import { FAQSection } from "@/components/FAQSection";
import { WaitlistSection } from "@/components/WaitlistSection";
import { CTASection } from "@/components/CTASection";
import { Footer } from "@/components/Footer";

export default function HomePage() {
  return (
    <>
      <Nav />
      <main>
        <Hero />
        <EMGWaveform />
        <ClassificationDemo />
        <UseCases />
        <MetricsBar />
        <FeatureGrid />
        <ArchDiagram />
        <MarketSection />
        <OurStory />
        <TeamSection />
        <FAQSection />
        <WaitlistSection />
        <CTASection />
      </main>
      <Footer />
    </>
  );
}
