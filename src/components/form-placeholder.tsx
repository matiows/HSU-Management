import { Message } from "@/components/form-parts";

export function FormPlaceholder({ title, note }: { title: string; note: string }) {
  return (
    <section className="space-y-3">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <Message type="info" size="student">
        {note}
      </Message>
    </section>
  );
}
