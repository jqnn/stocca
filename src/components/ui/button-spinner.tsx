import { Loader2Icon } from "lucide-react";

/** Spinner centred over a button whose label keeps its place. */
export function ButtonSpinner() {
  return (
    <span
      data-slot="button-spinner"
      aria-hidden="true"
      className="absolute inset-0 grid place-items-center"
    >
      <Loader2Icon className="animate-spin" />
    </span>
  );
}
