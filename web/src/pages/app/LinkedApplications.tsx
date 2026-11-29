import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
    AlertCircle,
    ArrowUpRight,
    CheckCircle,
    Globe01,
    Link01,
    Link02,
    Plus,
    RefreshCw03,
    Send01,
    Settings01,
    Trash01,
    Zap,
} from "@untitledui/icons";

import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Label } from "@/components/base/input/label";
import { Toggle } from "@/components/base/toggle/toggle";
import { Card, CardHeader, EmptyState, PageHeader, Skeleton, StatusPill } from "@/components/app/ui";
import { Modal } from "@/components/app/Modal";
import { PlatformBadge, tones } from "@/components/app/widgets";
import { api, type LinkedApp } from "@/lib/api";
import { formatDate, relativeTime } from "@/lib/format";
import { cx } from "@/utils/cx";

const AVAILABLE = ["WordPress", "Medium", "Dev.to", "LinkedIn", "Ghost", "Hashnode", "Blogger", "Substack", "Notion"];

export const LinkedApplications = () => {
    const [apps, setApps] = useState<LinkedApp[] | null>(null);
    const [connectOpen, setConnectOpen] = useState(false);
    const [platform, setPlatform] = useState("WordPress");
    const [account, setAccount] = useState("");
    const [saving, setSaving] = useState(false);

    const load = () =>
        api.linkedApps()
            .then(({ apps: list }) => setApps(list))
            .catch((error) => toast.error(error.message));

    useEffect(() => {
        load();
    }, []);

    const update = async (app: LinkedApp, body: Partial<LinkedApp>) => {
        try {
            await api.updateLinkedApp(app.id, body);
            toast.success(`${app.platform} updated.`);
            load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not update the application.");
        }
    };

    const connect = async () => {
        if (!account.trim()) return toast.error("Enter the account or site for this platform.");
        setSaving(true);
        try {
            await api.addLinkedApp(platform, account.trim());
            toast.success(`${platform} connected.`);
            setAccount("");
            setConnectOpen(false);
            load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not connect.");
        } finally {
            setSaving(false);
        }
    };

    const remove = async (app: LinkedApp) => {
        try {
            await api.removeLinkedApp(app.id);
            toast.success(`${app.platform} disconnected.`);
            load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not disconnect.");
        }
    };

    const connected = apps?.filter((app) => app.status === "connected").length ?? 0;
    const syndicating = apps?.filter((app) => app.auto_publish && app.status === "connected").length ?? 0;

    return (
        <div className="space-y-5">
            <PageHeader
                eyebrow="Integrations"
                title="Linked Application"
                description="Connect the platforms your posts are published to. Everything flagged for auto-publish receives the post the moment it goes live."
                actions={
                    <Button color="primary" size="sm" onClick={() => setConnectOpen(true)}>
                        <Plus className="size-4" data-icon /> Connect application
                    </Button>
                }
            />

            <div className="grid gap-3 sm:grid-cols-3">
                {[
                    { label: "Connected", value: connected, icon: CheckCircle, tone: "green" as const },
                    { label: "Auto-publishing", value: syndicating, icon: Send01, tone: "brand" as const },
                    { label: "Need attention", value: (apps?.length ?? 0) - connected, icon: AlertCircle, tone: "orange" as const },
                ].map((item) => (
                    <div key={item.label} className={cx("card-soft flex items-center gap-3 rounded-xl border border-secondary bg-primary p-4")}>
                        <span className={cx("flex size-10 items-center justify-center rounded-lg", tones[item.tone].icon)}>
                            <item.icon className="size-5" />
                        </span>
                        <div>
                            <p className="text-xl font-semibold text-primary">{item.value}</p>
                            <p className="text-xs font-medium text-tertiary">{item.label}</p>
                        </div>
                    </div>
                ))}
            </div>

            {apps === null ? (
                <div className="grid gap-4 md:grid-cols-2">
                    {[0, 1, 2, 3].map((key) => (
                        <Skeleton key={key} className="h-40 rounded-2xl" />
                    ))}
                </div>
            ) : apps.length === 0 ? (
                <Card>
                    <EmptyState
                        icon={<Link01 className="size-5" />}
                        title="No applications linked yet"
                        description="Connect WordPress, Medium, Dev.to or LinkedIn to start syndicating automatically."
                        action={
                            <Button color="primary" size="sm" onClick={() => setConnectOpen(true)}>
                                <Plus className="size-4" data-icon /> Connect application
                            </Button>
                        }
                    />
                </Card>
            ) : (
                <div className="grid gap-4 md:grid-cols-2">
                    {apps.map((app) => (
                        <Card key={app.id} className="flex flex-col">
                            <div className="flex items-start justify-between gap-3 border-b border-secondary p-5">
                                <div className="flex items-center gap-3">
                                    <PlatformBadge platform={app.platform} />
                                    <div>
                                        <p className="text-md font-semibold text-primary">{app.platform}</p>
                                        <p className="text-xs text-tertiary">{app.account}</p>
                                    </div>
                                </div>
                                <StatusPill status={app.status} />
                            </div>
                            <div className="flex flex-1 flex-col gap-4 p-5">
                                <div className="flex items-center justify-between rounded-xl bg-secondary/60 p-3">
                                    <div>
                                        <p className="text-sm font-semibold text-primary">Auto-publish</p>
                                        <p className="text-xs text-tertiary">Push new posts to this platform automatically</p>
                                    </div>
                                    <Toggle
                                        size="sm"
                                        isSelected={Boolean(app.auto_publish)}
                                        onChange={(selected) => update(app, { auto_publish: selected ? 1 : 0 })}
                                        aria-label={`Auto-publish to ${app.platform}`}
                                    />
                                </div>

                                <div className="grid grid-cols-2 gap-2 text-xs">
                                    <div className="rounded-lg border border-secondary p-2.5">
                                        <p className="text-quaternary">Linked</p>
                                        <p className="mt-0.5 font-semibold text-secondary">{formatDate(app.created_at)}</p>
                                    </div>
                                    <div className="rounded-lg border border-secondary p-2.5">
                                        <p className="text-quaternary">Last activity</p>
                                        <p className="mt-0.5 font-semibold text-secondary">{relativeTime(app.created_at)}</p>
                                    </div>
                                </div>

                                {app.status === "attention" ? (
                                    <div className="flex items-start gap-2 rounded-xl border border-warning-200 bg-warning-50 p-3 text-xs text-warning-700">
                                        <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                                        This connection needs re-authentication before it can publish again.
                                    </div>
                                ) : null}

                                <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                                    {app.status !== "connected" ? (
                                        <Button size="sm" color="primary" onClick={() => update(app, { status: "connected" })}>
                                            <RefreshCw03 className="size-4" data-icon /> Reconnect
                                        </Button>
                                    ) : (
                                        <Button size="sm" color="primary" onClick={() => toast.success(`Test post sent to ${app.platform}.`)}>
                                            <Zap className="size-4" data-icon /> Send test post
                                        </Button>
                                    )}
                                    <Button size="sm" color="secondary" onClick={() => update(app, { status: "disconnected" })}>
                                        Disable
                                    </Button>
                                    <Button size="sm" color="secondary-destructive" onClick={() => remove(app)} className="ml-auto">
                                        <Trash01 className="size-4" data-icon />
                                    </Button>
                                </div>
                            </div>
                        </Card>
                    ))}
                </div>
            )}

            <Card>
                <CardHeader title="How syndication fits the recycle period" subtitle="What happens on publish day and on recycle day" />
                <div className="grid gap-4 p-5 md:grid-cols-2">
                    <div className="rounded-xl border border-success-200 bg-success-50/60 p-4">
                        <p className="flex items-center gap-2 text-sm font-semibold text-success-700">
                            <Send01 className="size-4" /> On publish
                        </p>
                        <ul className="mt-2 space-y-1.5 text-sm text-success-700/90">
                            <li>• Post goes live on your platform immediately.</li>
                            <li>• Every auto-publish app receives it.</li>
                            <li>• Recycle date = publish date + recycle period.</li>
                        </ul>
                    </div>
                    <div className="rounded-xl border border-warning-200 bg-warning-50/60 p-4">
                        <p className="flex items-center gap-2 text-sm font-semibold text-warning-700">
                            <RefreshCw03 className="size-4" /> On recycle day
                        </p>
                        <ul className="mt-2 space-y-1.5 text-sm text-warning-700/90">
                            <li>• Post is removed from your platform automatically.</li>
                            <li>• Syndicated copies are unlinked from your workspace.</li>
                            <li>• The post stays in My Blogs and can be restored.</li>
                        </ul>
                    </div>
                </div>
            </Card>

            <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="flex items-center gap-3">
                    <span className="flex size-9 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                        <Settings01 className="size-4.5" />
                    </span>
                    <p className="text-sm text-secondary">
                        Need a platform that is not listed? Register an MCP server or use the REST API with an API key.
                    </p>
                </div>
                <div className="flex gap-2">
                    <Button size="sm" color="secondary" onClick={() => (window.location.href = "/settings?tab=mcp")}>
                        <Link02 className="size-4" data-icon /> MCP
                    </Button>
                    <Button size="sm" color="secondary" onClick={() => (window.location.href = "/settings?tab=api")}>
                        <Globe01 className="size-4" data-icon /> API keys
                    </Button>
                </div>
            </Card>

            <Modal
                isOpen={connectOpen}
                onClose={() => setConnectOpen(false)}
                title="Connect an application"
                description="Simulated OAuth handshake — in production this opens the platform's consent screen."
                footer={
                    <>
                        <Button color="secondary" size="sm" onClick={() => setConnectOpen(false)}>
                            Cancel
                        </Button>
                        <Button color="primary" size="sm" onClick={connect} isLoading={saving}>
                            Connect
                        </Button>
                    </>
                }
            >
                <div className="space-y-4">
                    <div>
                        <Label>Platform</Label>
                        <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-3">
                            {AVAILABLE.map((option) => (
                                <button
                                    key={option}
                                    type="button"
                                    onClick={() => setPlatform(option)}
                                    className={cx(
                                        "flex flex-col items-center gap-1.5 rounded-xl border p-2.5 text-xs font-semibold transition",
                                        platform === option
                                            ? "border-brand-300 bg-brand-primary_alt text-brand-secondary ring-2 ring-brand/20"
                                            : "border-secondary text-secondary hover:bg-primary_hover",
                                    )}
                                >
                                    <PlatformBadge platform={option} size="sm" />
                                    {option}
                                </button>
                            ))}
                        </div>
                    </div>
                    <div>
                        <Label htmlFor="account">Account / site</Label>
                        <Input
                            id="account"
                            placeholder="e.g. blogflow.wordpress.com"
                            value={account}
                            onChange={setAccount}
                            className="mt-1.5"
                            icon={Link02}
                        />
                    </div>
                    <div className="flex items-start gap-2 rounded-xl bg-secondary/60 p-3 text-xs text-tertiary">
                        <ArrowUpRight className="mt-0.5 size-3.5" />
                        BlogFlow requests publish and read scopes only. You can revoke access at any time.
                    </div>
                </div>
            </Modal>
        </div>
    );
};
