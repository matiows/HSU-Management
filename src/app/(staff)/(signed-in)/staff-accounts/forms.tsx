"use client";

import type { StaffRole } from "@prisma/client";
import { Plus } from "lucide-react";
import { useActionState, useRef, useState } from "react";
import {
  ConfirmSubmit,
  Dialog,
  Field,
  FormActions,
  SubmitButton,
  TemporaryPassword,
  buttonClass,
  inputClass,
  useSuccessUntilChange,
} from "@/components/form-parts";
import { changeActive, createStaff, resetPassword, updateStaff } from "./actions";

type RoleOption = { value: StaffRole; label: string };

/** "New account" button that opens the create form in a dialog. */
export function NewAccountButton({ roles }: { roles: RoleOption[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  // A new key after closing gives the next account a blank form.
  const [round, setRound] = useState(0);
  return (
    <div>
      <button type="button" onClick={() => dialog.current?.showModal()} className={buttonClass("primary")}>
        <Plus aria-hidden className="size-3.5" strokeWidth={2.5} />
        New account
      </button>
      <Dialog dialogRef={dialog} title="New staff account" width="max-w-md" onClose={() => setRound((n) => n + 1)}>
        <CreateStaffForm key={round} roles={roles} onDone={() => dialog.current?.close()} />
      </Dialog>
    </div>
  );
}

function CreateStaffForm({ roles, onDone }: { roles: RoleOption[]; onDone: () => void }) {
  const [state, action] = useActionState(createStaff, undefined);
  if (state?.created) {
    return (
      <div className="space-y-3">
        <TemporaryPassword
          intro={`Account created for ${state.created.name}. Give them this temporary password:`}
          password={state.created.temporaryPassword}
        />
        <div className="flex justify-end">
          <button type="button" onClick={onDone} className={buttonClass("secondary")}>
            Done
          </button>
        </div>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-3">
      <p className="text-muted">They&apos;ll get a temporary password and choose their own when they first sign in.</p>
      <Field label="Name">
        <input name="name" required defaultValue={state?.values?.name} className={inputClass} />
      </Field>
      <Field label="Email">
        <input name="email" type="email" required defaultValue={state?.values?.email} className={inputClass} />
      </Field>
      <Field label="Role">
        <select name="role" required defaultValue={state?.values?.role ?? ""} className={inputClass}>
          <option value="" disabled>
            Choose…
          </option>
          {roles.map((role) => (
            <option key={role.value} value={role.value}>
              {role.label}
            </option>
          ))}
        </select>
      </Field>
      <FormActions error={state?.error} className="pt-1">
        <button type="button" onClick={onDone} className={buttonClass("secondary")}>
          Cancel
        </button>
        <SubmitButton pendingText="Creating…">Create account</SubmitButton>
      </FormActions>
    </form>
  );
}

export function EditStaffForm({
  staffId,
  initial,
  roles,
  isSelf,
}: {
  staffId: string;
  initial: { name: string; email: string; role: StaffRole };
  roles: RoleOption[];
  isSelf: boolean;
}) {
  const [state, action] = useActionState(updateStaff.bind(null, staffId), undefined);
  const values = state?.values ?? initial;
  const { success, onChange } = useSuccessUntilChange(state);
  return (
    <form action={action} onChange={onChange} className="space-y-3">
      <Field label="Name">
        <input name="name" required defaultValue={values.name} className={inputClass} />
      </Field>
      <Field label="Email" hint="They sign in with this address.">
        <input name="email" type="email" required defaultValue={values.email} className={inputClass} />
      </Field>
      <Field label="Role" hint={isSelf ? "You can't change your own role. Ask another Super Admin." : undefined}>
        {isSelf && <input type="hidden" name="role" value={initial.role} />}
        <select name="role" defaultValue={values.role} disabled={isSelf} className={inputClass}>
          {roles.map((role) => (
            <option key={role.value} value={role.value}>
              {role.label}
            </option>
          ))}
        </select>
      </Field>
      <FormActions error={state?.error} success={success} className="pt-1">
        <SubmitButton pendingText="Saving…">Save changes</SubmitButton>
      </FormActions>
    </form>
  );
}

export function ActiveSwitch({ staffId, name, active }: { staffId: string; name: string; active: boolean }) {
  const [state, action] = useActionState(changeActive.bind(null, staffId, !active), undefined);
  return (
    <form action={action}>
      <FormActions error={state?.error} success={state?.message}>
        {active ? (
          <ConfirmSubmit
            variant="danger"
            title={`Deactivate ${name}?`}
            body="They'll be signed out and can't sign in until a Super Admin reactivates the account. Their history is kept."
            confirmText="Deactivate"
          >
            Deactivate account
          </ConfirmSubmit>
        ) : (
          <SubmitButton variant="secondary" pendingText="Saving…">
            Reactivate account
          </SubmitButton>
        )}
      </FormActions>
    </form>
  );
}

export function ResetPasswordForm({ staffId, name }: { staffId: string; name: string }) {
  const [state, action] = useActionState(resetPassword.bind(null, staffId), undefined);
  return (
    <form action={action} className="space-y-3">
      <FormActions error={state?.error}>
        <ConfirmSubmit
          title={`Reset ${name}'s password?`}
          body="Their current password stops working right away and they're signed out everywhere. You'll get a new temporary password to give them."
          confirmText="Reset"
        >
          Reset password
        </ConfirmSubmit>
      </FormActions>
      {state?.temporaryPassword && (
        <TemporaryPassword
          intro={`New temporary password for ${name}. Their old password no longer works.`}
          password={state.temporaryPassword}
        />
      )}
    </form>
  );
}
