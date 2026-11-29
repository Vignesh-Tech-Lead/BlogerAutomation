import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import Link from "@mui/material/Link";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import VisibilityIcon from "@mui/icons-material/Visibility";
import VisibilityOffIcon from "@mui/icons-material/VisibilityOff";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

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
    const [params] = useSearchParams();
    // Set when an app sends you here to approve a connection (the MCP consent
    // page), so signing in returns you to that page instead of the dashboard.
    const next = params.get("next") || "";
    const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [sendingReset, setSendingReset] = useState(false);
    const [configured, setConfigured] = useState(true);
    const [diagnosis, setDiagnosis] = useState<string | null>(null);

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
            // A full page load (not a client route) so the consent page is fetched
            // fresh from the server with the new session cookie.
            if (safeNext !== "/dashboard") window.location.assign(safeNext);
            else navigate("/dashboard", { replace: true });
        } catch (err) {
            setError(err instanceof ApiError ? err.message : "We could not reach the server. Please try again.");
            if (err instanceof ApiError && err.status >= 500) setDiagnosis(describeServerProblem(err));
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Box sx={{ minHeight: "100dvh", display: "flex", flexDirection: "column", bgcolor: "background.default" }}>
            <Box sx={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", px: 2, py: 6 }}>
                <Box sx={{ width: "100%", maxWidth: 400 }}>
                    <Box sx={{ display: "flex", justifyContent: "center", mb: 5 }}>
                        <BrandWordmark className="text-[30px] sm:text-[34px]" />
                    </Box>

                    <Box component="form" onSubmit={handleSubmit} noValidate sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
                        <TextField
                            id="email"
                            label="Email"
                            type="email"
                            autoComplete="email"
                            placeholder="you@company.com"
                            value={email}
                            onChange={(event) => setEmail(event.target.value)}
                            required
                        />

                        <Box>
                            <TextField
                                id="password"
                                label="Password"
                                type={showPassword ? "text" : "password"}
                                autoComplete="current-password"
                                value={password}
                                onChange={(event) => setPassword(event.target.value)}
                                required
                                slotProps={{
                                    input: {
                                        endAdornment: (
                                            <InputAdornment position="end">
                                                <IconButton
                                                    size="small"
                                                    edge="end"
                                                    aria-label={showPassword ? "Hide password" : "Show password"}
                                                    onClick={() => setShowPassword((value) => !value)}
                                                >
                                                    {showPassword ? <VisibilityOffIcon fontSize="small" /> : <VisibilityIcon fontSize="small" />}
                                                </IconButton>
                                            </InputAdornment>
                                        ),
                                    },
                                }}
                            />
                            <Box sx={{ display: "flex", justifyContent: "flex-end", mt: 0.5 }}>
                                <Link component="button" type="button" variant="caption" onClick={handleForgotPassword} disabled={sendingReset} underline="hover">
                                    {sendingReset ? "Sending…" : "Forgot password?"}
                                </Link>
                            </Box>
                        </Box>

                        {!configured ? <Alert severity="warning">Sign-in is not available yet — this workspace is still being connected to Supabase Auth.</Alert> : null}
                        {notice ? <Alert severity="success">{notice}</Alert> : null}
                        {error ? <Alert severity="error">{error}</Alert> : null}
                        {diagnosis ? (
                            <Alert severity="warning" icon={false}>
                                <Typography variant="caption" sx={{ fontWeight: 600, display: "block" }}>
                                    Database unreachable
                                </Typography>
                                <Typography variant="caption" component="p" sx={{ fontFamily: "monospace", wordBreak: "break-word" }}>
                                    {diagnosis}
                                </Typography>
                            </Alert>
                        ) : null}

                        <Button type="submit" variant="contained" size="large" disabled={!canSubmit} sx={{ mt: 1 }}>
                            {submitting ? <CircularProgress size={18} color="inherit" /> : "Sign in"}
                        </Button>
                    </Box>
                </Box>
            </Box>

            <Typography variant="caption" color="text.secondary" align="center" sx={{ pb: 3, letterSpacing: "0.12em", textTransform: "uppercase" }}>
                Invitation only
            </Typography>
        </Box>
    );
};
