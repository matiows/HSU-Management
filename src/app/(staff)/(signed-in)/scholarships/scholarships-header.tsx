import { TabbedHeader } from "@/components/page-header";
import { countToReview } from "@/lib/scholarships";

/** "Scholarship review" title with its tabs, and how many applications and claims wait. */
export async function ScholarshipsHeader({ current }: { current: "review" | "reviewed" }) {
  return (
    <TabbedHeader
      title="Scholarship review"
      description="Applications for a scholarship, and students who say they already have one."
      tabs={[
        { key: "review", label: "To review", href: "/scholarships", count: await countToReview() },
        { key: "reviewed", label: "Reviewed", href: "/scholarships/reviewed" },
      ]}
      current={current}
    />
  );
}
