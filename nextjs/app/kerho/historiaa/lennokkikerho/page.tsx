// The flag is read per request: the production image is built without it
export const dynamic = "force-dynamic";

import Link from "next/link";
import { notFound } from "next/navigation";
import { isPagesInReviewEnabled } from "@/utilities/features";
import PageHero from "@/components/pageHero";
import ContentSection from "@/components/contentSection";
import modelHistory from "@/data/modelHistory.json";
import { pageMetadata } from "@/utilities/seo";
import { slug } from "@/utilities/slug";

export const metadata = pageMetadata({
  title: "Savonlinnan lennokkitoiminnan historiaa",
  description:
    "Savonlinnan lennokkiharrastuksen vaiheet 1930-luvun poikaporukoista lennokkikerhon kisamatkoihin ja kansalliseen kärkeen 1960-luvulla. Koonnut Ossi Kilpeläinen.",
  path: "/kerho/historiaa/lennokkikerho",
});

export default function Page() {
  // Waiting for the club members' review: hidden in production until then
  if (!isPagesInReviewEnabled()) {
    notFound();
  }

  const { sections, credit } = modelHistory;

  return (
    <div className="min-h-screen flex flex-col w-full">
      <PageHero
        title="Lennokkikerhon historiaa"
        subtitle="Savonlinnan lennokkitoiminta 1930-luvulta 1970-luvun taitteeseen"
        breadcrumbs={["Kerho", "Historiaa", "Lennokkikerho"]}
        backgroundImage="olavinlinna"
        compact={true}
        showScrollIndicator={false}
      />

      <ContentSection variant="dark" containerSize="default">
        <div className="max-w-3xl mx-auto space-y-12">
          <nav aria-label="Sisällys" className="glass rounded-xl border border-sbluel/30 p-6">
            <h2 className="text-lg font-semibold text-swhite mb-3">Sisällys</h2>
            <ol className="grid sm:grid-cols-2 gap-x-6 gap-y-2 list-decimal list-inside text-swhite/85">
              {sections.map((section) => (
                <li key={section.title}>
                  <a href={`#${slug(section.title)}`} className="hover:text-swhite underline-offset-4 hover:underline">
                    {section.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          {sections.map((section) => (
            <section key={section.title} id={slug(section.title)} className="scroll-mt-32">
              <h2 className="text-2xl md:text-3xl font-bold text-swhite mb-4 pb-2 border-b-2 border-sred/60">
                {section.title}
              </h2>
              <div className="space-y-4">
                {section.paragraphs.map((paragraph) => (
                  <p key={paragraph} className="text-swhite/85 leading-relaxed">
                    {paragraph}
                  </p>
                ))}
              </div>
            </section>
          ))}

          <p className="text-sm text-swhite/70">{credit}</p>
          <p>
            <Link href="/kerho/historiaa" className="text-swhite/85 underline underline-offset-4 hover:text-swhite">
              Savonlinnan Lentokerhon historia
            </Link>
          </p>
        </div>
      </ContentSection>
    </div>
  );
}
