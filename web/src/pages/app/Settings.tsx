import Slider from "@mui/material/Slider";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import CheckIcon from "@mui/icons-material/Check";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import HistoryIcon from "@mui/icons-material/History";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import VisibilityIcon from "@mui/icons-material/Visibility";
import VisibilityOffIcon from "@mui/icons-material/VisibilityOff";
import InfoIcon from "@mui/icons-material/Info";
import VpnKeyIcon from "@mui/icons-material/VpnKey";
import LockIcon from "@mui/icons-material/Lock";
import MailIcon from "@mui/icons-material/Mail";
import RefreshIcon from "@mui/icons-material/Refresh";
import DnsIcon from "@mui/icons-material/Dns";
import ShieldIcon from "@mui/icons-material/Shield";
import VerifiedUserIcon from "@mui/icons-material/VerifiedUser";
import TuneIcon from "@mui/icons-material/Tune";
import DeleteIcon from "@mui/icons-material/Delete";
import PersonIcon from "@mui/icons-material/Person";
import CloseIcon from "@mui/icons-material/Close";
import FlashOnIcon from "@mui/icons-material/FlashOn";

import { Button } from "@/components/base/buttons/button";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Input } from "@/components/base/input/input";
import { Label } from "@/components/base/input/label";
import { Toggle } from "@/components/base/toggle/toggle";
import { Card, CardHeader, PageHeader, Skeleton, StatusPill } from "@/components/app/ui";
import { Meter, tones } from "@/components/app/widgets";
import { Modal } from "@/components/app/Modal";
import { api, type ApiKey, type ApiSettings, type Invite, type McpServer } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate, formatDateTime, relativeTime, useCopy } from "@/lib/format";
import { cx } from "@/utils/cx";

type Tab = "account" | "recycle" | "mcp" | "api";

const TABS: { key: Tab; label: string; icon: typeof ShieldIcon }[] = [
    { key: "account", label: "Account", icon: PersonIcon },
    { key: "recycle", label: "API recycle period", icon: HistoryIcon },
    { key: "mcp", label: "MCP servers", icon: DnsIcon },
    { key: "api", label: "API keys", icon: VpnKeyIcon },
];

