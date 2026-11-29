import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Slider from "@mui/material/Slider";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import DeleteIcon from "@mui/icons-material/Delete";
import RefreshIcon from "@mui/icons-material/Refresh";
import VisibilityIcon from "@mui/icons-material/Visibility";
import VisibilityOffIcon from "@mui/icons-material/VisibilityOff";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Card, CardHeader, PageHeader, SectionHeading, Skeleton, StatusPill } from "@/components/app/ui";
import { Modal } from "@/components/app/Modal";
import { api, type ApiEndpoint, type ApiKey, type Invite, type McpClient, type McpOAuthClient, type McpServer, type PublishSettings, type RotationChoice } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate, formatDateTime, relativeTime, useCopy } from "@/lib/format";
import { cx } from "@/utils/cx";

type Tab = "account" | "publishing" | "mcp" | "api";

/**
 * The recycle period is a publishing rule — how long a post stays live on the
 * application it was published to — so it lives under Publishing, never under
 * the API.
 */
const TABS: { key: Tab; label: string }[] = [
    { key: "account", label: "Account" },
    { key: "publishing", label: "Publishing" },
    { key: "mcp", label: "MCP servers" },
    { key: "api", label: "API keys" },
];

/** A labelled value line — one flat row, no nested box. */
const Row = ({ label, value }: { label: string; value: React.ReactNode }) => (
    <Box sx={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 2, py: 1, borderBottom: "1px solid", borderColor: "divider" }}>
        <Typography variant="body2" color="text.secondary">
            {label}
        </Typography>
        <Typography variant="body2" sx={{ fontWeight: 500, textAlign: "right", minWidth: 0, overflowWrap: "anywhere" }}>
            {value}
        </Typography>
    </Box>
);

export const Settings = () => {
    const [params, setParams] = useSearchParams();
    const initial = (params.get("tab") as Tab) || "account";
    const [tab, setTab] = useState<Tab>(TABS.some((item) => item.key === initial) ? initial : "account");

    useEffect(() => {
        const next = params.get("tab") as Tab;
        if (next && TABS.some((item) => item.key === next)) setTab(next);
        // "recycle" was the old name for the publishing policy.
        if (next === ("recycle" as Tab)) setTab("publishing");
    }, [params]);

    const changeTab = (next: Tab) => {
        setTab(next);
        setParams({ tab: next }, { replace: true });
    };

    return (
        <Stack spacing={2}>
            <PageHeader title="Settings" />

            {/* One tab strip on a hairline rule: the only navigation shape here. */}
            <Box sx={{ display: "flex", gap: 0.5, overflowX: "auto", borderBottom: "1px solid", borderColor: "divider" }}>
                {TABS.map((item) => (
                    <Button
                        key={item.key}
                        onClick={() => changeTab(item.key)}
                        disableRipple
                        sx={{
                            flexShrink: 0,
                            px: 1.5,
                            py: 1.25,
                            minHeight: 42,
                            borderRadius: 0,
                            color: tab === item.key ? "text.primary" : "text.secondary",
                            borderBottom: "2px solid",
                            borderColor: tab === item.key ? "primary.main" : "transparent",
                        }}
                    >
                        {item.label}
                    </Button>
                ))}
            </Box>

            {tab === "account" ? <AccountTab /> : null}
            {tab === "publishing" ? <PublishTab /> : null}
            {tab === "mcp" ? <McpTab /> : null}
            {tab === "api" ? <ApiTab /> : null}
        </Stack>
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
            toast.success(`Invite sent to ${email}.`);
            setInviteEmail("");
            loadInvites();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not send the invite.");
        } finally {
            setInviting(false);
        }
    };

    return (
        <Stack spacing={2}>
            <Card>
                <CardHeader title="Profile" />
                <Stack spacing={2} sx={{ p: 2.5 }}>
                    <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
                        <TextField label="Full name" value={name} onChange={(event) => setName(event.target.value)} />
                        <TextField label="Email address" value={user?.email ?? ""} disabled />
                    </Box>
                    <Button onClick={saveName} disabled={savingName || name.trim() === user?.name} sx={{ alignSelf: "flex-start" }}>
                        {savingName ? "Saving…" : "Save name"}
                    </Button>
                    <Box sx={{ pt: 1 }}>
                        <Row label="Member since" value={formatDate(user?.createdAt)} />
                        <Row label="Last sign-in" value={user?.lastLoginAt ? formatDateTime(user.lastLoginAt) : "—"} />
                    </Box>
                </Stack>
            </Card>

            <Card>
                <CardHeader
                    title="People"
                    action={<StatusPill status={invitesEnabled ? "active" : "pending"} />}
                />
                <Stack spacing={2} sx={{ p: 2.5 }}>
                    <Box sx={{ display: "flex", flexDirection: { xs: "column", sm: "row" }, gap: 1 }}>
                        <TextField
                            type="email"
                            label="Invite by email"
                            value={inviteEmail}
                            onChange={(event) => setInviteEmail(event.target.value)}
                            sx={{ flex: 1 }}
                        />
                        <Button variant="contained" onClick={sendInvite} disabled={inviting || !invitesEnabled || !inviteEmail.trim()} sx={{ alignSelf: { xs: "stretch", sm: "center" }, height: 40 }}>
                            {inviting ? "Sending…" : "Send invite"}
                        </Button>
                    </Box>

                    {invites.length ? (
                        invites.map((invite) => (
                            <Box key={invite.id} sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, py: 1, borderTop: "1px solid", borderColor: "divider" }}>
                                <Typography variant="body2" noWrap>
                                    {invite.email}
                                </Typography>
                                <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                                    <StatusPill status={invite.status} />
                                    <Typography variant="caption" color="text.secondary">
                                        {relativeTime(invite.invited_at)}
                                    </Typography>
                                </Box>
                            </Box>
                        ))
                    ) : (
                        <Typography variant="body2" color="text.secondary">
                            No invites sent from this workspace yet.
                        </Typography>
                    )}
                </Stack>
            </Card>
        </Stack>
    );
};

