import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
    AlertCircle,
    ArrowRight,
    CheckCircle,
    ClockRewind,
    Eye,
    EyeOff,
    Globe01,
    Lock01,
    Mail01,
    RefreshCw03,
    Send01,
    Zap,
} from "@untitledui/icons";

import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Label } from "@/components/base/input/label";
import { BrandLockup } from "@/components/app/Brand";
import { useAuth } from "@/lib/auth";
import { ApiError, api } from "@/lib/api";
import { requestPasswordReset } from "@/lib/supabase";
import { cx } from "@/utils/cx";

/* Static marketing copy for the brand panel. */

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

/**
 * Turns a 5xx from the API into one readable line: the cause, the variables that
 * are missing, and the exact database address that was tried.
 */
const describeServerProblem = (err: ApiError): string => {
    const parts: string[] = [];
    if (err.detail && err.detail !== "DB_NOT_CONFIGURED") parts.push(`cause: ${err.reason || err.detail}`);
    if (err.reason && !parts.length) parts.push(`cause: ${err.reason}`);
    if (err.missing) parts.push(`missing: ${Array.isArray(err.missing) ? err.missing.join(", ") : err.missing}`);
    if (err.connection) {
        parts.push(`tried ${err.connection.user}@${err.connection.host}:${err.connection.port}/${err.connection.database}`);
    }
    return parts.length ? parts.join(" · ") : err.message;
};

export const LoginPage = () => {
    const { login } = useAuth();
    const navigate = useNavigate();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [sendingReset, setSendingReset] = useState(false);
    const [configured, setConfigured] = useState(true);
    const [diagnosis, setDiagnosis] = useState<string | null>(null);

    /**
     * Surfaces a setup problem before anyone types: missing Supabase keys, or a
     * database the API cannot reach. /api/health names the failing piece.
     */
    useEffect(() => {
        let active = true;
        const describe = (err: unknown) => (err instanceof ApiError ? describeServerProblem(err) : "The server is not responding.");

        (async () => {
            try {
                const status = await api.authStatus();
                if (active) setConfigured(status.configured);
            } catch {
                /* auth status unavailable: the form itself will report it */
            }
            try {
                const health = await api.health();
                if (active && !health.ok) setDiagnosis(describe(new ApiError(health.error ?? "Database unavailable.", 503, undefined, health)));
            } catch (err) {
                if (active) setDiagnosis(describe(err));
            }
        })();

        return () => {
            active = false;
        };
    }, []);

    const canSubmit = !submitting && email.length > 3 && password.length > 0;

    const handleForgotPassword = async () => {
        setError(null);
        setNotice(null);
        if (email.trim().length < 4) {
            setError("Enter your email address first, then choose “Forgot password?”.");
            return;
        }
        setSendingReset(true);
        try {
            await requestPasswordReset(email.trim());
            setNotice("Check your inbox — Supabase sent a link to reset your password.");
        } catch (err) {
            setError(err instanceof Error ? err.message : "We could not send the reset email.");
        } finally {
            setSendingReset(false);
        }
    };

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        setError(null);
        setNotice(null);
        setSubmitting(true);
        try {
            await login(email.trim(), password);
            navigate("/dashboard", { replace: true });
        } catch (err) {
            setError(err instanceof ApiError ? err.message : "We could not reach the server. Please try again.");
            if (err instanceof ApiError && err.status >= 500) setDiagnosis(describeServerProblem(err));
        } finally {
            setSubmitting(false);
        }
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
                    <div className="mb-10 flex justify-center lg:hidden">
                        <BrandLockup subtitle="Blog automation platform" />
                    </div>

                    <div className="mt-2 lg:mt-6">
                        <h2 className="text-display-xs font-semibold tracking-[-0.02em] text-primary">
                            Welcome back
                        </h2>
                        <p className="mt-1.5 text-md text-tertiary">
                            Sign in to manage your blog automation workspace.
                        </p>
                    </div>

                    {!configured ? (
                        <div className="mt-8 flex items-start gap-2 rounded-xl border border-warning-200 bg-warning-50 p-3 text-sm text-warning-700">
                            <AlertCircle className="mt-0.5 size-4 shrink-0" />
                            <span>Sign-in is not available yet — this workspace is still being connected to Supabase Auth.</span>
                        </div>
                    ) : null}

                    <form onSubmit={handleSubmit} className={configured ? "mt-8 space-y-5" : "mt-4 space-y-5"} noValidate>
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
                                <button
                                        type="button"
                                        onClick={handleForgotPassword}
                                        className="text-sm font-semibold text-brand-secondary hover:text-brand-secondary_hover"
                                >
                                    Forgot password?
                                </button>
                            </div>
                            <div className="relative mt-1.5">
                                <Input
                                    id="password"
                                    name="password"
                                    type={showPassword ? "text" : "password"}
                                    placeholder="••••••••••"
                                    icon={Lock01}
                                    autoComplete="current-password"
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

                        {notice ? (
                            <div
                                role="status"
                                className="flex items-start gap-2 rounded-xl border border-success-200 bg-success-50 p-3 text-sm text-success-700"
                            >
                                <CheckCircle className="mt-0.5 size-4 shrink-0" />
                                <span>{notice}</span>
                            </div>
                        ) : null}

                        {error ? (
                            <div
                                role="alert"
                                className="flex items-start gap-2 rounded-xl border border-error-200 bg-error-50 p-3 text-sm text-error-700"
                            >
                                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                                <span>
                                    {error}
                                </span>
                            </div>
                        ) : null}

                        <Button type="submit" size="lg" color="primary" className="w-full" isLoading={submitting} isDisabled={!canSubmit && !submitting}>
                            Sign in
                            {!submitting ? <ArrowRight className="size-4" /> : null}
                        </Button>

                    </form>

                    <p className="mt-6 text-center text-sm text-tertiary">
                        Need access? Ask to be invited — accounts are created by invitation.
                    </p>

                    <div className="mt-8 flex items-center justify-center gap-2 text-xs text-quaternary">
                        <Lock01 className="size-3.5" />
                        Accounts and passwords are managed by Supabase Auth.
                    </div>
                </div>
            </main>
        </div>
    );
};
