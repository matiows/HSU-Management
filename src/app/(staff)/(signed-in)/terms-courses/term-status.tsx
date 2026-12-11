import { StatusBadge } from "@/components/page-header";
import { describeWindow, type WindowState } from "@/lib/catalog-rules";

export function TermStatus({ state, wrap = false }: { state: WindowState; wrap?: boolean }) {
  const tone = state.state === "open" ? "success" : state.state === "scheduled" ? "warning" : "neutral";
  return (
    <span data-testid="term-status">
      <StatusBadge tone={tone} wrap={wrap}>
        {describeWindow(state)}
      </StatusBadge>
    </span>
  );
}