/* ------------------------------------------------------------------ *
 *  Publishing — the recycle period for published applications
 * ------------------------------------------------------------------ */

const PRESETS = [7, 14, 30, 60, 90, 180, 365];

const PublishTab = () => {
    const [settings, setSettings] = useState<PublishSettings | null>(null);
    const [schedule, setSchedule] = useState<{ id: string; title: string; unpublish_at: string; days_left: number; overdue: boolean }[] | null>(null);
    const [saving, setSaving] = useState(false);
    const [dirty, setDirty] = useState(false);

    useEffect(() => {
        api.publishSettings()
            .then(({ settings: current }) => setSettings(current))
            .catch((error) => toast.error(error.message));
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

    if (!settings) {
        return (
            <Card>
                <CardHeader title="Recycle period" />
                <Stack spacing={1.5} sx={{ p: 2.5 }}>
                    <Skeleton className="h-7 w-40" />
                    <Skeleton className="h-11 w-full" />
                    <Skeleton className="h-8 w-full" />
                </Stack>
            </Card>
        );
    }

    const update = (patch: Partial<PublishSettings>) => {
        setSettings({ ...settings, ...patch });
        setDirty(true);
    };

    const save = async () => {
        setSaving(true);
        try {
            const result = await api.savePublishSettings(settings);
            setSettings(result.settings);
            setDirty(false);
            toast.success(`Recycle period saved: ${result.settings.recycle_period_days} days. ${result.restamped} published post(s) re-stamped.`);
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not save the recycle period.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <Stack spacing={2}>
            <Card>
                <CardHeader
                    title="Recycle period"
                    action={
                        <Box sx={{ display: "flex", gap: 1 }}>
                            <Button
                                disabled={!dirty}
                                onClick={() => {
                                    api.publishSettings()
                                        .then(({ settings: current }) => {
                                            setSettings(current);
                                            setDirty(false);
                                        })
                                        .catch((error) => toast.error(error.message));
                                }}
                            >
                                Reset
                            </Button>
                            <Button variant="contained" onClick={save} disabled={saving || !dirty}>
                                {saving ? "Saving…" : "Save"}
                            </Button>
                        </Box>
                    }
                />
                <Stack spacing={2.5} sx={{ p: 2.5 }}>
                    <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
                        <Box>
                            <Typography variant="h2" component="p">
                                {days} <Box component="span" sx={{ fontSize: "1rem", fontWeight: 400, color: "text.secondary" }}>days</Box>
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                                Removal day {new Date(Date.now() + days * 86400000).toLocaleDateString("en-US", { month: "long", day: "numeric" })}
                            </Typography>
                        </Box>
                        <TextField
                            type="number"
                            label="Days"
                            value={String(settings.recycle_period_days)}
                            onChange={(event) => update({ recycle_period_days: Math.max(1, Math.min(365, Number(event.target.value) || 1)) })}
                            sx={{ maxWidth: 140, justifySelf: { sm: "end" } }}
                        />
                    </Box>

                    <Slider
                        min={1}
                        max={365}
                        value={settings.recycle_period_days}
                        onChange={(_event, value) => update({ recycle_period_days: Number(value) })}
                        aria-label="Recycle period"
                    />

                    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                        {PRESETS.map((preset) => (
                            <Button
                                key={preset}
                                size="small"
                                variant={settings.recycle_period_days === preset ? "contained" : "outlined"}
                                onClick={() => update({ recycle_period_days: preset })}
                            >
                                {preset}d
                            </Button>
                        ))}
                    </Box>

                    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, pt: 1, borderTop: "1px solid", borderColor: "divider" }}>
                        <Box>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                Auto-recycle
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                                {settings.auto_recycle_enabled ? "On" : "Off"}
                            </Typography>
                        </Box>
                        <Checkbox
                            isSelected={Boolean(settings.auto_recycle_enabled)}
                            onChange={(selected) => update({ auto_recycle_enabled: selected ? 1 : 0 })}
                            aria-label="Auto recycle"
                        />
                    </Box>

                    <Box>
                        <Box sx={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                Grace period
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                                {settings.grace_period_days}d
                            </Typography>
                        </Box>
                        <Slider
                            min={0}
                            max={14}
                            value={settings.grace_period_days}
                            onChange={(_event, value) => update({ grace_period_days: Number(value) })}
                            aria-label="Grace period"
                        />
                    </Box>
                </Stack>
            </Card>

            <Card>
                <SectionHeading title={`Schedule · ${days} days`} />
                <Box sx={{ p: 2.5 }}>
                    {schedule === null ? null : schedule.length === 0 ? (
                        <Typography variant="body2" color="text.secondary">
                            No published posts to schedule.
                        </Typography>
                    ) : (
                        schedule.slice(0, 8).map((post) => (
                            <Box
                                key={post.id}
                                sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, py: 1.25, borderTop: "1px solid", borderColor: "divider" }}
                            >
                                <Typography variant="body2" noWrap sx={{ minWidth: 0 }}>
                                    {post.title}
                                </Typography>
                                <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexShrink: 0 }}>
                                    <Typography variant="caption" color="text.secondary">
                                        {formatDate(post.unpublish_at)} · {post.days_left}d
                                    </Typography>
                                    <StatusPill status={post.overdue ? "attention" : "active"} />
                                </Box>
                            </Box>
                        ))
                    )}
                </Box>
            </Card>
        </Stack>
    );
};

