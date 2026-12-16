"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { IconBarcode, IconCamera, IconCameraOff } from "@tabler/icons-react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { CameraScanner } from "~/app/dashboard/scan/camera-scanner";
import { cn } from "~/lib/utils";

/**
 * Barcode input for hand scanners (keyboard input ending with Enter) with an
 * optional camera. Codes are handed to `onCode` one after another.
 */
export const ScanInput = React.forwardRef<
  HTMLInputElement,
  {
    onCode: (code: string) => void;
    disabled?: boolean;
    className?: string;
  }
>(function ScanInput({ onCode, disabled = false, className }, ref) {
  const t = useTranslations("inventory.scan");
  const [value, setValue] = React.useState("");
  const [camera, setCamera] = React.useState(false);

  return (
    <div className="flex flex-col gap-3">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onCode(value);
          setValue("");
        }}
        className={cn(
          "border-primary/40 bg-primary/5 flex gap-2 rounded-xl border-2 p-2",
          className,
        )}
      >
        <div className="relative flex-1">
          <IconBarcode
            aria-hidden="true"
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2"
          />
          <Input
            ref={ref}
            value={value}
            disabled={disabled}
            onChange={(event) => setValue(event.target.value)}
            placeholder={t("placeholder")}
            aria-label={t("placeholder")}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            enterKeyHint="go"
            className="bg-background h-12 pl-10 font-mono text-base"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-12"
          disabled={disabled}
          aria-pressed={camera}
          aria-label={camera ? t("cameraOff") : t("cameraOn")}
          title={camera ? t("cameraOff") : t("cameraOn")}
          onClick={() => setCamera((on) => !on)}
        >
          {camera ? <IconCameraOff /> : <IconCamera />}
        </Button>
      </form>
      {camera && !disabled && <CameraScanner onCode={onCode} />}
    </div>
  );
});
