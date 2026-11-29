import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
    AlertCircle,
    ArrowRight,
    Check,
    CheckCircle,
    ClockRewind,
    Eye,
    EyeOff,
    Globe01,
    Lock01,
    Mail01,
    RefreshCw03,
    Send01,
    User01,
    Zap,
} from "@untitledui/icons";

import { Button } from "@/components/base/buttons/button";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Input } from "@/components/base/input/input";
import { Label } from "@/components/base/input/label";
import { BrandLockup } from "@/components/app/Brand";
import { useAuth } from "@/lib/auth";
import { ApiError, api } from "@/lib/api";
import { cx } from "@/utils/cx";

/**
 * Fallback rules shown before the server answers. The server is the single
 * source of truth: `api.signupPolicy()` replaces these on mount and every check
 * is re-evaluated by POST /api/auth/policy as the person types.
 */
const highlights = [
    {
        icon: Send01,
        title: "Publish once, syndicate everywhere",
        body: "WordPress, Medium, Dev.to and LinkedIn from a single action.",
    },
    {
        icon: RefreshCw03,
        title: "Recycle on your own clock",
        body: "Set a recycle period in days. On that day the post leaves your platform automatically.",
    },
    {
        icon: Zap,
        title: "MCP + API keys built in",
        body: "Wire your agents into the same workspace that runs your blog.",
    },
];

const initialChecks = [
    { key: "length", label: "At least 12 characters", met: false },
    { key: "upper", label: "One uppercase letter", met: false },
    { key: "lower", label: "One lowercase letter", met: false },
    { key: "number", label: "One number", met: false },
    { key: "symbol", label: "One symbol", met: false },
];