/* ------------------------------------------------------------------ *
 *  MCP
 * ------------------------------------------------------------------ */

const CONNECT_STEPS = [
    "Open ChatGPT and go to Plugins → + → Add custom MCP server.",
    "Name it BlogFlow and paste the Server URL below.",
    "Choose OAuth as the authentication, then create the plugin.",
    "Sign in to BlogFlow and approve the connection.",
    "In a chat, type @BlogFlow and ask it to draft a post.",
];

const McpTab = () => {
    const [servers, setServers] = useState<McpServer[] | null>(null);
    const [clients, setClients] = useState<McpClient[] | null>(null);
    const [oauthClients, setOauthClients] = useState<McpOAuthClient[] | null>(null);
    const [creating, setCreating] = useState(false);
    const [made, setMade] = useState<{ clientId: string; secret: string | null } | null>(null);
    const [endpoint, setEndpoint] = useState<ApiEndpoint | null>(null);
    const [open, setOpen] = useState(false);
    const [name, setName] = useState("");
    const [serverUrl, setServerUrl] = useState("");
    const [transport, setTransport] = useState("http");
    const [tools, setTools] = useState("");
    const [saving, setSaving] = useState(false);
    const { copy, copied } = useCopy();

    const load = () =>
        api
            .mcpServers()
            .then(({ servers: list, clients: connected }) => {
                setServers(list);
                setClients(connected);
            })
            .catch((error) => toast.error(error.message));

    const loadOauthClients = () =>
        api
            .mcpOauthClients()
            .then(({ clients: list }) => setOauthClients(list))
            .catch(() => setOauthClients([]));

    const createOauthClient = async () => {
        setCreating(true);
        try {
            const result = await api.createMcpOauthClient({ name: "ChatGPT" });
            setMade({ clientId: result.client.client_id, secret: result.client_secret });
            toast.success("OAuth client created.");
            loadOauthClients();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not create the client.");
        } finally {
            setCreating(false);
        }
    };

    useEffect(() => {
        load();
        loadOauthClients();
        api.endpoint()
            .then(setEndpoint)
            .catch(() => undefined);
    }, []);

    const add = async () => {
        setSaving(true);
        try {
            await api.addMcpServer({ name, endpoint: serverUrl, transport, tools });
            toast.success("MCP server registered.");
            setName("");
            setServerUrl("");
            setTools("");
            setOpen(false);
            load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not register the server.");
        } finally {
            setSaving(false);
        }
    };

    // The hosting URL (Vercel) is the workspace endpoint clients should use.
    const baseUrl = endpoint?.baseUrl ?? "";
    const mcpUrl = `${baseUrl}/api/mcp`;
    const snippet = `{
  "mcpServers": {
    "blogflow": {
      "url": "${mcpUrl}",
      "headers": { "x-api-key": "bf_live_…" }
    }
  }
}`;

    const disconnect = async (client: McpClient) => {
        try {
            await api.disconnectMcpClient(client.id);
            toast.success(`Disconnected ${client.client_name || "the app"}.`);
            load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not disconnect that app.");
        }
    };

    return (
        <Stack spacing={2}>
            <Card>
                <CardHeader title="Connect ChatGPT" />
                <Stack spacing={2} sx={{ p: 2.5 }}>
                    <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
                        <Box sx={{ minWidth: 0, flex: 1 }}>
                            <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                                Server URL
                            </Typography>
                            <Typography variant="body2" sx={{ fontFamily: "monospace", wordBreak: "break-all" }}>
                                {mcpUrl}
                            </Typography>
                        </Box>
                        <Button variant="outlined" size="small" onClick={() => copy(mcpUrl)}>
                            {copied ? "Copied" : "Copy"}
                        </Button>
                    </Box>

                    <Box component="ol" sx={{ m: 0, pl: 2.5, display: "grid", gap: 0.75 }}>
                        {CONNECT_STEPS.map((step) => (
                            <Typography key={step} component="li" variant="body2" color="text.secondary">
                                {step}
                            </Typography>
                        ))}
                    </Box>

                    <Typography variant="caption" color="text.secondary">
                        Authentication is OAuth: ChatGPT opens this site so you can sign in and approve, then it acts as you.
                        Publishing tools ask for confirmation in the chat before they run.
                    </Typography>
                </Stack>
            </Card>

            <Card>
                <CardHeader
                    title="Use your own OAuth client"
                    action={
                        <Button variant="outlined" onClick={createOauthClient} disabled={creating}>
                            {creating ? "Creating…" : "Create client"}
                        </Button>
                    }
                />
                <Stack spacing={1.5} sx={{ p: 2.5 }}>
                    <Typography variant="body2" color="text.secondary">
                        ChatGPT’s OAuth screen may offer only <strong>User-Defined OAuth Client</strong> while Dynamic Client
                        Registration is marked unavailable. Create a client here and paste its Client ID into that field.
                    </Typography>

                    {made ? (
                        <Box sx={{ border: "1px solid", borderColor: "divider", p: 1.5 }}>
                            <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                                Client ID
                            </Typography>
                            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                                <Typography variant="body2" sx={{ fontFamily: "monospace", wordBreak: "break-all", flex: 1 }}>
                                    {made.clientId}
                                </Typography>
                                <Button size="small" onClick={() => copy(made.clientId)}>
                                    Copy
                                </Button>
                            </Box>
                            {made.secret ? (
                                <>
                                    <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
                                        Client secret (shown once)
                                    </Typography>
                                    <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                                        <Typography variant="body2" sx={{ fontFamily: "monospace", wordBreak: "break-all", flex: 1 }}>
                                            {made.secret}
                                        </Typography>
                                        <Button size="small" onClick={() => copy(made.secret as string)}>
                                            Copy
                                        </Button>
                                    </Box>
                                </>
                            ) : null}
                            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
                                In ChatGPT choose Token endpoint auth method <strong>none</strong>, leave Client secret empty, and keep the
                                discovered Auth and Token URLs.
                            </Typography>
                        </Box>
                    ) : null}

                    {oauthClients === null ? null : oauthClients.length === 0 ? (
                        <Typography variant="body2" color="text.secondary">
                            No OAuth client created yet.
                        </Typography>
                    ) : (
                        oauthClients.map((client) => (
                            <Box
                                key={client.client_id}
                                sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 2, py: 1.5, borderTop: "1px solid", borderColor: "divider" }}
                            >
                                <Box sx={{ minWidth: 0, flex: 1 }}>
                                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                        {client.client_name}
                                        <Box component="span" sx={{ color: "text.secondary", fontWeight: 400 }}>
                                            {" "}· {client.has_secret ? "with secret" : "no secret"}
                                        </Box>
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary" noWrap sx={{ display: "block", fontFamily: "monospace" }}>
                                        {client.client_id}
                                    </Typography>
                                </Box>
                                {client.user_defined ? (
                                    <Button
                                        size="small"
                                        color="error"
                                        onClick={async () => {
                                            await api.deleteMcpOauthClient(client.client_id);
                                            toast.success("OAuth client removed.");
                                            if (made?.clientId === client.client_id) setMade(null);
                                            loadOauthClients();
                                            load();
                                        }}
                                    >
                                        Remove
                                    </Button>
                                ) : (
                                    <Typography variant="caption" color="text.secondary">
                                        registered by a chat client
                                    </Typography>
                                )}
                            </Box>
                        ))
                    )}
                </Stack>
            </Card>

            <Card>
                <CardHeader
                    title="Connected apps"
                    action={
                        <Button variant="outlined" onClick={() => setOpen(true)}>
                            Register server
                        </Button>
                    }
                />
                <Box sx={{ p: 2.5 }}>
                    {clients === null ? null : clients.length === 0 ? (
                        <Typography variant="body2" color="text.secondary">
                            Nothing is connected yet. Finish the steps above and the app will appear here.
                        </Typography>
                    ) : (
                        clients.map((client) => (
                            <Box
                                key={client.id}
                                sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 2, py: 1.5, borderTop: "1px solid", borderColor: "divider" }}
                            >
                                <Box sx={{ minWidth: 0, flex: 1 }}>
                                    <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                                        {client.client_name || "Unnamed app"}
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary" noWrap sx={{ display: "block" }}>
                                        connected {relativeTime(client.created_at)} · access renews until {new Date(client.refresh_expires_at).toLocaleDateString()}
                                    </Typography>
                                </Box>
                                <Button size="small" color="error" onClick={() => disconnect(client)}>
                                    Disconnect
                                </Button>
                            </Box>
                        ))
                    )}
                </Box>
            </Card>

            <Card>
                <CardHeader title="Servers" />
                <Box sx={{ p: 2.5 }}>
                    {servers === null ? null : servers.length === 0 ? (
                        <Typography variant="body2" color="text.secondary">
                            No MCP servers registered.
                        </Typography>
                    ) : (
                        servers.map((server) => (
                            <Box
                                key={server.id}
                                sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 2, py: 1.5, borderTop: "1px solid", borderColor: "divider" }}
                            >
                                <Box sx={{ minWidth: 0, flex: 1 }}>
                                    <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                                        {server.name} <Box component="span" sx={{ color: "text.secondary", fontWeight: 400 }}>· {server.transport}</Box>
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary" noWrap sx={{ display: "block", fontFamily: "monospace" }}>
                                        {server.endpoint}
                                    </Typography>
                                </Box>
                                <Typography variant="caption" color="text.secondary" sx={{ display: { xs: "none", sm: "block" } }}>
                                    {server.last_ping_at ? `pinged ${relativeTime(server.last_ping_at)}` : "never pinged"}
                                </Typography>
                                <Checkbox
                                    isSelected={Boolean(server.enabled)}
                                    onChange={async (selected) => {
                                        await api.updateMcpServer(server.id, { enabled: selected ? 1 : 0 });
                                        load();
                                    }}
                                    aria-label={`Enable ${server.name}`}
                                />
                                <Button size="small" onClick={async () => {
                                    await api.pingMcpServer(server.id);
                                    toast.success(`${server.name} responded.`);
                                    load();
                                }}>
                                    Ping
                                </Button>
                                <Button size="small" color="error" onClick={async () => {
                                    await api.removeMcpServer(server.id);
                                    toast.success(`${server.name} removed.`);
                                    load();
                                }}>
                                    Remove
                                </Button>
                            </Box>
                        ))
                    )}
                </Box>
            </Card>

            <Card>
                <CardHeader
                    title="Clients that send headers"
                    action={
                        <Button onClick={() => copy(snippet)}>{copied ? "Copied" : "Copy"}</Button>
                    }
                />
                <Box sx={{ p: 2.5 }}>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                        ChatGPT signs in with OAuth, so it needs none of this. Codex, Cursor and your own
                        scripts can send an API key instead — create one on the API keys tab.
                    </Typography>
                    <Box component="pre" sx={{ m: 0, p: 2, bgcolor: "#101828", color: "#d0d5dd", fontSize: 12, lineHeight: 1.6, overflowX: "auto", fontFamily: "monospace" }}>
                        {snippet}
                    </Box>
                </Box>
            </Card>

            <Modal
                isOpen={open}
                onClose={() => setOpen(false)}
                title="Register MCP server"
                footer={
                    <>
                        <Button onClick={() => setOpen(false)}>Cancel</Button>
                        <Button variant="contained" onClick={add} disabled={saving || name.trim().length < 2 || !serverUrl.trim()}>
                            {saving ? "Saving…" : "Register"}
                        </Button>
                    </>
                }
            >
                <Stack spacing={2}>
                    <TextField label="Name" value={name} onChange={(event) => setName(event.target.value)} />
                    <TextField label="Transport" select value={transport} onChange={(event) => setTransport(event.target.value)}>
                        {["http", "sse", "stdio"].map((option) => (
                            <MenuItem key={option} value={option}>
                                {option}
                            </MenuItem>
                        ))}
                    </TextField>
                    <TextField label="Endpoint" placeholder={`${baseUrl}/api/mcp`} value={serverUrl} onChange={(event) => setServerUrl(event.target.value)} />
                    <TextField label="Tools" placeholder="search_web,fetch_page" value={tools} onChange={(event) => setTools(event.target.value)} />
                </Stack>
            </Modal>
        </Stack>
    );
};

