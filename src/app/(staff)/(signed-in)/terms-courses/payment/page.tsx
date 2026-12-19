import { ArrowDown, ArrowUp } from "lucide-react";
import { ActionMessages, MessageSlot } from "@/components/action-messages";
import { NoAccess } from "@/components/no-access";
import { SettingsSection, StatusBadge } from "@/components/page-header";
import { canAccess } from "@/lib/permissions";
import { getSettings, listBankAccounts } from "@/lib/settings";
import { requireStaff } from "@/lib/staff-session";
import { bankActiveAction, moveBankAction } from "../actions";
import { RowAction } from "../row-action";
import { SectionHeader } from "../section-header";
import { BankButton, PaymentNoteForm } from "../settings-forms";

export default async function PaymentPage() {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "termsCourses")) return <NoAccess />;
  const [banks, settings] = await Promise.all([listBankAccounts(), getSettings()]);

  return (
    <div>
      <SectionHeader current="payment" />

      <SettingsSection
        title="Bank accounts"
        description="Students pick one of these when they pay. Turned-off accounts are hidden from students. The fee is set on each term."
      >
        <ActionMessages>
          <div className="space-y-3">
            {banks.length > 0 && (
              <ol className="divide-y divide-line rounded-lg border border-line" aria-label="Bank accounts">
                {banks.map((bank, index) => (
                  <li key={bank.id} data-testid="bank-row" className="flex flex-wrap items-start gap-x-3 gap-y-2 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{bank.bankName}</span>
                        {bank.active ? <StatusBadge tone="success">On</StatusBadge> : <StatusBadge tone="neutral">Off</StatusBadge>}
                      </p>
                      <p className="truncate text-12 text-muted">{bank.accountName}</p>
                      <p className="tabular text-12 text-muted">{bank.accountNumber}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <RowAction action={moveBankAction.bind(null, bank.id, "up")} slot={bank.id} label={`Move ${bank.bankName} up`} disabled={index === 0}>
                        <ArrowUp aria-hidden className="size-3.5" />
                      </RowAction>
                      <RowAction
                        action={moveBankAction.bind(null, bank.id, "down")}
                        slot={bank.id}
                        label={`Move ${bank.bankName} down`}
                        disabled={index === banks.length - 1}
                      >
                        <ArrowDown aria-hidden className="size-3.5" />
                      </RowAction>
                      <BankButton
                        bank={{ id: bank.id, bankName: bank.bankName, accountName: bank.accountName, accountNumber: bank.accountNumber }}
                      />
                      <RowAction
                        action={bankActiveAction.bind(null, bank.id, !bank.active)}
                        slot={bank.id}
                        label={bank.active ? `Turn off ${bank.bankName}` : `Turn on ${bank.bankName}`}
                        className="inline-flex h-7 w-[4.5rem] items-center justify-center rounded-md border border-line bg-white px-2 text-13 font-medium text-brand hover:bg-canvas disabled:opacity-60"
                      >
                        {bank.active ? "Turn off" : "Turn on"}
                      </RowAction>
                    </div>
                    <MessageSlot slot={bank.id} className="w-full" />
                  </li>
                ))}
              </ol>
            )}
            {banks.length === 0 && <p className="text-muted">No bank accounts yet.</p>}
            <BankButton />
          </div>
        </ActionMessages>
      </SettingsSection>

      <SettingsSection
        title="Why we charge"
        description="A short note shown to students with the fee, in both languages. It's the same for every term."
      >
        <PaymentNoteForm
          initial={{ paymentNoteAm: settings.paymentNoteAm ?? "", paymentNoteEn: settings.paymentNoteEn ?? "" }}
        />
      </SettingsSection>
    </div>
  );
}
