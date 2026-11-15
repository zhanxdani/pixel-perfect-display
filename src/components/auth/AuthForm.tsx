import { Eye, EyeOff, Loader2 } from "lucide-react";
import { forwardRef, useState, type ComponentProps, type ReactNode } from "react";
import { useT, type Dict } from "@/i18n";
import ru from "@/i18n/ru";
import { cn } from "@/lib/utils";

export function AuthLayout({
  title,
  subtitle,
  children,
  wide = false,
}: {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="container-page py-12 md:py-20">
      <div className={cn("mx-auto w-full", wide ? "max-w-[640px]" : "max-w-[440px]")}>
        <h1 className="h2-display text-foreground">{title}</h1>
        {subtitle ? <p className="mt-3 text-[17px] text-muted-foreground">{subtitle}</p> : null}
        <div className="mt-8">{children}</div>
      </div>
    </div>
  );
}

export function FormCard({
  children,
  className,
  id,
}: {
  children: ReactNode;
  className?: string;
  /** An anchor: «Настройки» link straight to a section (/account/profile#password). */
  id?: string;
}) {
  return (
    <div
      id={id}
      className={cn(
        "rounded-[16px] border border-border bg-card p-6 shadow-[var(--shadow-card)] md:p-8",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-[15px] font-semibold text-foreground">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-[14px] text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[14px] text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

const inputClass =
  "h-12 w-full rounded-[12px] border border-input bg-card px-4 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 disabled:opacity-60 aria-[invalid=true]:border-destructive";

export const TextInput = forwardRef<HTMLInputElement, ComponentProps<"input">>(
  ({ className, ...props }, ref) => (
    <input ref={ref} className={cn(inputClass, className)} {...props} />
  ),
);
TextInput.displayName = "TextInput";

export const PasswordInput = forwardRef<HTMLInputElement, Omit<ComponentProps<"input">, "type">>(
  ({ className, ...props }, ref) => {
    const [visible, setVisible] = useState(false);
    const dict = useT();
    return (
      <div className="relative">
        <input
          ref={ref}
          type={visible ? "text" : "password"}
          className={cn(inputClass, "pr-12", className)}
          {...props}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? dict.auth.fields.hidePassword : dict.auth.fields.showPassword}
          aria-pressed={visible}
          className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-[12px] text-muted-foreground transition-colors duration-150 hover:text-foreground"
        >
          {visible ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
        </button>
      </div>
    );
  },
);
PasswordInput.displayName = "PasswordInput";

export function SubmitButton({
  loading,
  children,
  className,
  ...props
}: ComponentProps<"button"> & { loading?: boolean }) {
  return (
    <button
      type="submit"
      disabled={loading || props.disabled}
      className={cn(
        "inline-flex h-12 w-full items-center justify-center gap-2 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60",
        className,
      )}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
      {children}
    </button>
  );
}

export function FormAlert({
  children,
  tone = "error",
}: {
  children: ReactNode;
  tone?: "error" | "success";
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "rounded-[12px] border px-4 py-3 text-[15px]",
        tone === "error"
          ? "border-destructive/30 bg-destructive/5 text-destructive"
          : "border-success/30 bg-success/5 text-success",
      )}
    >
      {children}
    </div>
  );
}

/** Map Supabase auth errors to user-facing messages (Russian unless a dictionary is given). */
export function authErrorMessage(
  error: {
    message?: string | undefined;
    code?: string | undefined;
    status?: number | undefined;
  },
  dict: Dict = ru,
) {
  const code = error.code ?? "";
  const msg = (error.message ?? "").toLowerCase();
  if (code === "invalid_credentials" || msg.includes("invalid login credentials"))
    return dict.auth.errors.invalidCredentials;
  if (code === "email_not_confirmed" || msg.includes("email not confirmed"))
    return dict.auth.errors.emailNotConfirmed;
  if (code === "user_already_exists" || msg.includes("already registered"))
    return dict.auth.errors.userExists;
  if (code === "weak_password") return dict.auth.errors.weakPassword;
  if (code === "user_banned" || msg.includes("user is banned")) return dict.auth.errors.banned;
  if (code.includes("rate_limit") || error.status === 429) return dict.auth.errors.rateLimit;
  return dict.auth.errors.generic;
}

export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
