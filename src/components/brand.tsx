// Text placeholder until HSU's logo files arrive.
export function BrandMark({ name }: { name: string }) {
  return (
    <span className="rounded bg-brand px-2 py-1 text-sm font-semibold tracking-wide text-brand-foreground">
      {name}
    </span>
  );
}