export const Settings = () => {
    const [params, setParams] = useSearchParams();
    const initial = (params.get("tab") as Tab) || "account";
    const [tab, setTab] = useState<Tab>(TABS.some((item) => item.key === initial) ? initial : "account");

    useEffect(() => {
        const next = params.get("tab") as Tab;
        if (next && TABS.some((item) => item.key === next)) setTab(next);
    }, [params]);

    const changeTab = (next: Tab) => {
        setTab(next);
        setParams({ tab: next }, { replace: true });
    };

    return (
        <div className="space-y-6">
            <PageHeader
                title="Settings"
            />

            <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
                <nav className="h-fit rounded-2xl border border-secondary bg-primary p-2 lg:sticky lg:top-24">
                    {TABS.map((item) => (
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
                            <span className="block text-sm font-semibold">{item.label}</span>
                        </button>
                    ))}
                </nav>

                <div className="min-w-0">
                    {tab === "account" ? <AccountTab /> : null}
                    {tab === "recycle" ? <RecycleTab /> : null}
                    {tab === "mcp" ? <McpTab /> : null}
                    {tab === "api" ? <ApiTab onRecycleTab={() => changeTab("recycle")} /> : null}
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

    const [inviteEmail, setInviteEmail] = useState("");
    const [inviting, setInviting] = useState(false);
    const [invites, setInvites] = useState<Invite[]>([]);
    const [invitesEnabled, setInvitesEnabled] = useState(true);

    const loadInvites = useCallback(() => {
        api.invites()
            .then((result) => {
                setInvites(result.invites);
                setInvitesEnabled(result.enabled);
            })
            .catch(() => undefined);
    }, []);

    useEffect(() => {
        setName(user?.name ?? "");
    }, [user?.name]);

    useEffect(() => {
        loadInvites();
    }, [loadInvites]);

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

    const sendInvite = async () => {
        const email = inviteEmail.trim();
        if (!email.includes("@")) return toast.error("Enter a valid email address.");
        setInviting(true);
        try {
            await api.sendInvite(email);
            toast.success(`Invite sent to ${email}. They will set their password from the Supabase email.`);
            setInviteEmail("");
            loadInvites();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not send the invite.");
        } finally {
            setInviting(false);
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
                            <Input id="profile-name" value={name} onChange={setName} icon={PersonIcon} className="flex-1" placeholder="Your name" />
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
                <div className="flex items-start gap-2 border-t border-secondary px-5 py-3 text-xs text-tertiary">
                    <LockIcon className="mt-0.5 size-3.5 shrink-0" />
                    <span>
                        Your email and password are managed by Supabase Auth. Use “Forgot password?” on the sign-in page to reset the password.
                    </span>
                </div>
            </Card>

            <Card>
                <CardHeader
                    title="People"
                    subtitle=""
                    action={
                        <span className={cx("rounded-full px-2.5 py-1 text-xs font-semibold", invitesEnabled ? "bg-success-50 text-success-700" : "bg-warning-50 text-warning-700")}>
                            {invitesEnabled ? "Invites enabled" : "Invites need a service key"}
                        </span>
                    }
                />
                <div className="space-y-4 p-5">
                    <div className="flex flex-col gap-2 sm:flex-row">
                        <Input
                            id="invite-email"
                            type="email"
                            value={inviteEmail}
                            onChange={setInviteEmail}
                            placeholder="teammate@company.com"
                            icon={MailIcon}
                            className="flex-1"
                        />
                        <Button size="md" color="primary" onClick={sendInvite} isLoading={inviting} isDisabled={!invitesEnabled || !inviteEmail.trim()}>
                            Send invite
                        </Button>
                    </div>
                    {!invitesEnabled ? (
                        <p className="text-xs text-warning-700">
                            Set <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code> on the server so the app can send invites.
                        </p>
                    ) : null}

                    {invites.length ? (
                        <div className="divide-y divide-border-secondary rounded-xl border border-secondary">
                            {invites.map((invite) => (
                                <div key={invite.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                                    <span className="truncate text-sm text-secondary">{invite.email}</span>
                                    <span className="flex items-center gap-3">
                                        <StatusPill status={invite.status} />
                                        <span className="text-xs text-quaternary">{relativeTime(invite.invited_at)}</span>
                                    </span>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <p className="text-xs text-quaternary">No invites sent from this workspace yet.</p>
                    )}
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
            <Card>
                <div className="flex flex-wrap items-end justify-between gap-4 p-5">
                    <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.1em] text-quaternary">Recycle period</p>
                        <h3 className="mt-1 text-2xl font-semibold text-primary">
                            {days} <span className="text-base font-medium text-tertiary">days</span>
                        </h3>
                    </div>
                    <div className="rounded-lg border border-secondary bg-secondary_alt px-3 py-2 text-right">
                        <p className="text-[11px] uppercase tracking-[0.08em] text-quaternary">Removal day</p>
                        <p className="text-sm font-semibold text-primary">
                            {new Date(Date.now() + days * 86400000).toLocaleDateString("en-US", { month: "long", day: "numeric" })}
                        </p>
                    </div>
                </div>

                <div className="space-y-6 p-5">
                    <div>
                        <div className="flex flex-wrap items-end justify-between gap-3">
                            <div>
                                <Label htmlFor="recycle-days">Recycle period (days)</Label>
                                <p className="mt-0.5 text-xs text-tertiary"></p>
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
                        <Slider
                            min={1}
                            max={365}
                            value={settings.recycle_period_days}
                            onChange={(_event, value) => update({ recycle_period_days: Number(value) })}
                            aria-label="Recycle period"
                            sx={{ mt: 2 }}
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
                            <Slider
                                min={0}
                                max={14}
                                value={settings.grace_period_days}
                                onChange={(_event, value) => update({ grace_period_days: Number(value) })}
                                aria-label="Grace period"
                                sx={{ mt: 2 }}
                            />
                        </div>
                    </div>

                    <div className="flex items-start gap-2 rounded-xl border border-blue-light-200 bg-blue-light-50 p-3 text-xs text-blue-light-700">
                        <InfoIcon className="mt-0.5 size-4 shrink-0" />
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
                                <CheckCircleIcon className="size-4" data-icon /> Save recycle period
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
                        <Table className="w-full min-w-[520px] text-left text-sm" size="small">
                            <TableHead>
                                <TableRow className="border-b border-secondary text-xs uppercase tracking-wide text-quaternary">
                                    <TableCell component="th" className="font-medium" sx={{ px: 20.0, py: 10.0 }}>Post</TableCell>
                                    <TableCell component="th" className="font-medium" sx={{ px: 12.0, py: 10.0 }}>Removal date</TableCell>
                                    <TableCell component="th" className="font-medium" sx={{ px: 12.0, py: 10.0 }}>Days left</TableCell>
                                    <TableCell component="th" className="font-medium" sx={{ px: 20.0, py: 10.0 }}>Status</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody className="divide-y divide-border-secondary">
                                {schedule.slice(0, 8).map((post) => (
                                    <TableRow key={post.id}>
                                        <TableCell className="max-w-[280px] truncate font-medium text-primary" sx={{ px: 20.0, py: 10.0 }}>{post.title}</TableCell>
                                        <TableCell className="text-secondary" sx={{ px: 12.0, py: 10.0 }}>{formatDate(post.unpublish_at)}</TableCell>
                                        <TableCell sx={{ px: 12.0, py: 10.0 }}>
                                            <div className="flex items-center gap-2">
                                                <div className="w-20">
                                                    <Meter value={Math.min(100, (post.days_left / days) * 100 || 2)} tone={post.overdue ? "orange" : "brand"} height="h-1.5" />
                                                </div>
                                                <span className="text-xs text-tertiary">{post.days_left}d</span>
                                            </div>
                                        </TableCell>
                                        <TableCell sx={{ px: 20.0, py: 10.0 }}>
                                            {post.overdue ? (
                                                <span className="rounded-full bg-error-50 px-2 py-0.5 text-xs font-semibold text-error-700">Removed on next sweep</span>
                                            ) : (
                                                <span className="rounded-full bg-success-50 px-2 py-0.5 text-xs font-semibold text-success-700">Live</span>
                                            )}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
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
                    subtitle=""
                    action={
                        <Button size="sm" color="primary" onClick={() => setOpen(true)}>
                            <FlashOnIcon className="size-4" data-icon /> Register server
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
                                    <DnsIcon className="size-5" />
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
                                        <RefreshIcon className="size-4" />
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
                                        <DeleteIcon className="size-4" />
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
            <Card>
                <div className="flex flex-wrap items-center justify-between gap-4 p-5">
                    <div className="flex items-start gap-3">
                        <span className={cx("flex size-10 items-center justify-center rounded-lg", tones.brand.icon)}>
                            <HistoryIcon className="size-5" />
                        </span>
                        <div>
                            <p className="text-sm font-semibold text-primary">API recycle period · {settings?.recycle_period_days ?? "–"} days</p>
                            <p className="text-xs text-tertiary">Keys expire at the end of this period.</p>
                        </div>
                    </div>
                    <Button size="sm" color="secondary" onClick={onRecycleTab}>
                        <TuneIcon className="size-4" data-icon /> Change period
                    </Button>
                </div>
            </Card>

            <Card>
                <CardHeader
                    title="API keys"
                    subtitle=""
                    action={
                        <Button size="sm" color="primary" onClick={() => setOpen(true)}>
                            <VpnKeyIcon className="size-4" data-icon /> Create key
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
                                        <VpnKeyIcon className="size-5" />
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
                                            <RefreshIcon className="size-4" />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => revoke(key)}
                                            title="Revoke"
                                            className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-error-50 hover:text-error-700"
                                        >
                                            <DeleteIcon className="size-4" />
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
                                <VerifiedUserIcon className="size-4" /> Copy your new secret now
                            </p>
                            <p className="text-xs text-success-700/80">This is the only time the full key is shown.</p>
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                                <code className="max-w-full overflow-x-auto rounded-lg border border-success-200 bg-white px-3 py-2 font-mono text-xs text-secondary">
                                    {reveal ? secret : `${secret.slice(0, 16)}${"•".repeat(24)}`}
                                </code>
                                <button type="button" onClick={() => setReveal((value) => !value)} className="rounded-md p-1.5 text-success-700 hover:bg-white">
                                    {reveal ? <VisibilityOffIcon className="size-4" /> : <VisibilityIcon className="size-4" />}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => copy(secret)}
                                    className="inline-flex items-center gap-1.5 rounded-md bg-white px-2 py-1 text-xs font-semibold text-success-700"
                                >
                                    <ContentCopyIcon className="size-3.5" /> {copied ? "Copied" : "Copy"}
                                </button>
                            </div>
                        </div>
                        <button type="button" onClick={() => setSecret(null)} className="rounded-md p-1.5 text-success-700 hover:bg-white">
                            <CloseIcon className="size-4" />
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
                        <WarningAmberIcon className="mt-0.5 size-3.5 shrink-0" />
                        Keys are stored hashed.
                    </div>
                </div>
            </Modal>
        </div>
    );
};
