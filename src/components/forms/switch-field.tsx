"use client";

import * as React from "react";
import type { FieldPath, FieldValues } from "react-hook-form";
import { FormControl, FormField } from "~/components/ui/form";
import { Label } from "~/components/ui/label";
import { Switch } from "~/components/ui/switch";
import type { BaseFieldProps } from "~/components/forms/field-row";
import { cn } from "~/lib/utils";

/** On/off choice in a dialog: a framed switch with its explanation. */
export function SwitchField<
  TInput extends FieldValues,
  TOutput,
  TName extends FieldPath<TInput>,
>({
  control,
  name,
  label,
  description,
  disabled,
  destructive = false,
}: Omit<BaseFieldProps<TInput, TOutput, TName>, "required"> & {
  /** Points out while it is on that something gets lost. */
  destructive?: boolean;
}) {
  const id = React.useId();
  return (
    <FormField
      control={control}
      name={name}
      disabled={disabled}
      render={({ field }) => (
        <div
          className={cn(
            "flex items-start gap-3 rounded-lg border p-3",
            destructive && field.value && "border-destructive/50",
          )}
        >
          <FormControl>
            <Switch
              id={id}
              ref={field.ref}
              name={field.name}
              disabled={field.disabled}
              checked={field.value}
              onCheckedChange={field.onChange}
              onBlur={field.onBlur}
            />
          </FormControl>
          <Label
            htmlFor={id}
            className="flex flex-col items-start gap-1 font-normal"
          >
            <span className="font-medium">{label}</span>
            {description && (
              <span className="text-muted-foreground text-xs">
                {description}
              </span>
            )}
          </Label>
        </div>
      )}
    />
  );
}
