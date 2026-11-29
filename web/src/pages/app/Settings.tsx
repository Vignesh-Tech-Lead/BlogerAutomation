import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
    AlertTriangle,
    ArrowRight,
    Calendar,
    Check,
    CheckCircle,
    ClockRewind,
    Copy01,
    Eye,
    EyeOff,
    InfoCircle,
    Key01,
    Lock01,
    Mail01,
    RefreshCw03,
    Server01,
    Shield01,
    ShieldTick,
    Sliders01,
    Trash01,
    User01,
    X,
    Zap,
} from "@untitledui/icons";

import { Button } from "@/components/base/buttons/button";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Input } from "@/components/base/input/input";
import { Label } from "@/components/base/input/label";
import { Toggle } from "@/components/base/toggle/toggle";
import { Card, CardHeader, PageHeader, Skeleton, StatusPill } from "@/components/app/ui";
import { Meter, tones } from "@/components/app/widgets";
import { Modal } from "@/components/app/Modal";
import { api, type ApiKey, type ApiSettings, type McpServer, type Member, type Policy } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate, formatDateTime, relativeTime, useCopy } from "@/lib/format";
import { cx } from "@/utils/cx";

type Tab = "account" | "password" | "recycle" | "mcp" | "api" | "admin";

const TABS: { key: Tab; label: string; description: string; icon: typeof Shield01 }[] = [
    { key: "account", label: "Account", description: "Profile and sign-in", icon: User01 },
    { key: "password", label: "Password policy", description: "Rules for every password", icon: Shield01 },
    { key: "recycle", label: "API recycle period", description: "When posts leave your platform", icon: ClockRewind },
    { key: "mcp", label: "MCP servers", description: "Tools your agents can call", icon: Server01 },
    { key: "api", label: "API keys", description: "Machine access + rotation", icon: Key01 },
    { key: "admin", label: "Administration", description: "Members and signup policy", icon: ShieldTick },
];

export const Settings = () => {
    const { user } = useAuth();
    const [params, setParams] = useSearchParams();
    const visibleTabs = TABS.filter((item) => item.key !== "admin" || user?.isAdmin);
    const initial = (params.get("tab") as Tab) || "account";
    const [tab, setTab] = useState<Tab>(TABS.some((item) => item.key === initial) ? initial : "account");

    useEffect(() => {
        const next = params.get("tab") as Tab;
        if (next && TABS.some((item) => item.key === next)) setTab(next);
    }, [params]);

    useEffect(() => {
        if (tab === "admin" && user && !user.isAdmin) setTab("account");
    }, [tab, user]);

    const changeTab = (next: Tab) => {
        setTab(next);
        setParams({ tab: next }, { replace: true });
    };

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow="Configuration"
                title="Settings"
                description="Plan your password policy, connect MCP servers and decide how long a published post stays on your platform."
            />

            <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
                <nav className="h-fit rounded-2xl border border-secondary bg-primary p-2 lg:sticky lg:top-24">
                    {visibleTabs.map((item) => (
                        <button
                            key={item.key}
                            type="button"
                            onClick={() => changeTab(item.key)}
                            className={cx(
                                "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition",
                                tab === item.key ? "bg-brand-primary_alt text-brand-secondary" : "text-secondary hover:bg-primary_hover",
                            )}
                        >
                            <span
                                className={cx(
                                    "flex size-8 shrink-0 items-center justify-center rounded-lg",
                                    tab === item.key ? "bg-white text-brand-secondary shadow-xs" : "bg-secondary text-fg-secondary",
                                )}
                            >
                                <item.icon className="size-4" />
                            </span>
                            <span className="min-w-0">
                                <span className="block text-sm font-semibold">{item.label}</span>
                                <span className="block truncate text-xs text-tertiary">{item.description}</span>
                            </span>
                        </button>
                    ))}
                    <div className="mt-2 rounded-xl bg-gradient-to-br from-[#f9f5ff] to-[#fdf2fa] p-3">
                        <p className="text-xs font-semibold text-[#6941c6]">Recycle period</p>
                        <p className="mt-0.5 text-[11px] leading-4 text-[#6941c6]/80">
                            The day a published post reaches this period it is removed from your platform automatically.
                        </p>
                    </div>
                </nav>

                <div className="min-w-0">
                    {tab === "account" ? <AccountTab /> : null}
                    {tab === "password" ? <PasswordPolicyTab /> : null}
                    {tab === "recycle" ? <RecycleTab /> : null}
                    {tab === "mcp" ? <McpTab /> : null}
                    {tab === "api" ? <ApiTab onRecycleTab={() => changeTab("recycle")} /> : null}
                    {tab === "admin" && user?.isAdmin ? <AdminTab /> : null}
                </div>
            </div>
        </div>
    );
};

/* ------------------------------------------------------------------ *
 *  Account
 * ------------------------------------------------------------------ */

