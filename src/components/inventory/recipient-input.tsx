"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { IconUser, IconUserCheck, IconX } from "@tabler/icons-react";
import type { FieldPath, FieldValues } from "react-hook-form";
import { api } from "~/trpc/react";
import { Input } from "~/components/ui/input";
import { FormControl, FormField } from "~/components/ui/form";
import { type BaseFieldProps, FieldRow } from "~/components/forms/field-row";
import { useDebounced } from "~/hooks/use-debounced";
import { VARCHAR_MAX } from "~/lib/validators/limits";
import { cn } from "~/lib/utils";

/**
 * Recipient of a withdrawal: a stocca user (`userId`) or free text. `name`
 * is what the input shows; for a user it is their display name.
 */
export type RecipientValue = { userId: number | null; name: string };

export const EMPTY_RECIPIENT: RecipientValue = { userId: null, name: "" };

/** The booking fields of a recipient value. */
export function recipientPayload(value: RecipientValue | null | undefined) {
  if (!value) return { recipientUserId: null, recipientName: null };
  const name = value.name.trim();
  return {
    recipientUserId: value.userId,
    recipientName: value.userId === null && name ? name : null,
  };
}

type Option =
  | { kind: "user"; id: number; label: string; detail: string }
  | { kind: "name"; label: string };

/**
 * Combobox for the recipient: suggests users and names used before, and
 * keeps whatever is typed as free text when nothing is picked.
 */
export function RecipientInput({
  value,
  onChange,
  id,
  className,
  "aria-label": ariaLabel,
}: {
  value: RecipientValue;
  onChange: (value: RecipientValue) => void;
  id?: string;
  className?: string;
  "aria-label"?: string;
}) {
  const t = useTranslations("inventory.recipient");
  const baseId = React.useId();
  const inputId = id ?? `${baseId}-input`;
  const listboxId = `${baseId}-listbox`;
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(-1);

  const query = useDebounced(value.userId === null ? value.name.trim() : "");
  const { data } = api.booking.recipients.useQuery(
    { query },
    { enabled: open && query.length >= 1, staleTime: 30_000 },
  );

  const options: Option[] = React.useMemo(() => {
    if (!data || value.userId !== null) return [];
    const users: Option[] = data.users.map((user) => ({
      kind: "user",
      id: user.id,
      label: user.displayName ?? user.userName,
      detail: user.userName,
    }));
    const names: Option[] = data.names
      .filter((name) => name.toLowerCase() !== value.name.trim().toLowerCase())
      .map((name) => ({ kind: "name", label: name }));
    return [...users, ...names];
  }, [data, value]);
  const expanded = open && options.length > 0;

  const pick = (option: Option) => {
    onChange(
      option.kind === "user"
        ? { userId: option.id, name: option.label }
        : { userId: null, name: option.label },
    );
    setOpen(false);
    setActive(-1);
  };

  return (
    <div className={cn("relative w-full", className)}>
      {value.userId !== null ? (
        <IconUserCheck
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-emerald-600"
        />
      ) : (
        <IconUser
          aria-hidden="true"
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
        />
      )}
      <Input
        id={inputId}
        role="combobox"
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listboxId}
        aria-activedescendant={
          expanded && active >= 0 ? `${baseId}-option-${active}` : undefined
        }
        autoComplete="off"
        maxLength={VARCHAR_MAX}
        placeholder={t("placeholder")}
        value={value.name}
        title={value.userId !== null ? t("linked") : undefined}
        className={cn("pl-8", value.name && "pr-8")}
        onChange={(event) => {
          // typing turns a picked user back into free text
          onChange({ userId: null, name: event.target.value });
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          setActive(-1);
        }}
        onKeyDown={(event) => {
          if (!expanded) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const step = event.key === "ArrowDown" ? 1 : -1;
            setActive(
              (index) => (index + step + options.length) % options.length,
            );
          } else if (event.key === "Enter" && active >= 0) {
            event.preventDefault();
            event.stopPropagation();
            pick(options[active]!);
          } else if (event.key === "Escape") {
            event.preventDefault();
            setOpen(false);
          }
        }}
      />
      {value.name && (
        <button
          type="button"
          aria-label={t("clear")}
          title={t("clear")}
          className="text-muted-foreground hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onChange(EMPTY_RECIPIENT)}
        >
          <IconX className="size-4" />
        </button>
      )}
      <ul
        id={listboxId}
        role="listbox"
        hidden={!expanded}
        className="bg-popover text-popover-foreground absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-lg border shadow"
      >
        {options.map((option, index) => (
          <li
            key={option.kind === "user" ? `u${option.id}` : `n${option.label}`}
            id={`${baseId}-option-${index}`}
            role="option"
            aria-selected={index === active}
            onMouseDown={(event) => event.preventDefault()}
            onMouseMove={() => setActive(index)}
            onClick={() => pick(option)}
            className={cn(
              "flex cursor-pointer items-center gap-2 px-3 py-2 text-sm",
              index === active && "bg-secondary",
            )}
          >
            {option.kind === "user" ? (
              <IconUserCheck
                className="size-4 shrink-0 text-emerald-600"
                aria-hidden="true"
              />
            ) : (
              <IconUser
                className="text-muted-foreground size-4 shrink-0"
                aria-hidden="true"
              />
            )}
            <span className="min-w-0 flex-1 truncate">{option.label}</span>
            <span className="text-muted-foreground text-xs">
              {option.kind === "user" ? option.detail : t("usedBefore")}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** `RecipientInput` bound to a react-hook-form field. */
export function RecipientField<
  TInput extends FieldValues,
  TOutput,
  TName extends FieldPath<TInput>,
>({
  control,
  name,
  label,
  description,
  disabled,
}: BaseFieldProps<TInput, TOutput, TName>) {
  return (
    <FormField
      control={control}
      name={name}
      disabled={disabled}
      render={({ field }) => (
        <FieldRow label={label} description={description}>
          <FormControl>
            <RecipientInput
              value={
                (field.value as RecipientValue | undefined) ?? EMPTY_RECIPIENT
              }
              onChange={field.onChange}
            />
          </FormControl>
        </FieldRow>
      )}
    />
  );
}
