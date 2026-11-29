import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertCircle, CheckCircle, Eye, EyeOff, Lock01, Mail01 } from "@untitledui/icons";

import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Label } from "@/components/base/input/label";
import { BrandWordmark } from "@/components/app/Brand";
import { useAuth } from "@/lib/auth";
import { ApiError, api } from "@/lib/api";
import { requestPasswordReset } from "@/lib/supabase";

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
        <div className="flex min-h-dvh flex-col bg-secondary_alt">
            <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6">
                <div className="w-full max-w-[400px]">
                    <div className="flex justify-center">
                        <BrandWordmark className="text-[30px] sm:text-[34px]" />
                    </div>

                    <form onSubmit={handleSubmit} className="mt-10 space-y-4" noValidate>
                        <div>
                            <Label htmlFor="email">Email</Label>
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
                                    disabled={sendingReset}
                                    className="text-xs font-semibold text-brand-secondary hover:text-brand-secondary_hover disabled:opacity-60"
                                >
                                    {sendingReset ? "Sending…" : "Forgot password?"}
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

                        {!configured ? (
                            <div className="flex items-start gap-2 rounded-lg border border-warning-200 bg-warning-50 p-3 text-sm text-warning-700">
                                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                                <span>Sign-in is not available yet — this workspace is still being connected to Supabase Auth.</span>
                            </div>
                        ) : null}

                        {notice ? (
                            <div role="status" className="flex items-start gap-2 rounded-lg border border-success-200 bg-success-50 p-3 text-sm text-success-700">
                                <CheckCircle className="mt-0.5 size-4 shrink-0" />
                                <span>{notice}</span>
                            </div>
                        ) : null}

                        {error ? (
                            <div role="alert" className="flex items-start gap-2 rounded-lg border border-error-200 bg-error-50 p-3 text-sm text-error-700">
                                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                                <span>{error}</span>
                            </div>
                        ) : null}

                        {diagnosis ? (
                            <div role="status" className="rounded-lg border border-warning-200 bg-warning-50 p-3 text-xs leading-5 text-warning-700">
                                <p className="font-semibold">Database unreachable</p>
                                <p className="mt-0.5 break-words font-mono">{diagnosis}</p>
                            </div>
                        ) : null}

                        <Button type="submit" size="lg" color="primary" className="w-full" isLoading={submitting} isDisabled={!canSubmit && !submitting}>
                            Sign in
                        </Button>
                    </form>
                </div>
            </main>

            <footer className="px-4 pb-6 text-center text-[11px] uppercase tracking-[0.14em] text-quaternary">
                Invitation only
            </footer>
        </div>
    );
};
