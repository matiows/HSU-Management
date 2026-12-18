export function FormPlaceholder({ title, note }: { title: string; note: string }) {
  return (
    <section className="space-y-3">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="text-15 text-muted">{note}</p>
    </section>
  );
}