const AccountTab = () => {
    const { user, refresh } = useAuth();
    const [name, setName] = useState(user?.name ?? "");
    const [savingName, setSavingName] = useState(false);

    useEffect(() => {
        setName(user?.name ?? "");
    }, [user?.name]);

    const saveName = async () => {
        if (name.trim().length < 2) return toast.error("Please enter your full name.");
        setSavingName(true);
        try {
            await api.updateProfile(name.trim());
            await refresh();
            toast.success("Profile updated.");
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not update the profile.");
        } finally {
            setSavingName(false);
        }
    };
    const [current, setCurrent] = useState("");
    const [next, setNext] = useState("");
    const [confirm, setConfirm] = useState("");
    const [show, setShow] = useState(false);
    const [checks, setChecks] = useState<{ key: string; label: string; met: boolean; enabled: boolean }[]>([]);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!next) {
            setChecks([]);
            return;
        }
        const timer = setTimeout(() => {
            api.previewPolicy(next).then((result) => setChecks(result.checks.filter((check) => check.enabled))).catch(() => undefined);
        }, 200);
        return () => clearTimeout(timer);
    }, [next]);

    const allMet = checks.length > 0 && checks.every((check) => check.met);

    const save = async () => {
        if (!allMet) return toast.error("The new password does not meet your password policy.");
        if (next !== confirm) return toast.error("The two passwords do not match.");
        setSaving(true);
        try {
            await api.changePassword(current, next);
            toast.success("Password updated.");
            setCurrent("");
            setNext("");
            setConfirm("");
            refresh();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not change the password.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="space-y-5">
            <Card>
                <CardHeader title="Profile" subtitle="How you appear across the workspace" />
                <div className="grid gap-4 p-5 sm:grid-cols-2">
                    <div>
                        <Label htmlFor="profile-name">Full name</Label>
                        <div className="mt-1.5 flex gap-2">
                            <Input
                                id="profile-name"
                                value={name}
                                onChange={setName}
                                icon={User01}
                                className="flex-1"
                                placeholder="Your name"
                            />
                            <Button size="md" color="secondary" onClick={saveName} isLoading={savingName} isDisabled={name.trim() === user?.name}>
                                Save
                            </Button>
                        </div>
                    </div>
                    <div>
                        <Label>Email address</Label>
                        <p className="mt-1.5 rounded-lg border border-secondary bg-secondary/50 px-3 py-2 text-sm font-medium text-primary">{user?.email}</p>
                    </div>
                    <div>
                        <Label>Role</Label>
                        <p className="mt-1.5 rounded-lg border border-secondary bg-secondary/50 px-3 py-2 text-sm font-medium text-primary">
                            {user?.isAdmin ? "Workspace admin" : "Member"}
                        </p>
                    </div>
                    <div>
                        <Label>Member since</Label>
                        <p className="mt-1.5 rounded-lg border border-secondary bg-secondary/50 px-3 py-2 text-sm font-medium text-primary">
                            {formatDate(user?.createdAt)}
                        </p>
                    </div>
                    <div>
                        <Label>Last sign-in</Label>
                        <p className="mt-1.5 rounded-lg border border-secondary bg-secondary/50 px-3 py-2 text-sm font-medium text-primary">
                            {user?.lastLoginAt ? formatDateTime(user.lastLoginAt) : "—"}
                        </p>
                    </div>
                </div>
            </Card>

            <Card>
                <CardHeader title="Change password" subtitle="Validated against your workspace password policy on the server" />
                <div className="space-y-4 p-5">
                    <div className="grid gap-4 sm:grid-cols-3">
                        <div>
                            <Label htmlFor="current">Current password</Label>
                            <Input id="current" type="password" value={current} onChange={setCurrent} className="mt-1.5" icon={Lock01} />
                        </div>
                        <div>
                            <Label htmlFor="new">New password</Label>
                            <Input id="new" type={show ? "text" : "password"} value={next} onChange={setNext} className="mt-1.5" icon={Lock01} />
                        </div>
                        <div>
                            <Label htmlFor="confirm-new">Confirm new password</Label>
                            <Input
                                id="confirm-new"
                                type={show ? "text" : "password"}
                                value={confirm}
                                onChange={setConfirm}
                                className="mt-1.5"
                                icon={Lock01}
                                isInvalid={Boolean(confirm) && confirm !== next}
                            />
                        </div>
                    </div>
                    {checks.length ? (
                        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                            {checks.map((check) => (
                                <span key={check.key} className={cx("inline-flex items-center gap-1.5 text-xs", check.met ? "text-success-700" : "text-tertiary")}>
                                    <span className={cx("flex size-4 items-center justify-center rounded-full", check.met ? "bg-success-100" : "bg-tertiary")}>
                                        <Check className={cx("size-2.5 stroke-[3px]", check.met ? "text-success-700" : "text-fg-quaternary")} />
                                    </span>
                                    {check.label}
                                </span>
                            ))}
                        </div>
                    ) : null}
                    <div className="flex items-center justify-between gap-3 border-t border-secondary pt-3">
                        <button type="button" onClick={() => setShow((value) => !value)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary">
                            {show ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />} {show ? "Hide" : "Show"} passwords
                        </button>
                        <Button size="sm" color="primary" onClick={save} isLoading={saving}>
                            Update password
                        </Button>
                    </div>
                </div>
            </Card>
        </div>
    );
};

/* ------------------------------------------------------------------ *
 *  Password policy
 * ------------------------------------------------------------------ */

const PasswordPolicyTab = () => {
    const [policy, setPolicy] = useState<Policy | null>(null);
    const [saving, setSaving] = useState(false);
    const [preview, setPreview] = useState("");
    const [checks, setChecks] = useState<{ key: string; label: string; met: boolean; enabled: boolean }[]>([]);

    useEffect(() => {
        api.policy().then(({ policy: current }) => setPolicy(current)).catch((error) => toast.error(error.message));
    }, []);

    useEffect(() => {
        if (!preview) {
            setChecks([]);
            return;
        }
        const timer = setTimeout(() => {
            api.previewPolicy(preview).then((result) => setChecks(result.checks)).catch(() => undefined);
        }, 200);
        return () => clearTimeout(timer);
    }, [preview]);

    if (!policy) return <Skeleton className="h-[520px] rounded-2xl" />;

    const update = (patch: Partial<Policy>) => setPolicy({ ...policy, ...patch });

    const save = async () => {
        setSaving(true);
        try {
            const { policy: saved } = await api.savePolicy(policy);
            setPolicy(saved);
            toast.success("Password policy updated.");
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not save the policy.");
        } finally {
            setSaving(false);
        }
    };

    const strength = (() => {
        let score = 0;
        if (policy.min_length >= 8) score += 20;
        if (policy.min_length >= 12) score += 20;
        if (policy.min_length >= 16) score += 10;
        score += policy.require_upper ? 12 : 0;
        score += policy.require_lower ? 12 : 0;
        score += policy.require_number ? 12 : 0;
        score += policy.require_symbol ? 14 : 0;
        return Math.min(100, score);
    })();

    const rules: { key: keyof Policy; label: string; hint: string }[] = [
        { key: "require_upper", label: "Require an uppercase letter", hint: "A–Z" },
        { key: "require_lower", label: "Require a lowercase letter", hint: "a–z" },
        { key: "require_number", label: "Require a number", hint: "0–9" },
        { key: "require_symbol", label: "Require a symbol", hint: "!@#$" },
    ];

    return (
        <div className="space-y-5">
            <Card>
                <CardHeader
                    title="Password policy"
                    subtitle="These rules run on the server for every sign-up and password change."
                    action={
                        <span className={cx("rounded-full px-2.5 py-1 text-xs font-semibold", strength >= 80 ? "bg-success-50 text-success-700" : strength >= 55 ? "bg-warning-50 text-warning-700" : "bg-error-50 text-error-700")}>
                            {strength >= 80 ? "Strong" : strength >= 55 ? "Balanced" : "Permissive"} · {strength}%
                        </span>
                    }
                />
                <div className="space-y-6 p-5">
                    <div>
                        <div className="flex items-center justify-between">
                            <Label>Minimum length</Label>
                            <span className="rounded-lg bg-brand-primary_alt px-2 py-0.5 text-xs font-semibold text-brand-secondary">{policy.min_length} characters</span>
                        </div>
                        <input
                            type="range"
                            min={6}
                            max={32}
                            step={1}
                            value={policy.min_length}
                            onChange={(event) => update({ min_length: Number(event.target.value) })}
                            className="mt-3 h-2 w-full cursor-pointer appearance-none rounded-full bg-tertiary accent-[#7f56d9]"
                            style={{ accentColor: "#7f56d9" }}
                        />
                        <div className="mt-1 flex justify-between text-[11px] text-quaternary">
                            <span>6</span>
                            <span>12 (recommended)</span>
                            <span>32</span>
                        </div>
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-2">
                        {rules.map((rule) => (
                            <label
                                key={rule.key}
                                className={cx(
                                    "flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 transition",
                                    policy[rule.key] ? "border-brand-200 bg-brand-primary_alt/50" : "border-secondary hover:bg-primary_hover",
                                )}
                            >
                                <span>
                                    <span className="block text-sm font-semibold text-primary">{rule.label}</span>
                                    <span className="block text-xs text-tertiary">{rule.hint}</span>
                                </span>
                                <Toggle
                                    size="sm"
                                    isSelected={Boolean(policy[rule.key])}
                                    onChange={(selected) => update({ [rule.key]: selected ? 1 : 0 } as Partial<Policy>)}
                                    aria-label={rule.label}
                                />
                            </label>
                        ))}
                    </div>

                    <div className="rounded-xl border border-secondary p-4">
                        <Label>Password expiry</Label>
                        <p className="mt-0.5 text-xs text-tertiary">How long a password stays valid before the user is asked to change it.</p>
                        <div className="mt-3 flex flex-wrap gap-2">
                            {[0, 30, 60, 90, 180, 365].map((days) => (
                                <button
                                    key={days}
                                    type="button"
                                    onClick={() => update({ expiry_days: days })}
                                    className={cx(
                                        "rounded-lg border px-3 py-1.5 text-xs font-semibold transition",
                                        policy.expiry_days === days
                                            ? "border-brand-300 bg-brand-primary_alt text-brand-secondary"
                                            : "border-secondary text-secondary hover:bg-primary_hover",
                                    )}
                                >
                                    {days === 0 ? "Never" : `${days} days`}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-secondary pt-4">
                        <p className="text-xs text-tertiary">
                            Policy applies immediately to new passwords. Existing passwords are not invalidated.
                        </p>
                        <Button size="sm" color="primary" onClick={save} isLoading={saving}>
                            Save policy
                        </Button>
                    </div>
                </div>
            </Card>

            <Card>
                <CardHeader title="Live preview" subtitle="Type a password to see how these rules evaluate it" />
                <div className="grid gap-4 p-5 sm:grid-cols-2">
                    <div>
                        <Label htmlFor="policy-preview">Test password</Label>
                        <Input id="policy-preview" value={preview} onChange={setPreview} placeholder="Try a password…" className="mt-1.5" icon={Lock01} />
                    </div>
                    <div className="space-y-2 rounded-xl border border-secondary p-3">
                        {(checks.length ? checks : rules.map((rule) => ({ key: rule.key as string, label: rule.label.replace("Require", "One"), met: false, enabled: Boolean(policy[rule.key]) })))
                            .filter((check) => check.enabled)
                            .slice(0, 5)
                            .map((check) => (
                                <div key={check.key} className="flex items-center gap-2 text-xs">
                                    <span className={cx("flex size-4 items-center justify-center rounded-full", check.met ? "bg-success-100" : "bg-tertiary")}>
                                        {check.met ? <Check className="size-2.5 stroke-[3px] text-success-700" /> : <X className="size-2.5 text-fg-quaternary" />}
                                    </span>
                                    <span className={check.met ? "text-success-700" : "text-tertiary"}>{check.label}</span>
                                </div>
                            ))}
                        <div className="flex items-center gap-2 text-xs">
                            <span className={cx("flex size-4 items-center justify-center rounded-full", preview.length >= policy.min_length ? "bg-success-100" : "bg-tertiary")}>
                                {preview.length >= policy.min_length ? <Check className="size-2.5 stroke-[3px] text-success-700" /> : <X className="size-2.5 text-fg-quaternary" />}
                            </span>
                            <span className={preview.length >= policy.min_length ? "text-success-700" : "text-tertiary"}>At least {policy.min_length} characters</span>
                        </div>
                    </div>
                </div>
            </Card>
        </div>
    );
};

/* ------------------------------------------------------------------ *
 *  Recycle period (the core setting)
 * ------------------------------------------------------------------ */

const RecycleTab = () => {
    const [settings, setSettings] = useState<ApiSettings | null>(null);
    const [schedule, setSchedule] = useState<{ id: string; title: string; unpublish_at: string; days_left: number; overdue: boolean }[] | null>(null);
    const [saving, setSaving] = useState(false);
    const [dirty, setDirty] = useState(false);

    useEffect(() => {
        api.apiSettings().then(({ settings: current }) => setSettings(current)).catch((error) => toast.error(error.message));
    }, []);

    const days = settings?.recycle_period_days ?? 30;

    useEffect(() => {
        if (!settings) return;
        const timer = setTimeout(() => {
            api.previewSchedule(days)
                .then(({ posts }) => setSchedule(posts))
                .catch(() => undefined);
        }, 200);
        return () => clearTimeout(timer);
    }, [days, settings]);

    if (!settings) return <Skeleton className="h-[560px] rounded-2xl" />;

    const update = (patch: Partial<ApiSettings>) => {
        setSettings({ ...settings, ...patch });
        setDirty(true);
    };

    const save = async () => {
        setSaving(true);
        try {
            const result = await api.saveApiSettings(settings);
            setSettings(result.settings);
            setDirty(false);
            toast.success(
                `Recycle period saved: ${result.settings.recycle_period_days} days. ${result.restamped} live post(s) re-stamped${
                    result.sweep.recycled.length ? `, ${result.sweep.recycled.length} removed immediately` : ""
                }.`,
            );
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not save the recycle period.");
        } finally {
            setSaving(false);
        }
    };

    const presets = [7, 14, 30, 60, 90, 180, 365];

    return (
        <div className="space-y-5">
            <Card className="overflow-hidden">
                <div className="relative bg-gradient-to-br from-[#42307d] via-[#6941c6] to-[#c11574] p-5">
                    <div className="bg-mesh absolute inset-0 opacity-20 mix-blend-screen" />
                    <div className="relative flex flex-wrap items-end justify-between gap-4">
                        <div>
                            <p className="text-xs font-semibold uppercase tracking-wide text-white/60">API recycle period</p>
                            <h3 className="mt-1 text-display-xs font-semibold text-white">
                                {days} <span className="text-lg font-medium text-white/70">days</span>
                            </h3>
                            <p className="mt-1 max-w-lg text-sm text-white/70">
                                A published post is removed from your platform the day it reaches this period. The clock starts the moment it goes live.
                            </p>
                        </div>
                        <div className="rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-right backdrop-blur">
                            <p className="text-[11px] uppercase tracking-wide text-white/60">Removal day</p>
                            <p className="text-sm font-semibold text-white">
                                {new Date(Date.now() + days * 86400000).toLocaleDateString("en-US", { month: "long", day: "numeric" })}
                            </p>
                            <p className="text-[11px] text-white/60">for posts published today</p>
                        </div>
                    </div>
                </div>

                <div className="space-y-6 p-5">
                    <div>
                        <div className="flex flex-wrap items-end justify-between gap-3">
                            <div>
                                <Label htmlFor="recycle-days">Recycle period (days)</Label>
                                <p className="mt-0.5 text-xs text-tertiary">Anywhere from 1 to 365 days. Shorter windows keep your platform leaner.</p>
                            </div>
                            <div className="w-28">
                                <Input
                                    id="recycle-days"
                                    type="number"
                                    value={String(settings.recycle_period_days)}
                                    onChange={(value) => update({ recycle_period_days: Math.max(1, Math.min(365, Number(value) || 1)) })}
                                />
                            </div>
                        </div>
                        <input
                            type="range"
                            min={1}
                            max={365}
                            value={settings.recycle_period_days}
                            onChange={(event) => update({ recycle_period_days: Number(event.target.value) })}
                            className="mt-4 h-2 w-full cursor-pointer appearance-none rounded-full bg-tertiary"
                            style={{ accentColor: "#7f56d9" }}
                        />
                        <div className="mt-3 flex flex-wrap gap-2">
                            {presets.map((preset) => (
                                <button
                                    key={preset}
                                    type="button"
                                    onClick={() => update({ recycle_period_days: preset })}
                                    className={cx(
                                        "rounded-lg border px-2.5 py-1 text-xs font-semibold transition",
                                        settings.recycle_period_days === preset
                                            ? "border-brand-300 bg-brand-primary_alt text-brand-secondary"
                                            : "border-secondary text-secondary hover:bg-primary_hover",
                                    )}
                                >
                                    {preset}d
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                        <div className="flex items-center justify-between rounded-xl border border-secondary p-4">
                            <div>
                                <p className="text-sm font-semibold text-primary">Auto-recycle</p>
                                <p className="text-xs text-tertiary">Remove posts automatically when the period is reached</p>
                            </div>
                            <Toggle
                                size="sm"
                                isSelected={Boolean(settings.auto_recycle_enabled)}
                                onChange={(selected) => update({ auto_recycle_enabled: selected ? 1 : 0 })}
                                aria-label="Auto recycle"
                            />
                        </div>
                        <div className="rounded-xl border border-secondary p-4">
                            <div className="flex items-center justify-between gap-3">
                                <div>
                                    <p className="text-sm font-semibold text-primary">Grace period</p>
                                    <p className="text-xs text-tertiary">Days a post stays in the recycle queue before it is final</p>
                                </div>
                                <span className="rounded-lg bg-secondary px-2 py-1 text-xs font-semibold text-secondary">{settings.grace_period_days}d</span>
                            </div>
                            <input
                                type="range"
                                min={0}
                                max={14}
                                value={settings.grace_period_days}
                                onChange={(event) => update({ grace_period_days: Number(event.target.value) })}
                                className="mt-3 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-tertiary"
                                style={{ accentColor: "#7f56d9" }}
                            />
                        </div>
                    </div>

                    <div className="flex items-start gap-2 rounded-xl border border-blue-light-200 bg-blue-light-50 p-3 text-xs text-blue-light-700">
                        <InfoCircle className="mt-0.5 size-4 shrink-0" />
                        <p>
                            Saving a new period re-stamps every live post. Posts already past the new period are removed immediately by the next sweep
                            (runs every 60 seconds). Posts are never deleted — they move to <strong>My Blogs → Recycled</strong> and can be restored.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-secondary pt-4">
                        <p className="text-xs text-tertiary">
                            {dirty ? "You have unsaved changes." : `Last saved ${settings.updated_at ? relativeTime(settings.updated_at) : "just now"}.`}
                        </p>
                        <div className="flex gap-2">
                            <Button size="sm" color="secondary" onClick={() => window.location.reload()}>
                                Reset
                            </Button>
                            <Button size="sm" color="primary" onClick={save} isLoading={saving} isDisabled={!dirty}>
                                <CheckCircle className="size-4" data-icon /> Save recycle period
                            </Button>
                        </div>
                    </div>
                </div>
            </Card>

            <Card>
                <CardHeader
                    title="Recycle schedule preview"
                    subtitle={`If the period were ${days} days, these live posts leave your platform on the dates below`}
                    action={<span className="rounded-lg bg-secondary px-2 py-1 text-xs font-semibold text-secondary">{schedule?.length ?? 0} live posts</span>}
                />
                {schedule === null ? (
                    <div className="space-y-2 p-4">
                        <Skeleton className="h-10 rounded-lg" />
                        <Skeleton className="h-10 rounded-lg" />
                    </div>
                ) : schedule.length === 0 ? (
                    <p className="px-5 py-10 text-center text-sm text-tertiary">No published posts to schedule right now.</p>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[520px] text-left text-sm">
                            <thead>
                                <tr className="border-b border-secondary text-xs uppercase tracking-wide text-quaternary">
                                    <th className="px-5 py-2.5 font-medium">Post</th>
                                    <th className="px-3 py-2.5 font-medium">Removal date</th>
                                    <th className="px-3 py-2.5 font-medium">Days left</th>
                                    <th className="px-5 py-2.5 font-medium">Status</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border-secondary">
                                {schedule.slice(0, 8).map((post) => (
                                    <tr key={post.id}>
                                        <td className="max-w-[280px] truncate px-5 py-2.5 font-medium text-primary">{post.title}</td>
                                        <td className="px-3 py-2.5 text-secondary">{formatDate(post.unpublish_at)}</td>
                                        <td className="px-3 py-2.5">
                                            <div className="flex items-center gap-2">
                                                <div className="w-20">
                                                    <Meter value={Math.min(100, (post.days_left / days) * 100 || 2)} tone={post.overdue ? "orange" : "brand"} height="h-1.5" />
                                                </div>
                                                <span className="text-xs text-tertiary">{post.days_left}d</span>
                                            </div>
                                        </td>
                                        <td className="px-5 py-2.5">
                                            {post.overdue ? (
                                                <span className="rounded-full bg-error-50 px-2 py-0.5 text-xs font-semibold text-error-700">Removed on next sweep</span>
                                            ) : (
                                                <span className="rounded-full bg-success-50 px-2 py-0.5 text-xs font-semibold text-success-700">Live</span>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>
        </div>
    );
};

/* ------------------------------------------------------------------ *
 *  MCP
 * ------------------------------------------------------------------ */

const McpTab = () => {
    const [servers, setServers] = useState<McpServer[] | null>(null);
    const [open, setOpen] = useState(false);
    const [name, setName] = useState("");
    const [endpoint, setEndpoint] = useState("");
    const [transport, setTransport] = useState("http");
    const [tools, setTools] = useState("");
    const [saving, setSaving] = useState(false);

    const load = () => api.mcpServers().then(({ servers: list }) => setServers(list)).catch((error) => toast.error(error.message));
    useEffect(() => {
        load();
    }, []);

    const add = async () => {
        setSaving(true);
        try {
            await api.addMcpServer({ name, endpoint, transport, tools });
            toast.success("MCP server registered.");
            setName("");
            setEndpoint("");
            setTools("");
            setOpen(false);
            load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not register the server.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="space-y-5">
            <Card>
                <CardHeader
                    title="MCP servers"
                    subtitle="Register Model Context Protocol servers to expose tools to your automation agents."
                    action={
                        <Button size="sm" color="primary" onClick={() => setOpen(true)}>
                            <Zap className="size-4" data-icon /> Register server
                        </Button>
                    }
                />
                {servers === null ? (
                    <div className="space-y-2 p-4">
                        <Skeleton className="h-16 rounded-xl" />
                        <Skeleton className="h-16 rounded-xl" />
                    </div>
                ) : servers.length === 0 ? (
                    <p className="px-5 py-10 text-center text-sm text-tertiary">No MCP servers registered yet.</p>
                ) : (
                    <ul className="divide-y divide-border-secondary">
                        {servers.map((server) => (
                            <li key={server.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                                <span className={cx("flex size-10 items-center justify-center rounded-lg", server.enabled ? tones.teal.icon : tones.gray.icon)}>
                                    <Server01 className="size-5" />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2">
                                        <p className="text-sm font-semibold text-primary">{server.name}</p>
                                        <span className="rounded-md bg-secondary px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-tertiary">
                                            {server.transport}
                                        </span>
                                    </div>
                                    <p className="truncate font-mono text-xs text-tertiary">{server.endpoint}</p>
                                    <p className="mt-0.5 truncate text-[11px] text-quaternary">tools: {server.tools || "none"}</p>
                                </div>
                                <div className="flex items-center gap-3">
                                    <span className="hidden text-right text-[11px] text-quaternary sm:block">
                                        {server.last_ping_at ? `pinged ${relativeTime(server.last_ping_at)}` : "never pinged"}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={async () => {
                                            await api.pingMcpServer(server.id);
                                            toast.success(`${server.name} responded in 42ms.`);
                                            load();
                                        }}
                                        className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-secondary"
                                        title="Ping"
                                    >
                                        <RefreshCw03 className="size-4" />
                                    </button>
                                    <Toggle
                                        size="sm"
                                        isSelected={Boolean(server.enabled)}
                                        onChange={async (selected) => {
                                            await api.updateMcpServer(server.id, { enabled: selected ? 1 : 0 });
                                            load();
                                        }}
                                        aria-label={`Enable ${server.name}`}
                                    />
                                    <button
                                        type="button"
                                        onClick={async () => {
                                            await api.removeMcpServer(server.id);
                                            toast.success(`${server.name} removed.`);
                                            load();
                                        }}
                                        className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-error-50 hover:text-error-700"
                                        title="Remove"
                                    >
                                        <Trash01 className="size-4" />
                                    </button>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </Card>

            <Card>
                <CardHeader title="Connection snippet" subtitle="Point any MCP client at your workspace" />
                <div className="p-5">
                    <pre className="overflow-x-auto rounded-xl bg-[#101828] p-4 text-xs leading-6 text-[#d0d5dd]">
{`{
  "mcpServers": {
    "blogflow": {
      "url": "http://localhost:4000/api",
      "headers": { "x-api-key": "bf_live_…" }
    }
  }
}`}
                    </pre>
                    <p className="mt-2 text-xs text-tertiary">
                        Generate a key in the <strong>API keys</strong> tab. Keys rotate automatically at the end of your API recycle period.
                    </p>
                </div>
            </Card>

            <Modal
                isOpen={open}
                onClose={() => setOpen(false)}
                title="Register MCP server"
                description="Give the server a name, transport and endpoint."
                footer={
                    <>
                        <Button color="secondary" size="sm" onClick={() => setOpen(false)}>
                            Cancel
                        </Button>
                        <Button color="primary" size="sm" onClick={add} isLoading={saving}>
                            Register
                        </Button>
                    </>
                }
            >
                <div className="space-y-4">
                    <div>
                        <Label htmlFor="mcp-name">Name</Label>
                        <Input id="mcp-name" placeholder="Post Insights" value={name} onChange={setName} className="mt-1.5" />
                    </div>
                    <div>
                        <Label>Transport</Label>
                        <div className="mt-1.5 grid grid-cols-3 gap-2">
                            {["http", "sse", "stdio"].map((option) => (
                                <button
                                    key={option}
                                    type="button"
                                    onClick={() => setTransport(option)}
                                    className={cx(
                                        "rounded-lg border py-2 text-xs font-semibold uppercase transition",
                                        transport === option ? "border-brand-300 bg-brand-primary_alt text-brand-secondary" : "border-secondary text-secondary",
                                    )}
                                >
                                    {option}
                                </button>
                            ))}
                        </div>
                    </div>
                    <div>
                        <Label htmlFor="mcp-endpoint">Endpoint / command</Label>
                        <Input id="mcp-endpoint" placeholder="https://mcp.example.com/sse" value={endpoint} onChange={setEndpoint} className="mt-1.5" />
                    </div>
                    <div>
                        <Label htmlFor="mcp-tools">Tools (comma separated)</Label>
                        <Input id="mcp-tools" placeholder="search_web,fetch_page" value={tools} onChange={setTools} className="mt-1.5" />
                    </div>
                </div>
            </Modal>
        </div>
    );
};

/* ------------------------------------------------------------------ *
 *  API keys
 * ------------------------------------------------------------------ */

const ApiTab = ({ onRecycleTab }: { onRecycleTab: () => void }) => {
    const [keys, setKeys] = useState<ApiKey[] | null>(null);
    const [settings, setSettings] = useState<ApiSettings | null>(null);
    const [open, setOpen] = useState(false);
    const [name, setName] = useState("");
    const [scopes, setScopes] = useState<string[]>(["posts:write", "posts:read"]);
    const [saving, setSaving] = useState(false);
    const [secret, setSecret] = useState<string | null>(null);
    const [reveal, setReveal] = useState(false);
    const { copy, copied } = useCopy();

    const load = () =>
        api.apiKeys()
            .then(({ keys: list, settings: current }) => {
                setKeys(list);
                setSettings(current);
            })
            .catch((error) => toast.error(error.message));

    useEffect(() => {
        load();
    }, []);

    const create = async () => {
        setSaving(true);
        try {
            const result = await api.createKey(name, scopes);
            setSecret(result.secret);
            setName("");
            setOpen(false);
            load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not create the key.");
        } finally {
            setSaving(false);
        }
    };

    const rotate = async (key: ApiKey) => {
        try {
            const result = await api.rotateKey(key.id);
            setSecret(result.secret);
            toast.success(`${key.name} rotated.`);
            load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not rotate the key.");
        }
    };

    const revoke = async (key: ApiKey) => {
        try {
            await api.revokeKey(key.id);
            toast.success(`${key.name} revoked.`);
            load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not revoke the key.");
        }
    };

    const allScopes = ["posts:write", "posts:read", "media:write", "settings:read", "mcp:invoke"];

    return (
        <div className="space-y-5">
            <Card className="bg-gradient-to-br from-[#f9f5ff] to-white">
                <div className="flex flex-wrap items-center justify-between gap-4 p-5">
                    <div className="flex items-start gap-3">
                        <span className={cx("flex size-10 items-center justify-center rounded-lg", tones.brand.icon)}>
                            <ClockRewind className="size-5" />
                        </span>
                        <div>
                            <p className="text-sm font-semibold text-primary">API recycle period · {settings?.recycle_period_days ?? "–"} days</p>
                            <p className="text-xs text-tertiary">
                                Every key expires at the end of this period and is flagged for rotation before then. The same window controls when published
                                posts leave your platform.
                            </p>
                        </div>
                    </div>
                    <Button size="sm" color="secondary" onClick={onRecycleTab}>
                        <Sliders01 className="size-4" data-icon /> Change period
                    </Button>
                </div>
            </Card>

            <Card>
                <CardHeader
                    title="API keys"
                    subtitle="Machine-to-machine access for MCP clients, sync workers and scripts."
                    action={
                        <Button size="sm" color="primary" onClick={() => setOpen(true)}>
                            <Key01 className="size-4" data-icon /> Create key
                        </Button>
                    }
                />
                {keys === null ? (
                    <div className="space-y-2 p-4">
                        <Skeleton className="h-14 rounded-xl" />
                        <Skeleton className="h-14 rounded-xl" />
                    </div>
                ) : (
                    <ul className="divide-y divide-border-secondary">
                        {keys.map((key) => {
                            const pct = settings ? Math.max(0, Math.min(100, (key.days_left / settings.recycle_period_days) * 100)) : 0;
                            return (
                                <li key={key.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                                    <span
                                        className={cx(
                                            "flex size-10 items-center justify-center rounded-lg",
                                            key.state === "active" ? tones.green.icon : key.state === "rotating" ? tones.orange.icon : tones.gray.icon,
                                        )}
                                    >
                                        <Key01 className="size-5" />
                                    </span>
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <p className="text-sm font-semibold text-primary">{key.name}</p>
                                            <StatusPill status={key.state} />
                                        </div>
                                        <p className="font-mono text-xs text-tertiary">{key.prefix}••••••••••••••••</p>
                                        <p className="mt-0.5 text-[11px] text-quaternary">
                                            created {formatDate(key.created_at)} · expires {formatDate(key.expires_at)} · {key.scopes}
                                        </p>
                                    </div>
                                    <div className="hidden w-28 sm:block">
                                        <Meter value={pct} tone={key.state === "active" ? "green" : key.state === "rotating" ? "orange" : "gray"} height="h-1.5" />
                                        <p className="mt-1 text-[11px] text-tertiary">
                                            {key.state === "revoked" ? "revoked" : key.days_left > 0 ? `${key.days_left}d left` : "expired"}
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-1">
                                        <button
                                            type="button"
                                            onClick={() => rotate(key)}
                                            title="Rotate"
                                            className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-secondary"
                                        >
                                            <RefreshCw03 className="size-4" />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => revoke(key)}
                                            title="Revoke"
                                            className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-error-50 hover:text-error-700"
                                        >
                                            <Trash01 className="size-4" />
                                        </button>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </Card>

            {secret ? (
                <Card className="border-success-200 bg-success-50/50">
                    <div className="flex flex-wrap items-start justify-between gap-3 p-5">
                        <div className="min-w-0">
                            <p className="flex items-center gap-2 text-sm font-semibold text-success-700">
                                <ShieldTick className="size-4" /> Copy your new secret now
                            </p>
                            <p className="text-xs text-success-700/80">This is the only time the full key is shown.</p>
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                                <code className="max-w-full overflow-x-auto rounded-lg border border-success-200 bg-white px-3 py-2 font-mono text-xs text-secondary">
                                    {reveal ? secret : `${secret.slice(0, 16)}${"•".repeat(24)}`}
                                </code>
                                <button type="button" onClick={() => setReveal((value) => !value)} className="rounded-md p-1.5 text-success-700 hover:bg-white">
                                    {reveal ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => copy(secret)}
                                    className="inline-flex items-center gap-1.5 rounded-md bg-white px-2 py-1 text-xs font-semibold text-success-700"
                                >
                                    <Copy01 className="size-3.5" /> {copied ? "Copied" : "Copy"}
                                </button>
                            </div>
                        </div>
                        <button type="button" onClick={() => setSecret(null)} className="rounded-md p-1.5 text-success-700 hover:bg-white">
                            <X className="size-4" />
                        </button>
                    </div>
                </Card>
            ) : null}

            <Modal
                isOpen={open}
                onClose={() => setOpen(false)}
                title="Create API key"
                description={`The key expires after ${settings?.recycle_period_days ?? 30} days, per your API recycle period.`}
                footer={
                    <>
                        <Button color="secondary" size="sm" onClick={() => setOpen(false)}>
                            Cancel
                        </Button>
                        <Button color="primary" size="sm" onClick={create} isLoading={saving} isDisabled={name.trim().length < 3}>
                            Create key
                        </Button>
                    </>
                }
            >
                <div className="space-y-4">
                    <div>
                        <Label htmlFor="key-name">Key name</Label>
                        <Input id="key-name" placeholder="Production publisher" value={name} onChange={setName} className="mt-1.5" />
                    </div>
                    <div>
                        <Label>Scopes</Label>
                        <div className="mt-1.5 space-y-1.5">
                            {allScopes.map((scope) => (
                                <label key={scope} className="flex items-center justify-between rounded-lg border border-secondary px-3 py-2">
                                    <span className="font-mono text-xs text-secondary">{scope}</span>
                                    <Checkbox
                                        size="sm"
                                        isSelected={scopes.includes(scope)}
                                        onChange={(selected) => setScopes(selected ? [...scopes, scope] : scopes.filter((item) => item !== scope))}
                                        aria-label={scope}
                                    />
                                </label>
                            ))}
                        </div>
                    </div>
                    <div className="flex items-start gap-2 rounded-xl bg-warning-50 p-3 text-xs text-warning-700">
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                        Keys are stored hashed. Rotate at least once per recycle period and revoke anything unused.
                    </div>
                </div>
            </Modal>
        </div>
    );
};

/* ------------------------------------------------------------------ *
 *  Administration (admin only)
 * ------------------------------------------------------------------ */

const AdminTab = () => {
    const { user, refresh } = useAuth();
    const [policy, setPolicy] = useState<Policy | null>(null);
    const [members, setMembers] = useState<Member[]>([]);
    const [loading, setLoading] = useState(true);
    const [savingPolicy, setSavingPolicy] = useState(false);
    const [preview, setPreview] = useState("");
    const [checks, setChecks] = useState<{ key: string; label: string; met: boolean; enabled: boolean }[]>([]);

    const [newMember, setNewMember] = useState({ name: "", email: "", password: "", role: "user" });
    const [adding, setAdding] = useState(false);
    const [resetFor, setResetFor] = useState<Member | null>(null);
    const [resetPassword, setResetPassword] = useState("");

    const load = async () => {
        try {
            const [policyResult, memberResult] = await Promise.all([api.adminPolicy(), api.members()]);
            setPolicy(policyResult.policy);
            setMembers(memberResult.users);
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not load the administration data.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        load();
    }, []);

    useEffect(() => {
        if (!preview) {
            setChecks([]);
            return;
        }
        const timer = setTimeout(() => {
            api.previewSignup(preview).then((result) => setChecks(result.checks)).catch(() => undefined);
        }, 200);
        return () => clearTimeout(timer);
    }, [preview]);

    if (loading || !policy) return <Skeleton className="h-[520px] rounded-2xl" />;

    const update = (patch: Partial<Policy>) => setPolicy({ ...policy, ...patch });

    const savePolicy = async () => {
        setSavingPolicy(true);
        try {
            const { policy: saved } = await api.saveAdminPolicy(policy);
            setPolicy(saved);
            toast.success("Workspace policy saved. It applies to every new signup.");
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not save the policy.");
        } finally {
            setSavingPolicy(false);
        }
    };

    const addMember = async () => {
        if (newMember.name.trim().length < 2) return toast.error("Enter the person's full name.");
        if (!newMember.email.includes("@")) return toast.error("Enter a valid email address.");
        setAdding(true);
        try {
            await api.addMember({ ...newMember, name: newMember.name.trim(), email: newMember.email.trim() });
            toast.success(`${newMember.email.trim()} can now sign in. Share the starting password securely.`);
            setNewMember({ name: "", email: "", password: "", role: "user" });
            await load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not create the account.");
        } finally {
            setAdding(false);
        }
    };

    const toggleMember = async (member: Member) => {
        try {
            await api.updateMember(member.id, { disabled: !member.disabled_at });
            toast.success(member.disabled_at ? `${member.email} re-enabled.` : `${member.email} disabled and signed out.`);
            await load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not update the account.");
        }
    };

    const changeRole = async (member: Member, role: string) => {
        try {
            await api.updateMember(member.id, { role });
            toast.success(`${member.email} is now ${role === "admin" ? "an admin" : "a member"}.`);
            await load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not change the role.");
        }
    };

    const submitReset = async () => {
        if (!resetFor) return;
        try {
            await api.resetMemberPassword(resetFor.id, resetPassword);
            toast.success(`Password reset for ${resetFor.email}. All their sessions were signed out.`);
            setResetFor(null);
            setResetPassword("");
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not reset the password.");
        }
    };

    const toggle = (key: "require_upper" | "require_lower" | "require_number" | "require_symbol") =>
        update({ [key]: policy[key] ? 0 : 1 } as Partial<Policy>);

    return (
        <div className="space-y-5">
            <Card>
                <CardHeader
                    title="Workspace password policy"
                    subtitle="Enforced by the server on every signup and password change"
                />
                <div className="space-y-5 p-5">
                    <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                            <Label htmlFor="admin-min">Minimum length</Label>
                            <Input
                                id="admin-min"
                                type="number"
                                value={String(policy.min_length)}
                                onChange={(value) => update({ min_length: Number(value) })}
                                className="mt-1.5"
                            />
                            <p className="mt-1 text-xs text-quaternary">8 – 64 characters.</p>
                        </div>
                        <div>
                            <Label htmlFor="admin-expiry">Expire passwords after (days)</Label>
                            <Input
                                id="admin-expiry"
                                type="number"
                                value={String(policy.expiry_days)}
                                onChange={(value) => update({ expiry_days: Number(value) })}
                                className="mt-1.5"
                            />
                            <p className="mt-1 text-xs text-quaternary">0 = never expires. Users are warned before it lapses.</p>
                        </div>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                        {(
                            [
                                ["require_upper", "Require an uppercase letter"],
                                ["require_lower", "Require a lowercase letter"],
                                ["require_number", "Require a number"],
                                ["require_symbol", "Require a symbol"],
                            ] as const
                        ).map(([key, label]) => (
                            <label
                                key={key}
                                className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-secondary px-3 py-2.5"
                            >
                                <span className="text-sm text-secondary">{label}</span>
                                <Checkbox isSelected={Boolean(policy[key])} onChange={() => toggle(key)} size="sm" />
                            </label>
                        ))}
                    </div>
                    <div className="rounded-xl border border-secondary bg-secondary/40 p-3">
                        <Label htmlFor="admin-preview">Try a password</Label>
                        <Input
                            id="admin-preview"
                            type="text"
                            value={preview}
                            onChange={setPreview}
                            placeholder="Type to test the rules"
                            className="mt-1.5"
                            icon={Lock01}
                        />
                        {checks.length ? (
                            <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
                                {checks.map((check) => (
                                    <li key={check.key} className="flex items-center gap-1.5 text-xs">
                                        <span
                                            className={cx(
                                                "flex size-4 items-center justify-center rounded-full",
                                                check.met ? "bg-success-100" : "bg-tertiary",
                                            )}
                                        >
                                            <Check className={cx("size-2.5 stroke-[3px]", check.met ? "text-success-700" : "text-fg-quaternary")} />
                                        </span>
                                        <span className={check.met ? "text-secondary" : "text-tertiary"}>{check.label}</span>
                                    </li>
                                ))}
                            </ul>
                        ) : null}
                    </div>
                    <div className="flex justify-end border-t border-secondary pt-4">
                        <Button size="sm" color="primary" onClick={savePolicy} isLoading={savingPolicy}>
                            Save workspace policy
                        </Button>
                    </div>
                </div>
            </Card>

            <Card>
                <CardHeader title="Add an account" subtitle="Creates a member who can sign in immediately" />
                <div className="grid gap-4 p-5 sm:grid-cols-2">
                    <div>
                        <Label htmlFor="m-name">Full name</Label>
                        <Input id="m-name" value={newMember.name} onChange={(value) => setNewMember({ ...newMember, name: value })} className="mt-1.5" />
                    </div>
                    <div>
                        <Label htmlFor="m-email">Email address</Label>
                        <Input
                            id="m-email"
                            type="email"
                            value={newMember.email}
                            onChange={(value) => setNewMember({ ...newMember, email: value })}
                            className="mt-1.5"
                            icon={Mail01}
                        />
                    </div>
                    <div>
                        <Label htmlFor="m-password">Starting password</Label>
                        <Input
                            id="m-password"
                            type="text"
                            value={newMember.password}
                            onChange={(value) => setNewMember({ ...newMember, password: value })}
                            className="mt-1.5"
                            icon={Lock01}
                            placeholder="Meets the workspace policy"
                        />
                    </div>
                    <div>
                        <Label htmlFor="m-role">Role</Label>
                        <select
                            id="m-role"
                            value={newMember.role}
                            onChange={(event) => setNewMember({ ...newMember, role: event.target.value })}
                            className="mt-1.5 w-full rounded-lg border border-secondary bg-primary px-3 py-2 text-sm text-primary"
                        >
                            <option value="user">Member</option>
                            <option value="admin">Admin</option>
                        </select>
                    </div>
                    <div className="flex items-center justify-between gap-3 border-t border-secondary pt-4 sm:col-span-2">
                        <p className="text-xs text-quaternary">
                            The person should change this password after signing in. It is stored only as a scrypt hash.
                        </p>
                        <Button size="sm" color="primary" onClick={addMember} isLoading={adding}>
                            Create account
                        </Button>
                    </div>
                </div>
            </Card>

            <Card>
                <CardHeader title={`Members (${members.length})`} subtitle="Roles, access, and password resets" />
                <div className="divide-y divide-border-secondary">
                    {members.map((member) => (
                        <div key={member.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-semibold text-primary">
                                    {member.name}
                                    {member.id === user?.id ? <span className="ml-2 text-xs font-normal text-quaternary">(you)</span> : null}
                                </p>
                                <p className="truncate text-xs text-tertiary">{member.email}</p>
                            </div>
                            <StatusPill status={member.disabled_at ? "disabled" : member.role} />
                            <span className="hidden text-xs text-quaternary sm:block">
                                {member.last_login_at ? `last seen ${relativeTime(member.last_login_at)}` : "never signed in"}
                            </span>
                            <select
                                value={member.role}
                                disabled={member.id === user?.id}
                                onChange={(event) => changeRole(member, event.target.value)}
                                className="rounded-lg border border-secondary bg-primary px-2 py-1.5 text-xs text-secondary disabled:opacity-50"
                            >
                                <option value="user">Member</option>
                                <option value="admin">Admin</option>
                            </select>
                            <Button size="sm" color="secondary" onClick={() => setResetFor(member)}>
                                <Key01 className="size-3.5" data-icon /> Reset
                            </Button>
                            <Button
                                size="sm"
                                color="secondary"
                                isDisabled={member.id === user?.id}
                                onClick={() => toggleMember(member)}
                            >
                                {member.disabled_at ? "Enable" : "Disable"}
                            </Button>
                        </div>
                    ))}
                </div>
            </Card>

            <Modal isOpen={Boolean(resetFor)} onClose={() => setResetFor(null)} title={`Reset password for ${resetFor?.email ?? ""}`}>
                <div className="space-y-4">
                    <div>
                        <Label htmlFor="reset-password">New password</Label>
                        <Input
                            id="reset-password"
                            type="text"
                            value={resetPassword}
                            onChange={setResetPassword}
                            className="mt-1.5"
                            icon={Lock01}
                            placeholder="Must meet that account's policy"
                        />
                    </div>
                    <p className="text-xs text-quaternary">
                        This signs the person out of every device. Share the new password over a secure channel.
                    </p>
                    <div className="flex justify-end gap-2">
                        <Button size="sm" color="secondary" onClick={() => setResetFor(null)}>
                            Cancel
                        </Button>
                        <Button size="sm" color="primary" onClick={submitReset} isDisabled={resetPassword.length < 8}>
                            Reset password
                        </Button>
                    </div>
                </div>
            </Modal>

            <p className="text-xs text-quaternary">
                Signed in as {user?.email}. At least one admin must stay active; you cannot demote or disable your own account.
            </p>
            <button type="button" onClick={() => refresh()} className="sr-only">
                refresh
            </button>
        </div>
    );
};