export const LoginPage = () => {
    const { login, register } = useAuth();
    const navigate = useNavigate();
    const [params] = useSearchParams();

    const [mode, setMode] = useState<"login" | "register">(params.get("mode") === "register" ? "register" : "login");
    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [confirm, setConfirm] = useState("");
    const [remember, setRemember] = useState(true);
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [checks, setChecks] = useState(initialChecks);
    const [minLength, setMinLength] = useState(12);
    const [firstAccount, setFirstAccount] = useState(false);

    // The workspace policy is public: fetch it so the form shows the real rules.
    useEffect(() => {
        let active = true;
        api.signupPolicy()
            .then((result) => {
                if (!active) return;
                setMinLength(result.policy.min_length);
                setChecks(result.checks.map((check) => ({ ...check, met: false })));
                setFirstAccount(result.registration.firstAccountIsAdmin);
            })
            .catch(() => undefined);
        return () => {
            active = false;
        };
    }, []);

    // Live rule evaluation happens on the server so the client never decides.
    useEffect(() => {
        if (mode !== "register") return;
        if (!password) {
            setChecks((current) => current.map((check) => ({ ...check, met: false })));
            return;
        }
        let active = true;
        const timer = setTimeout(() => {
            api.previewSignup(password)
                .then((result) => {
                    if (active) setChecks(result.checks.filter((check) => check.enabled));
                })
                .catch(() => undefined);
        }, 180);
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [password, mode]);

    const allMet = checks.every((check) => check.met);
    const canSubmit = useMemo(() => {
        if (submitting) return false;
        if (mode === "login") return email.length > 3 && password.length > 0;
        return name.trim().length > 1 && email.length > 3 && allMet && password === confirm;
    }, [submitting, mode, email, password, name, allMet, confirm]);

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        setError(null);

        if (mode === "register") {
            if (!allMet) return setError("Your password does not meet the current password policy yet.");
            if (password !== confirm) return setError("The two passwords do not match.");
        }

        setSubmitting(true);
        try {
            if (mode === "login") await login(email.trim(), password, remember);
            else await register(name.trim(), email.trim(), password);
            navigate("/dashboard", { replace: true });
        } catch (err) {
            const message =
                err instanceof ApiError
                    ? err.failures?.length
                        ? `${err.message}`
                        : err.message
                    : "We could not reach the server. Please try again.";
            setError(message);
        } finally {
            setSubmitting(false);
        }
    };

    const switchMode = (next: "login" | "register") => {
        setMode(next);
        setError(null);
        setPassword("");
        setConfirm("");
    };

    return (
        <div className="flex min-h-dvh flex-col bg-primary lg:grid lg:grid-cols-[1.05fr_1fr]">
            {/* ---------------- Left: classic brand panel ---------------- */}
            <aside className="relative hidden overflow-hidden bg-[#1c1338] lg:flex lg:flex-col">
                <div className="absolute inset-0 bg-gradient-to-br from-[#2c1c5f] via-[#53389e] to-[#dd2590] opacity-95" />
                <div className="bg-mesh absolute inset-0 opacity-25 mix-blend-screen" />
                <div
                    className="absolute inset-0 opacity-[0.13]"
                    style={{
                        backgroundImage:
                            "radial-gradient(circle at 1px 1px, rgba(255,255,255,.85) 1px, transparent 0)",
                        backgroundSize: "26px 26px",
                    }}
                />
                <div className="absolute -left-24 top-1/3 size-80 rounded-full bg-[#b692f6] opacity-40 blur-[90px]" />
                <div className="absolute -right-16 bottom-10 size-72 rounded-full bg-[#f670c7] opacity-30 blur-[90px]" />

                <div className="relative flex h-full flex-col justify-between p-10 xl:p-14">
                    <BrandLockup
                        subtitle="Blog automation platform"
                        className="[&_p]:text-white [&_p:last-child]:text-white/60 [&_span:first-child]:shadow-none"
                    />

                    <div className="max-w-lg">
                        <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium text-white/90 backdrop-blur">
                            <span className="size-1.5 animate-pulse rounded-full bg-[#2ed3b7]" />
                            Recycle engine live
                        </span>
                        <h1 className="mt-5 text-display-md font-semibold tracking-[-0.03em] text-white xl:text-display-lg">
                            Publish once.
                            <br />
                            <span className="bg-gradient-to-r from-[#fef0c7] via-[#f9d5f2] to-[#ccfbef] bg-clip-text text-transparent">
                                Stay relevant forever.
                            </span>
                        </h1>
                        <p className="mt-4 max-w-md text-md leading-relaxed text-white/70">
                            Every post gets a recycle period. When the clock runs out, BlogFlow removes it from your platform for you — no stale
                            archive, no manual clean-up.
                        </p>

                        <div className="mt-8 space-y-3.5">
                            {highlights.map((item) => (
                                <div key={item.title} className="flex items-start gap-3">
                                    <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/12 text-white ring-1 ring-inset ring-white/20">
                                        <item.icon className="size-4.5" />
                                    </span>
                                    <div>
                                        <p className="text-sm font-semibold text-white">{item.title}</p>
                                        <p className="text-sm text-white/60">{item.body}</p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Mini live dashboard preview */}
                    <div className="mt-10 rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-md">
                        <div className="flex items-center justify-between text-xs text-white/70">
                            <span className="font-medium text-white">This week</span>
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#12b76a]/20 px-2 py-0.5 text-[#6ce9a6]">
                                <ArrowRight className="size-3 -rotate-45" /> +18.2%
                            </span>
                        </div>
                        <div className="mt-3 flex items-end gap-1.5">
                            {[34, 48, 30, 62, 44, 78, 92, 58, 70, 86, 52, 96].map((height, index) => (
                                <span
                                    key={index}
                                    className="flex-1 rounded-t bg-gradient-to-t from-white/25 to-white/80"
                                    style={{ height: `${height * 0.62}px` }}
                                />
                            ))}
                        </div>
                        <div className="mt-3 flex items-center justify-between text-xs text-white/60">
                            <span className="inline-flex items-center gap-1.5">
                                <ClockRewind className="size-3.5" /> 6 posts recycled this month
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                                <Globe01 className="size-3.5" /> 6 platforms
                            </span>
                        </div>
                    </div>
                </div>
            </aside>

            {/* ---------------- Right: form ---------------- */}
            <main className="flex flex-1 flex-col justify-center px-5 py-10 sm:px-10 lg:px-14">
                <div className="mx-auto w-full max-w-[420px]">
                    <div className="mb-8 flex items-center justify-between lg:hidden">
                        <BrandLockup subtitle="Blog automation platform" />
                    </div>

                    <div className="mt-2 lg:mt-10">
                        <h2 className="text-display-xs font-semibold tracking-[-0.02em] text-primary">
                            {mode === "login" ? "Welcome back" : "Create your workspace"}
                        </h2>
                        <p className="mt-1.5 text-md text-tertiary">
                            {mode === "login"
                                ? "Sign in to manage your blog automation workspace."
                                : firstAccount
                                  ? "No accounts exist yet. The first account you create owns this workspace as its admin."
                                  : "Create your account. Your workspace starts completely empty."}
                        </p>
                    </div>

                    <form onSubmit={handleSubmit} className="mt-8 space-y-5" noValidate>
                        {mode === "register" ? (
                            <div>
                                <Label htmlFor="name">Full name</Label>
                                <Input
                                    id="name"
                                    name="name"
                                    placeholder="Jane Cooper"
                                    icon={User01}
                                    autoComplete="name"
                                    value={name}
                                    onChange={(value) => setName(value)}
                                    size="md"
                                    className="mt-1.5"
                                    isRequired
                                />
                            </div>
                        ) : null}

                        <div>
                            <Label htmlFor="email">Email address</Label>
                            <Input
                                id="email"
                                name="email"
                                type="email"
                                placeholder="you@company.com"
                                icon={Mail01}
                                autoComplete="email"
                                value={email}
                                onChange={(value) => setEmail(value)}
                                isRequired
                                className="mt-1.5"
                            />
                        </div>

                        <div>
                            <div className="flex items-center justify-between">
                                <Label htmlFor="password">Password</Label>
                                {mode === "login" ? (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setError(
                                                "Password resets are handled by your workspace admin. Ask an admin to reset your password from Settings → Administration.",
                                            )
                                        }
                                        className="text-sm font-semibold text-brand-secondary hover:text-brand-secondary_hover"
                                    >
                                        Forgot password?
                                    </button>
                                ) : null}
                            </div>
                            <div className="relative mt-1.5">
                                <Input
                                    id="password"
                                    name="password"
                                    type={showPassword ? "text" : "password"}
                                    placeholder="••••••••••"
                                    icon={Lock01}
                                    autoComplete={mode === "login" ? "current-password" : "new-password"}
                                    value={password}
                                    onChange={(value) => setPassword(value)}
                                    isRequired
                                />
                                <button
                                    type="button"
                                    aria-label={showPassword ? "Hide password" : "Show password"}
                                    onClick={() => setShowPassword((value) => !value)}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-secondary"
                                >
                                    {showPassword ? <EyeOff className="size-4.5" /> : <Eye className="size-4.5" />}
                                </button>
                            </div>
                        </div>

                        {mode === "register" ? (
                            <>
                                <div>
                                    <Label htmlFor="confirm">Confirm password</Label>
                                    <Input
                                        id="confirm"
                                        type={showPassword ? "text" : "password"}
                                        placeholder="••••••••••"
                                        icon={Lock01}
                                        autoComplete="new-password"
                                        value={confirm}
                                        onChange={(value) => setConfirm(value)}
                                        isRequired
                                        className="mt-1.5"
                                        isInvalid={Boolean(confirm) && confirm !== password}
                                    />
                                </div>
                                <div className="rounded-xl border border-secondary bg-secondary/60 p-3">
                                    <div className="flex items-center justify-between">
                                        <p className="text-xs font-semibold uppercase tracking-wide text-quaternary">Password policy</p>
                                        <span className="text-[11px] font-medium text-quaternary">{minLength}+ characters</span>
                                    </div>
                                    <ul className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                        {checks.map((check) => (
                                            <li key={check.key} className="flex items-center gap-1.5 text-xs">
                                                <span
                                                    className={cx(
                                                        "flex size-4 items-center justify-center rounded-full",
                                                        check.met ? "bg-success-100 text-success-700" : "bg-tertiary text-fg-quaternary",
                                                    )}
                                                >
                                                    <Check className="size-2.5 stroke-[3px]" />
                                                </span>
                                                <span className={check.met ? "text-secondary" : "text-tertiary"}>{check.label}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            </>
                        ) : null}

                        {error ? (
                            <div
                                role="alert"
                                className="flex items-start gap-2 rounded-xl border border-error-200 bg-error-50 p-3 text-sm text-error-700"
                            >
                                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                                <span>{error}</span>
                            </div>
                        ) : null}

                        <div className="flex items-center justify-between">
                            <Checkbox isSelected={remember} onChange={setRemember} size="sm" label="Remember me for 7 days" />
                        </div>

                        <Button type="submit" size="lg" color="primary" className="w-full" isLoading={submitting} isDisabled={!canSubmit && !submitting}>
                            {mode === "login" ? "Sign in" : "Create account"}
                            {!submitting ? <ArrowRight className="size-4" /> : null}
                        </Button>

                    </form>

                    {mode === "register" ? (
                        <p className="mt-6 text-center text-sm text-tertiary">
                            Already have an account?{" "}
                            <button
                                type="button"
                                onClick={() => switchMode("login")}
                                className="font-semibold text-brand-secondary hover:text-brand-secondary_hover"
                            >
                                Sign in
                            </button>
                        </p>
                    ) : (
                        <p className="mt-6 text-center text-sm text-tertiary">
                            New to BlogFlow?{" "}
                            <button
                                type="button"
                                onClick={() => switchMode("register")}
                                className="font-semibold text-brand-secondary hover:text-brand-secondary_hover"
                            >
                                Create an account
                            </button>
                        </p>
                    )}

                    <div className="mt-8 flex items-center justify-center gap-2 text-xs text-quaternary">
                        <Lock01 className="size-3.5" />
                        Passwords are hashed with scrypt and validated on the server.
                    </div>
                    <div className="mt-4 rounded-xl border border-secondary bg-secondary/40 p-3 text-center text-xs text-tertiary">
                        <p className="font-medium text-secondary">Production workspace</p>
                        <p className="mt-0.5">
                            Accounts are created by you or your admin — there is no shared or demo login.
                        </p>
                    </div>
                </div>
            </main>
        </div>
    );
};
