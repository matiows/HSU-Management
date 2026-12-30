import { TabbedHeader } from "@/components/page-header";
import { countCoveredToTell, countToReview } from "@/lib/scholarships";

/** "Scholarship review" title with its tabs: how many applications and claims wait, and how many students weren't told yet. */
export async function ScholarshipsHeader({ current }: { current: "review" | "covered" | "reviewed" }) {
  const [toReview, toTell] = await Promise.all([countToReview(), countCoveredToTell()]);
  return (
    <TabbedHeader
      title="Scholarship review"
      description="Applications for a scholarship, and students who say they already have one."
      tabs={[
        { key: "review", label: "To review", href: "/scholarships", count: toReview },
        { key: "covered", label: "Covered automatically", href: "/scholarships/covered", count: toTell },
        { key: "reviewed", label: "Reviewed", href: "/scholarships/reviewed" },
      ]}
      current={current}
    />
  );
}
