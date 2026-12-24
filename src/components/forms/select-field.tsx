"use client";

import * as React from "react";
import type { FieldPath, FieldValues } from "react-hook-form";
import { useTranslations } from "next-intl";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { FormControl, FormField } from "~/components/ui/form";
import { type BaseFieldProps, FieldRow } from "~/components/forms/field-row";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectFieldProps<
  TInput extends FieldValues,
  TOutput,
  TName extends FieldPath<TInput>,
> extends BaseFieldProps<TInput, TOutput, TName> {
  options: readonly SelectOption[];
  placeholder?: string;
  /** Shows a loading placeholder and disables the select. */
  loading?: boolean;
  /** Set when the options failed to load; offers to load them again. */
  onRetry?: (() => void) | false;
}

/** Radix select bound to a string form value (`""` means "nothing chosen"). */
export function SelectField<
  TInput extends FieldValues,
  TOutput,
  TName extends FieldPath<TInput>,
>({
  control,
  name,
  label,
  description,
  required,
  disabled,
  options,
  placeholder,
  loading = false,
  onRetry,
}: SelectFieldProps<TInput, TOutput, TName>) {
  const t = useTranslations("forms.select");
  const tErrors = useTranslations("errors");

  return (
    <FormField
      control={control}
      name={name}
      disabled={disabled}
      render={({ field }) => (
        <FieldRow
          label={label}
          description={
            onRetry ? (
              <span role="alert" className="text-destructive">
                {tErrors("load.options")}{" "}
                <button
                  type="button"
                  className="cursor-pointer font-medium underline"
                  onClick={onRetry}
                >
                  {tErrors("retry")}
                </button>
              </span>
            ) : (
              description
            )
          }
          required={required}
        >
          <Select
            name={field.name}
            value={(field.value as string | undefined) ?? ""}
            onValueChange={field.onChange}
            disabled={field.disabled === true || loading}
          >
            <FormControl>
              <SelectTrigger
                ref={field.ref}
                onBlur={field.onBlur}
                className="w-full"
                aria-required={required ? true : undefined}
                aria-busy={loading || undefined}
              >
                <SelectValue
                  placeholder={
                    loading ? t("loading") : (placeholder ?? t("placeholder"))
                  }
                />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FieldRow>
      )}
    />
  );
}