/* ------------------------------------------------------------------ *
 *  API keys — no recycle period here; keys have their own rotation window
 * ------------------------------------------------------------------ */

const SCOPES = ["posts:write", "posts:read", "media:write", "settings:read", "mcp:invoke"];

const ApiTab = () => {
    const [keys, setKeys] = useState<ApiKey[] | null>(null);
    // The window new keys are created with, and the list of choices the server offers.
    const [rotation, setRotation] = useState("1m");
    const [choices, setChoices] = useState<RotationChoice[]>([
        { id: "1w", label: "Every week", days: 7 },
        { id: "1m", label: "Every month", days: null },
        { id: "3m", label: "Every 3 months", days: null },
        { id: "6m", label: "Every 6 months", days: null },
        { id: "1y", label: "Every year", days: null },
        { id: "never", label: "Never", days: null },
    ]);
    /** The window chosen in the create dialog; follows the workspace default until changed. */
    const [newRotation, setNewRotation] = useState("1m");
    const [open, setOpen] = useState(false);
    const [name, setName] = useState("");
    const [scopes, setScopes] = useState<string[]>(["posts:write", "posts:read"]);
    const [saving, setSaving] = useState(false);
    const [secret, setSecret] = useState<string | null>(null);
    const [reveal, setReveal] = useState(false);
    const { copy, copied } = useCopy();

    const load = () =>
        api.apiKeys()
            .then(({ keys: list, settings, choices: offered }) => {
                setKeys(list);
                setRotation(settings.rotation);
                setNewRotation(settings.rotation);
                if (offered?.length) setChoices(offered);
            })
            .catch((error) => toast.error(error.message));

    useEffect(() => {
        load();
    }, []);

    const create = async () => {
        setSaving(true);
        try {
            const result = await api.createKey(name, scopes, newRotation);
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

    return (
        <Stack spacing={2}>
            <Card>
                <CardHeader
                    title="API keys"
                    action={
                        <Button variant="contained" onClick={() => setOpen(true)}>
                            Create key
                        </Button>
                    }
                />
                <Box sx={{ p: 2.5 }}>
                    {/* The window applies to keys created from now on; each existing key
                        keeps the expiry it was issued with. */}
                    <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: 2, pb: 2 }}>
                        <TextField
                            label="New keys rotate"
                            select
                            value={rotation}
                            onChange={async (event) => {
                                const next = event.target.value;
                                setRotation(next);
                                try {
                                    await api.setKeyRotation(next);
                                    toast.success(`New keys will rotate ${(choices.find((choice) => choice.id === next)?.label ?? "").toLowerCase()}.`);
                                } catch (error) {
                                    toast.error(error instanceof Error ? error.message : "Could not save the rotation period.");
                                    load();
                                }
                            }}
                            sx={{ minWidth: 200 }}
                        >
                            {choices.map((choice) => (
                                <MenuItem key={choice.id} value={choice.id}>
                                    {choice.label}
                                </MenuItem>
                            ))}
                        </TextField>
                        <Typography variant="caption" color="text.secondary" sx={{ pb: 1 }}>
                            Applies to keys created from now on. Existing keys keep their own dates.
                        </Typography>
                    </Box>
                    {keys === null ? null : keys.length === 0 ? (
                        <Typography variant="body2" color="text.secondary">
                            No API keys yet.
                        </Typography>
                    ) : (
                        keys.map((key) => (
                            <Box
                                key={key.id}
                                sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 2, py: 1.5, borderTop: "1px solid", borderColor: "divider" }}
                            >
                                <Box sx={{ minWidth: 0, flex: 1 }}>
                                    <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                            {key.name}
                                        </Typography>
                                        <StatusPill status={key.state} />
                                    </Box>
                                    <Typography variant="caption" color="text.secondary" sx={{ display: "block", fontFamily: "monospace" }}>
                                        {key.prefix}••••••••
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary">
                                        Created {formatDateTime(key.created_at)} ·{" "}
                                        {key.never_expires || !key.expires_at
                                            ? "never expires"
                                            : `rotates ${formatDate(key.expires_at)} · ${key.days_left != null && key.days_left > 0 ? `${key.days_left}d left` : "expired"}`}
                                    </Typography>
                                </Box>
                                <Button size="small" startIcon={<RefreshIcon fontSize="small" />} onClick={async () => {
                                    // A rotation restarts the key's own window: a monthly key
                                    // stays monthly, a "never" key stays without an expiry.
                                    const result = await api.rotateKey(key.id);
                                    setSecret(result.secret);
                                    toast.success(
                                        result.key.never_expires
                                            ? `${key.name} rotated. It never expires.`
                                            : `${key.name} rotated. Next rotation ${formatDate(result.key.expires_at)}.`,
                                    );
                                    load();
                                }}>
                                    Rotate
                                </Button>
                                <Button size="small" color="error" startIcon={<DeleteIcon fontSize="small" />} onClick={async () => {
                                    await api.revokeKey(key.id);
                                    toast.success(`${key.name} revoked.`);
                                    load();
                                }}>
                                    Revoke
                                </Button>
                            </Box>
                        ))
                    )}
                </Box>
            </Card>

            {secret ? (
                <Card>
                    <CardHeader title="New secret — copy it now" />
                    <Stack spacing={1.5} sx={{ p: 2.5 }}>
                        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
                            <Box component="code" sx={{ flex: 1, minWidth: 0, px: 1.5, py: 1, bgcolor: "background.default", fontFamily: "monospace", fontSize: 12, overflowX: "auto" }}>
                                {reveal ? secret : `${secret.slice(0, 16)}${"•".repeat(24)}`}
                            </Box>
                            <Button size="small" startIcon={reveal ? <VisibilityOffIcon fontSize="small" /> : <VisibilityIcon fontSize="small" />} onClick={() => setReveal((value) => !value)}>
                                {reveal ? "Hide" : "Show"}
                            </Button>
                            <Button size="small" onClick={() => copy(secret)}>
                                {copied ? "Copied" : "Copy"}
                            </Button>
                            <Button size="small" color="error" onClick={() => setSecret(null)}>
                                Dismiss
                            </Button>
                        </Box>
                    </Stack>
                </Card>
            ) : null}

            <Modal
                isOpen={open}
                onClose={() => setOpen(false)}
                title="Create API key"
                footer={
                    <>
                        <Button onClick={() => setOpen(false)}>Cancel</Button>
                        <Button variant="contained" onClick={create} disabled={saving || name.trim().length < 3}>
                            {saving ? "Creating…" : "Create key"}
                        </Button>
                    </>
                }
            >
                <Stack spacing={2}>
                    <TextField label="Key name" placeholder="Production publisher" value={name} onChange={(event) => setName(event.target.value)} />
                    <TextField
                        label="Rotate"
                        select
                        value={newRotation}
                        onChange={(event) => setNewRotation(event.target.value)}
                        helperText={newRotation === "never" ? "This key stays active until you revoke it." : "You get a new secret when it is rotated."}
                    >
                        {choices.map((choice) => (
                            <MenuItem key={choice.id} value={choice.id}>
                                {choice.label}
                            </MenuItem>
                        ))}
                    </TextField>
                    <Box>
                        <Typography variant="caption" color="text.secondary">
                            Scopes
                        </Typography>
                        <Stack spacing={0.5} sx={{ mt: 1 }}>
                            {SCOPES.map((scope) => (
                                <Box key={scope} sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", py: 0.5 }}>
                                    <Typography variant="body2" sx={{ fontFamily: "monospace" }}>
                                        {scope}
                                    </Typography>
                                    <Checkbox
                                        isSelected={scopes.includes(scope)}
                                        onChange={(selected) => setScopes(selected ? [...scopes, scope] : scopes.filter((item) => item !== scope))}
                                        aria-label={scope}
                                    />
                                </Box>
                            ))}
                        </Stack>
                    </Box>
                </Stack>
            </Modal>
        </Stack>
    );
};
