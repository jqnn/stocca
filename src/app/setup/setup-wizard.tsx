"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Loader2Icon } from "lucide-react";
import {
  IconAlertTriangle,
  IconCheck,
  IconDatabase,
  IconRefresh,
} from "@tabler/icons-react";
import { cn } from "~/lib/utils";
import { authClient } from "~/lib/auth-client";
import { Button } from "~/components/ui/button";
import { Form } from "~/components/ui/form";
import { TextField } from "~/components/forms/text-field";
import { PasswordField } from "~/components/forms/password-field";
import { createZodErrorMap } from "~/components/forms/error-map";
import {
  optionalEmailSchema,
  passwordSchema,
  userNameSchema,
} from "~/components/forms/schemas";
import { DISPLAY_NAME_MAX, EMAIL_MAX } from "~/lib/validators/limits";
import type { SetupStep } from "~/server/setup";
import {
  type SetupActionResult,
  type SetupError,
  setupAdminAction,
  setupDatabaseAction,
  setupDemoAction,
} from "~/app/setup/actions";

type Failure = { error: SetupError; output?: string };

export function SetupWizard({
  step,
  demo,
}: {
  step: SetupStep;
  demo: boolean;
}) {
  const t = useTranslations("setup");
  const router = useRouter();

  /** Follows the step an action returned. */
  const advance = React.useCallback(
    (next: SetupStep) => {
      if (next.step === "done") {
        router.replace("/");
      } else {
        router.refresh();
      }
    },
    [router],
  );

  const current = step.step === "admin" || step.step === "demo" ? 1 : 0;
  const steps = [
    t("steps.database"),
    demo ? t("steps.demo") : t("steps.admin"),
  ];

  return (
    <div className="flex flex-col gap-6">
      <ol className="grid grid-cols-2 gap-3" aria-label={t("steps.label")}>
        {steps.map((label, index) => {
          const done = index < current;
          const active = index === current;
          return (
            <li
              key={label}
              aria-current={active ? "step" : undefined}
              className={cn(
                "flex items-center gap-3 border-t-2 pt-3 text-sm",
                active || done ? "border-primary" : "border-border",
              )}
            >
              <span
                className={cn(
                  "grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums",
                  done && "bg-primary text-primary-foreground",
                  active && "bg-primary/10 text-primary",
                  !done && !active && "bg-muted text-muted-foreground",
                )}
              >
                {done ? (
                  <IconCheck className="size-3.5" aria-hidden="true" />
                ) : (
                  index + 1
                )}
              </span>
              <span
                className={cn(
                  "font-medium",
                  !active && !done && "text-muted-foreground",
                )}
              >
                {label}
                {done && <span className="sr-only"> ({t("steps.done")})</span>}
              </span>
            </li>
          );
        })}
      </ol>

      <section className="bg-card rounded-xl border p-5 shadow-xs sm:p-6">
        {step.step === "unreachable" && <UnreachableStep code={step.code} />}
        {step.step === "foreign" && <ForeignStep />}
        {step.step === "migrate" && (
          <MigrateStep step={step} demo={demo} onDone={advance} />
        )}
        {step.step === "admin" && <AdminStep />}
        {step.step === "demo" && <DemoStep onDone={advance} />}
      </section>
    </div>
  );
}

function StepHeading({
  title,
  description,
}: {
  title: string;
  description?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <h2 className="font-display text-xl font-semibold tracking-tight">
        {title}
      </h2>
      {description && (
        <p className="text-muted-foreground text-sm text-pretty">
          {description}
        </p>
      )}
    </div>
  );
}

function Problem({
  title,
  children,
}: {
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      role="alert"
      className="border-destructive/30 bg-destructive/5 flex gap-3 rounded-lg border px-3 py-3 text-sm"
    >
      <IconAlertTriangle
        className="text-destructive mt-px size-4 shrink-0"
        aria-hidden="true"
      />
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-destructive font-medium">{title}</p>
        {children && (
          <div className="text-muted-foreground text-pretty">{children}</div>
        )}
      </div>
    </div>
  );
}

