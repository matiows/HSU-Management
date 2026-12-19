/** Title row at the top of a staff page, with optional actions on the right. */
export function PageHeader({
  title,
  description,
  actions,
  children,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b border-line pb-4">
      <div className="min-w-0 space-y-0.5">
        <h1 className="text-15 font-semibold text-brand">{title}</h1>
        {description && <p className="text-muted">{description}</p>}
        {children}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

/**
 * A labelled settings block: explanation on the left, controls on the right, from 1024px up
 * (below that the explanation goes on top, so the controls keep the full width). `wide` puts the explanation on top and gives the content the full page width (tables).
 */
export function SettingsSection({
  title,
  description,
  wide = false,
  roomy = false,
  children,
}: {
  title: string;
  description?: string;
  wide?: boolean;
  /** A wider panel (32rem instead of 28rem), e.g. for a date and a time on one line. */
  roomy?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      className={`grid gap-x-10 gap-y-3 border-b border-line py-6 last:border-b-0 ${wide ? "" : "lg:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]"}`}
    >
      <div className="space-y-1">
        <h2 className="font-semibold text-brand">{title}</h2>
        {description && <p className="text-12 text-muted">{description}</p>}
      </div>
      <div className={wide ? "min-w-0" : `min-w-0 ${roomy ? "max-w-lg" : "max-w-md"}`}>{children}</div>
    </section>
  );
}

/** Small status label with a coloured dot. `wrap` lets long text break onto a second line. */
export function StatusBadge({
  tone,
  wrap = false,
  children,
}: {
  tone: "success" | "warning" | "danger" | "neutral";
  wrap?: boolean;
  children: React.ReactNode;
}) {
  const dot = { success: "bg-success", warning: "bg-gold-deep", danger: "bg-danger", neutral: "bg-faint" }[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border border-line bg-white px-1.5 text-12 text-brand ${wrap ? "" : "whitespace-nowrap"}`}
    >
      <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${dot}`} />
      {children}
    </span>
  );
}
