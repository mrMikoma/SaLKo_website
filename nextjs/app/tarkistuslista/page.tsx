import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ChecklistApp from "@/components/checklist/ChecklistApp";
import ohCon from "@/data/checklists/oh-con.json";
import type { Checklist } from "@/utilities/checklist";
import { isPagesInReviewEnabled } from "@/utilities/features";

// Not in search results: a draft of a flight-safety document
export const metadata: Metadata = {
  title: "Tarkistuslista OH-CON",
  description: "C172N OH-CON tarkistuslistat normaaleihin ja hätätilanteisiin, myös ilman verkkoyhteyttä.",
  manifest: "/checklist.webmanifest",
  robots: { index: false, follow: false },
};

export default function Page() {
  // A draft the club hasn't approved: hidden in production until then
  if (!isPagesInReviewEnabled()) {
    notFound();
  }

  return <ChecklistApp checklist={ohCon as unknown as Checklist} />;
}