/** Raw CLI output, collapsed. */
function Output({ output }: { output?: string }) {
  const t = useTranslations("setup");
  if (!output) return null;
  return (
    <details className="group text-sm">
      <summary className="text-muted-foreground hover:text-foreground cursor-pointer select-none">
        {t("output")}
      </summary>
      <pre className="bg-muted mt-2 max-h-72 overflow-auto rounded-lg p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
        {output}
      </pre>
    </details>
  );
}

function FailureMessage({ failure }: { failure: Failure | null }) {
  const t = useTranslations("setup");
  if (!failure) return null;
  return (
    <div className="flex flex-col gap-3">
      <Problem title={t(`errors.${failure.error}`)} />
      <Output output={failure.output} />
    </div>
  );
}

function RetryButton() {
  const t = useTranslations("setup");
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();

  return (
    <Button
      type="button"
      variant="outline"
      className="self-start"
      disabled={pending}
      onClick={() => startTransition(() => router.refresh())}
    >
      {pending ? (
        <Loader2Icon className="animate-spin" aria-hidden="true" />
      ) : (
        <IconRefresh aria-hidden="true" />
      )}
      {t("retry")}
    </Button>
  );
}

const KNOWN_CONNECTION_ERRORS = ["P1000", "P1001", "P1003"] as const;

function UnreachableStep({ code }: { code: string | null }) {
  const t = useTranslations("setup");
  const known = KNOWN_CONNECTION_ERRORS.find((value) => value === code);

  return (
    <div className="flex flex-col gap-5">
      <StepHeading title={t("unreachable.title")} />
      <Problem
        title={
          known ? t(`unreachable.codes.${known}`) : t("unreachable.generic")
        }
      >
        <p>{t("unreachable.hint")}</p>
        {code && (
          <p className="mt-1 font-mono text-xs">
            {t("unreachable.code", { code })}
          </p>
        )}
      </Problem>
      <RetryButton />
    </div>
  );
}

function ForeignStep() {
  const t = useTranslations("setup");
  return (
    <div className="flex flex-col gap-5">
      <StepHeading title={t("foreign.title")} />
      <Problem title={t("foreign.problem")}>
        <p>{t("foreign.hint")}</p>
      </Problem>
      <RetryButton />
    </div>
  );
}

function MigrateStep({
  step,
  demo,
  onDone,
}: {
  step: Extract<SetupStep, { step: "migrate" }>;
  demo: boolean;
  onDone: (next: SetupStep) => void;
}) {
  const t = useTranslations("setup");
  const [pending, setPending] = React.useState(false);
  const [failure, setFailure] = React.useState<Failure | null>(null);

  const run = async () => {
    setPending(true);
    setFailure(null);
    let result: SetupActionResult;
    try {
      result = await setupDatabaseAction();
    } catch {
      result = { ok: false, error: "unknown" };
    }
    if (result.ok) {
      onDone(result.step);
      // keep the button busy while the next step loads
      return;
    }
    setFailure(result);
    setPending(false);
  };

  return (
    <div className="flex flex-col gap-5">
      <StepHeading
        title={t("migrate.title")}
        description={
          step.fresh
            ? t("migrate.fresh")
            : t("migrate.pending", { count: step.pending.length })
        }
      />

      {step.failed.length > 0 && (
        <Problem title={t("migrate.failedTitle")}>
          <p>{t("migrate.failedHint")}</p>
          <ul className="mt-1 font-mono text-xs">
            {step.failed.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </Problem>
      )}

      {step.pending.length > 0 && (
        <ul className="divide-y rounded-lg border text-sm">
          {step.pending.map((name) => (
            <li key={name} className="flex items-center gap-2 px-3 py-2">
              <IconDatabase
                className="text-muted-foreground size-4 shrink-0"
                aria-hidden="true"
              />
              <code className="truncate font-mono text-xs">{name}</code>
            </li>
          ))}
        </ul>
      )}

      <FailureMessage failure={failure} />

      <Button
        type="button"
        size="lg"
        className="self-start"
        disabled={pending}
        onClick={() => void run()}
      >
        {pending && <Loader2Icon className="animate-spin" aria-hidden="true" />}
        {pending
          ? t("migrate.running")
          : demo
            ? t("migrate.submitDemo")
            : t("migrate.submit")}
      </Button>
    </div>
  );
}

function DemoStep({ onDone }: { onDone: (next: SetupStep) => void }) {
  const t = useTranslations("setup");
  const [pending, setPending] = React.useState(false);
  const [failure, setFailure] = React.useState<Failure | null>(null);

  const run = async () => {
    setPending(true);
    setFailure(null);
    let result: SetupActionResult;
    try {
      result = await setupDemoAction();
    } catch {
      result = { ok: false, error: "unknown" };
    }
    if (result.ok) {
      onDone(result.step);
      return;
    }
    setFailure(result);
    setPending(false);
  };

  return (
    <div className="flex flex-col gap-5">
      <StepHeading
        title={t("demo.title")}
        description={t("demo.description")}
      />
      <FailureMessage failure={failure} />
      <Button
        type="button"
        size="lg"
        className="self-start"
        disabled={pending}
        onClick={() => void run()}
      >
        {pending && <Loader2Icon className="animate-spin" aria-hidden="true" />}
        {t("demo.submit")}
      </Button>
    </div>
  );
}

function AdminStep() {
  const t = useTranslations();
  const router = useRouter();
  const errorMap = React.useMemo(() => createZodErrorMap(t), [t]);
  const [failure, setFailure] = React.useState<Failure | null>(null);
  // true from a successful submit until the next page has loaded
  const [leaving, setLeaving] = React.useState(false);

  const schema = React.useMemo(
    () =>
      z
        .object({
          userName: userNameSchema,
          displayName: z.string().trim().max(DISPLAY_NAME_MAX),
          email: optionalEmailSchema,
          password: passwordSchema,
          passwordConfirm: z.string(),
        })
        .refine((value) => value.password === value.passwordConfirm, {
          path: ["passwordConfirm"],
          message: t("setup.admin.passwordMismatch"),
        }),
    [t],
  );

  const form = useForm<
    z.input<typeof schema>,
    unknown,
    z.output<typeof schema>
  >({
    resolver: zodResolver(schema, { errorMap }),
    defaultValues: {
      userName: "admin",
      displayName: "Administrator",
      email: "",
      password: "",
      passwordConfirm: "",
    },
  });
  const { control } = form;
  const { isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setFailure(null);
    let result: SetupActionResult;
    try {
      result = await setupAdminAction({
        userName: values.userName,
        displayName: values.displayName,
        email: values.email,
        password: values.password,
      });
    } catch {
      result = { ok: false, error: "unknown" };
    }
    if (!result.ok) {
      setFailure(result);
      return;
    }

    // sign the new administrator in right away
    setLeaving(true);
    const signIn = await authClient.signIn
      .credentials({ username: values.userName, password: values.password })
      .catch(() => null);
    router.replace(signIn && !signIn.error ? "/dashboard/home" : "/");
  });
  const busy = isSubmitting || leaving;

  return (
    <Form {...form}>
      <form
        noValidate
        aria-busy={busy}
        onSubmit={(event) => void onSubmit(event)}
        className="flex flex-col gap-5"
      >
        <StepHeading
          title={t("setup.admin.title")}
          description={t("setup.admin.description")}
        />

        <div className="grid items-start gap-4 sm:grid-cols-2">
          <TextField
            control={control}
            name="userName"
            label={t("forms.user.userName")}
            description={t("forms.user.userNameHint")}
            autoComplete="username"
            required
          />
          <TextField
            control={control}
            name="displayName"
            label={t("forms.user.displayName")}
            autoComplete="name"
            maxLength={DISPLAY_NAME_MAX}
          />
        </div>
        <TextField
          control={control}
          name="email"
          type="email"
          label={t("forms.user.email")}
          description={t("setup.admin.emailHint")}
          autoComplete="email"
          maxLength={EMAIL_MAX}
        />
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <PasswordField
            control={control}
            name="password"
            label={t("forms.user.password")}
            description={t("forms.user.passwordHint")}
            required
          />
          <PasswordField
            control={control}
            name="passwordConfirm"
            label={t("setup.admin.passwordConfirm")}
            required
          />
        </div>

        <FailureMessage failure={failure} />

        <Button type="submit" size="lg" className="self-start" disabled={busy}>
          {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
          {t("setup.admin.submit")}
        </Button>
      </form>
    </Form>
  );
}
