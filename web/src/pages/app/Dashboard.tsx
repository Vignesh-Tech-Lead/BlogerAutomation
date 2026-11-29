import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    ActivityHeart,
    AlertTriangle,
    ArrowRight,
    ArrowUpRight,
    BookOpen01,
    Calendar,
    CheckCircle,
    ClockRewind,
    DotsVertical,
    Edit04,
    Eye,
    Globe01,
    Key01,
    Lightning01,
    Link01,
    Plus,
    RefreshCw03,
    Server01,
    Settings01,
    Shield01,
    TrendUp01,
    Zap,
} from "@untitledui/icons";
import {
    Area,
    AreaChart,
    CartesianGrid,
    Cell,
    Pie,
    PieChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from "recharts";

import { Button } from "@/components/base/buttons/button";
import { Card, CardHeader, PageHeader, Skeleton, StatusPill } from "@/components/app/ui";
import { Meter, PlatformBadge, StatCard, MiniStat, tones } from "@/components/app/widgets";
import { NewPostModal } from "@/pages/app/NewPostModal";
import { api, type Overview } from "@/lib/api";
import { coverGradients, formatDate, formatNumber, relativeTime, useGreeting } from "@/lib/format";
import { cx } from "@/utils/cx";
import { toast } from "sonner";

const PIE_COLORS = ["#7f56d9", "#1570ef", "#0e9384", "#dc6803", "#dd2590", "#444ce7", "#98a2b3"];

const activityIcon: Record<string, typeof Zap> = {
    published: SendIcon(),
    recycled: ClockRewind,
    draft: Edit04,
    login: Eye,
    security: Shield01,
    apikey: Key01,
    mcp: Server01,
    linked: Link01,
    settings: Settings01,
    account: CheckCircle,
    deleted: AlertTriangle,
};

function SendIcon() {
    return Lightning01;
}

export const Dashboard = () => {
    const [data, setData] = useState<Overview | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [newPost, setNewPost] = useState(false);
    const [range, setRange] = useState<7 | 14>(14);
    const navigate = useNavigate();
    const greeting = useGreeting();

    const load = () => {
        api.overview()
            .then((result) => {
                setData(result);
                if (result.sweep.recycled.length) {
                    toast.info(
                        `${result.sweep.recycled.length} post(s) reached their recycle period and were removed from your platform.`,
                    );
                }
            })
            .catch((err) => setError(err.message));
    };

    useEffect(() => {
        load();
    }, []);

    const trend = useMemo(() => (data ? data.trend.slice(-range) : []), [data, range]);
    const totalPublished = useMemo(() => trend.reduce((sum, day) => sum + day.published, 0), [trend]);
    const totalRecycled = useMemo(() => trend.reduce((sum, day) => sum + day.recycled, 0), [trend]);

    if (error) {
        return (
            <Card className="p-8 text-center">
                <p className="text-md font-semibold text-primary">We could not load your workspace</p>
                <p className="mt-1 text-sm text-tertiary">{error}</p>
                <Button className="mt-4" color="primary" size="sm" onClick={load}>
                    Try again
                </Button>
            </Card>
        );
    }

    if (!data) {
        return (
            <div className="space-y-5">
                <Skeleton className="h-9 w-72" />
                <Skeleton className="h-40 w-full rounded-2xl" />
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    {[0, 1, 2, 3].map((key) => (
                        <Skeleton key={key} className="h-32 rounded-2xl" />
                    ))}
                </div>
                <div className="grid gap-4 lg:grid-cols-3">
                    <Skeleton className="h-80 rounded-2xl lg:col-span-2" />
                    <Skeleton className="h-80 rounded-2xl" />
                </div>
            </div>
        );
    }

    const { stats, settings, policy } = data;
    const period = settings.recycle_period_days;
    const recycledShare = stats.posts ? Math.round((stats.recycled / stats.posts) * 100) : 0;
    const nextDue = data.upcoming[0];

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow={`${greeting}, ${data.user.name.split(" ")[0]}`}
                title="Your publishing command centre"
                description="Track what is live, what is about to be recycled, and what your automations did while you were away."
                actions={
                    <>
                        <Button color="secondary" size="sm" onClick={() => navigate("/settings?tab=recycle")}>
                            <Settings01 className="size-4" data-icon /> Recycle period
                        </Button>
                        <Button color="primary" size="sm" onClick={() => setNewPost(true)}>
                            <Plus className="size-4" data-icon /> New post
                        </Button>
                    </>
                }
            />

            {/* ---------------- Hero ---------------- */}
            <div className="relative overflow-hidden rounded-2xl bg-[#1c1338] p-6 sm:p-7">
                <div className="absolute inset-0 bg-gradient-to-br from-[#42307d] via-[#6941c6] to-[#c11574]" />
                <div className="bg-mesh absolute inset-0 opacity-20 mix-blend-screen" />
                <div className="absolute -right-10 -top-16 size-72 rounded-full bg-[#f670c7] opacity-25 blur-3xl" />
                <div className="absolute -bottom-24 left-1/3 size-72 rounded-full bg-[#2ed3b7] opacity-20 blur-3xl" />

                <div className="relative grid gap-6 lg:grid-cols-[1.4fr_1fr]">
                    <div>
                        <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium text-white/90 backdrop-blur">
                            <span className="size-1.5 animate-pulse rounded-full bg-[#6ce9a6]" />
                            Recycle engine running · checks every minute
                        </span>
                        <h2 className="mt-3 max-w-xl text-display-xs font-semibold tracking-[-0.02em] text-white">
                            Every published post leaves your platform after{" "}
                            <span className="bg-gradient-to-r from-[#fef0c7] to-[#f9d5f2] bg-clip-text text-transparent">{period} days</span>.
                        </h2>
                        <p className="mt-2 max-w-xl text-sm text-white/70">
                            {nextDue
                                ? `Next removal: “${nextDue.title}” on ${formatDate(nextDue.unpublish_at)} — ${nextDue.days_left} day(s) left.`
                                : "Nothing is close to its recycle date. Everything you published has room to breathe."}
                        </p>
                        <div className="mt-5 flex flex-wrap items-center gap-2.5">
                            <Button color="primary" size="sm" className="bg-white! text-[#42307d]! ring-0! hover:bg-white/90!" onClick={() => navigate("/settings?tab=recycle")}>
                                <ClockRewind className="size-4" data-icon /> Change recycle period
                            </Button>
                            <button
                                type="button"
                                onClick={() => navigate("/my-blogs?status=recycled")}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 px-3 py-2 text-sm font-semibold text-white transition hover:bg-white/10"
                            >
                                Review recycled ({stats.recycled}) <ArrowRight className="size-4" />
                            </button>
                        </div>
                    </div>

                    <div className="rounded-xl border border-white/15 bg-white/10 p-4 backdrop-blur-md">
                        <p className="text-xs font-semibold uppercase tracking-wide text-white/60">Recycle pipeline</p>
                        <div className="mt-3 space-y-3">
                            {[
                                { label: "Live on your platform", value: stats.published, tone: "bg-[#6ce9a6]" },
                                { label: "Scheduled", value: stats.scheduled, tone: "bg-[#84caff]" },
                                { label: "Drafts", value: stats.drafts, tone: "bg-white/60" },
                                { label: "Recycled this cycle", value: stats.recycled, tone: "bg-[#fdb022]" },
                            ].map((row) => (
                                <div key={row.label}>
                                    <div className="flex items-center justify-between text-xs text-white/70">
                                        <span className="inline-flex items-center gap-2">
                                            <span className={cx("size-1.5 rounded-full", row.tone)} /> {row.label}
                                        </span>
                                        <span className="font-semibold text-white">{row.value}</span>
                                    </div>
                                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/15">
                                        <div
                                            className={cx("h-full rounded-full", row.tone)}
                                            style={{ width: `${stats.posts ? Math.max(4, (row.value / stats.posts) * 100) : 0}%` }}
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>

            {/* ---------------- Stats ---------------- */}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard
                    label="Published posts"
                    value={stats.published}
                    icon={BookOpen01}
                    tone="brand"
                    trend={{ value: `+${totalPublished} in ${range}d`, positive: true }}
                    spark={data.trend.slice(-10).map((day) => day.published + 1)}
                />
                <StatCard
                    label="Total views"
                    value={formatNumber(stats.views)}
                    icon={Eye}
                    tone="blue"
                    trend={{ value: "+12.4%", positive: true }}
                    hint="vs last month"
                    spark={data.trend.slice(-10).map((day) => day.views)}
                />
                <StatCard
                    label="Recycled by policy"
                    value={stats.recycled}
                    icon={ClockRewind}
                    tone="orange"
                    trend={{ value: `${recycledShare}% of library`, positive: true }}
                    spark={data.trend.slice(-10).map((day) => day.recycled + 1)}
                />
                <StatCard
                    label="Linked platforms"
                    value={stats.linkedApps}
                    icon={Globe01}
                    tone="teal"
                    hint={`${stats.activeKeys} active API key(s)`}
                    trend={{ value: stats.needsAttention ? `${stats.needsAttention} need attention` : "All healthy", positive: !stats.needsAttention }}
                />
            </div>

            {/* ---------------- Charts ---------------- */}
            <div className="grid gap-4 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                    <CardHeader
                        title="Publishing vs recycling"
                        subtitle={`Volume over the last ${range} days`}
                        action={
                            <div className="flex rounded-lg border border-secondary p-0.5">
                                {[7, 14].map((value) => (
                                    <button
                                        key={value}
                                        type="button"
                                        onClick={() => setRange(value as 7 | 14)}
                                        className={cx(
                                            "rounded-md px-2.5 py-1 text-xs font-semibold transition",
                                            range === value ? "bg-primary text-primary shadow-xs" : "text-tertiary hover:text-secondary",
                                        )}
                                    >
                                        {value}d
                                    </button>
                                ))}
                            </div>
                        }
                    />
                    <div className="px-2 pb-2 pt-5">
                        <div className="mb-3 flex flex-wrap items-center gap-4 px-4 text-xs">
                            <span className="inline-flex items-center gap-1.5 text-tertiary">
                                <span className="size-2 rounded-full bg-[#7f56d9]" /> Published
                                <span className="font-semibold text-primary">{totalPublished}</span>
                            </span>
                            <span className="inline-flex items-center gap-1.5 text-tertiary">
                                <span className="size-2 rounded-full bg-[#dd2590]" /> Recycled
                                <span className="font-semibold text-primary">{totalRecycled}</span>
                            </span>
                            <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-success-50 px-2 py-0.5 font-medium text-success-700">
                                <TrendUp01 className="size-3.5" /> Engagement holding
                            </span>
                        </div>
                        <div className="h-64 w-full">
                            <ResponsiveContainer width="100%" height="100%">
                                <AreaChart data={trend} margin={{ top: 6, right: 12, bottom: 0, left: -22 }}>
                                    <defs>
                                        <linearGradient id="publishedFill" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="0%" stopColor="#7f56d9" stopOpacity={0.35} />
                                            <stop offset="100%" stopColor="#7f56d9" stopOpacity={0.02} />
                                        </linearGradient>
                                        <linearGradient id="recycledFill" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="0%" stopColor="#dd2590" stopOpacity={0.3} />
                                            <stop offset="100%" stopColor="#dd2590" stopOpacity={0.02} />
                                        </linearGradient>
                                    </defs>
                                    <CartesianGrid strokeDasharray="4 4" stroke="#eaecf0" vertical={false} />
                                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#98a2b3" }} axisLine={false} tickLine={false} />
                                    <YAxis tick={{ fontSize: 11, fill: "#98a2b3" }} axisLine={false} tickLine={false} allowDecimals={false} />
                                    <Tooltip
                                        contentStyle={{
                                            borderRadius: 12,
                                            border: "1px solid #eaecf0",
                                            boxShadow: "0 12px 24px -8px rgba(16,24,40,.16)",
                                            fontSize: 12,
                                        }}
                                    />
                                    <Area type="monotone" dataKey="published" stroke="#7f56d9" strokeWidth={2.5} fill="url(#publishedFill)" />
                                    <Area type="monotone" dataKey="recycled" stroke="#dd2590" strokeWidth={2.5} fill="url(#recycledFill)" />
                                </AreaChart>
                            </ResponsiveContainer>
                        </div>
                    </div>
                </Card>

                <Card>
                    <CardHeader title="Library mix" subtitle="Posts by stage" />
                    <div className="p-4">
                        <div className="h-44 w-full">
                            <ResponsiveContainer width="100%" height="100%">
                                <PieChart>
                                    <Pie
                                        data={[
                                            { name: "Published", value: stats.published },
                                            { name: "Scheduled", value: stats.scheduled },
                                            { name: "Drafts", value: stats.drafts },
                                            { name: "Recycled", value: stats.recycled },
                                        ]}
                                        innerRadius={48}
                                        outerRadius={74}
                                        paddingAngle={3}
                                        dataKey="value"
                                        stroke="none"
                                    >
                                        {["#7f56d9", "#1570ef", "#98a2b3", "#f79009"].map((color) => (
                                            <Cell key={color} fill={color} />
                                        ))}
                                    </Pie>
                                    <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #eaecf0", fontSize: 12 }} />
                                </PieChart>
                            </ResponsiveContainer>
                        </div>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                            <MiniStat label="Published" value={stats.published} tone="brand" />
                            <MiniStat label="Recycled" value={stats.recycled} tone="orange" />
                            <MiniStat label="Drafts" value={stats.drafts} tone="gray" />
                            <MiniStat label="Scheduled" value={stats.scheduled} tone="blue" />
                        </div>
                    </div>
                </Card>
            </div>

            {/* ---------------- Recycle countdown + activity ---------------- */}
            <div className="grid gap-4 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                    <CardHeader
                        title="Recycle countdown"
                        subtitle={`Posts are removed from your platform ${period} days after they are published`}
                        action={
                            <Button color="secondary" size="xs" onClick={() => navigate("/settings?tab=recycle")}>
                                Policy
                            </Button>
                        }
                    />
                    <div className="divide-y divide-border-secondary">
                        {data.upcoming.length === 0 ? (
                            <p className="px-5 py-10 text-center text-sm text-tertiary">No live posts right now.</p>
                        ) : (
                            data.upcoming.map((post) => {
                                const pct = post.days_left == null ? 0 : Math.max(2, Math.min(100, (post.days_left / period) * 100));
                                const tone = post.days_left != null && post.days_left <= 3 ? "orange" : post.days_left != null && post.days_left <= 10 ? "pink" : "brand";
                                return (
                                    <div key={post.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                                        <span className={cx("size-9 shrink-0 rounded-lg bg-gradient-to-br", coverGradients[post.cover] ?? coverGradients.violet)} />
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate text-sm font-semibold text-primary">{post.title}</p>
                                            <p className="text-xs text-tertiary">
                                                Published {formatDate(post.published_at)} · removes {formatDate(post.unpublish_at)}
                                            </p>
                                        </div>
                                        <div className="w-28">
                                            <Meter value={pct} tone={tone} height="h-1.5" />
                                        </div>
                                        <span
                                            className={cx(
                                                "w-20 text-right text-xs font-semibold",
                                                post.days_left != null && post.days_left <= 3 ? "text-orange-600" : "text-secondary",
                                            )}
                                        >
                                            {post.days_left} days left
                                        </span>
                                    </div>
                                );
                            })
                        )}
                    </div>
                    <div className="flex items-center justify-between border-t border-secondary px-5 py-3">
                        <p className="text-xs text-tertiary">
                            Auto-recycle is <span className="font-semibold text-secondary">{settings.auto_recycle_enabled ? "on" : "off"}</span>.
                        </p>
                        <button
                            type="button"
                            onClick={() => navigate("/my-blogs")}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-brand-secondary hover:text-brand-secondary_hover"
                        >
                            Manage posts <ArrowUpRight className="size-3.5" />
                        </button>
                    </div>
                </Card>

                <Card>
                    <CardHeader title="Automation activity" subtitle="Latest events" />
                    <ul className="max-h-[360px] divide-y divide-border-secondary overflow-y-auto">
                        {data.activity.map((item) => {
                            const Icon = activityIcon[item.kind] ?? ActivityHeart;
                            return (
                                <li key={item.id} className="flex gap-3 px-5 py-3">
                                    <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-secondary text-fg-secondary">
                                        <Icon className="size-3.5" />
                                    </span>
                                    <div className="min-w-0">
                                        <p className="text-sm leading-5 text-secondary">{item.message}</p>
                                        <p className="mt-0.5 text-xs text-quaternary">{relativeTime(item.created_at)}</p>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                </Card>
            </div>

            {/* ---------------- Recent posts + configuration snapshot ---------------- */}
            <div className="grid gap-4 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                    <CardHeader
                        title="Recent posts"
                        subtitle="Your latest changes"
                        action={
                            <Button color="secondary" size="xs" onClick={() => navigate("/my-blogs")}>
                                View all
                            </Button>
                        }
                    />
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[560px] text-left">
                            <thead>
                                <tr className="border-b border-secondary text-xs uppercase tracking-wide text-quaternary">
                                    <th className="px-5 py-2.5 font-medium">Post</th>
                                    <th className="px-3 py-2.5 font-medium">Status</th>
                                    <th className="px-3 py-2.5 font-medium">Views</th>
                                    <th className="px-3 py-2.5 font-medium">Recycle</th>
                                    <th className="px-5 py-2.5" />
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border-secondary">
                                {data.recentPosts.map((post) => (
                                    <tr key={post.id} className="group hover:bg-primary_hover">
                                        <td className="px-5 py-3">
                                            <div className="flex items-center gap-2.5">
                                                <span className={cx("size-8 shrink-0 rounded-md bg-gradient-to-br", coverGradients[post.cover] ?? coverGradients.violet)} />
                                                <div className="min-w-0">
                                                    <p className="max-w-[240px] truncate text-sm font-semibold text-primary">{post.title}</p>
                                                    <p className="text-xs text-tertiary">
                                                        {post.category} · {post.word_count} words
                                                    </p>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-3 py-3">
                                            <StatusPill status={post.status} />
                                        </td>
                                        <td className="px-3 py-3 text-sm text-secondary">{formatNumber(post.views)}</td>
                                        <td className="px-3 py-3 text-sm text-tertiary">
                                            {post.unpublish_at ? `${post.days_left}d` : "—"}
                                        </td>
                                        <td className="px-5 py-3 text-right">
                                            <button
                                                type="button"
                                                aria-label={`Open ${post.title}`}
                                                onClick={() => navigate(`/my-blogs?focus=${post.id}`)}
                                                className="rounded-md p-1.5 text-fg-quaternary opacity-0 transition hover:bg-primary_hover hover:text-fg-secondary group-hover:opacity-100"
                                            >
                                                <ArrowUpRight className="size-4" />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </Card>

                <div className="space-y-4">
                    <Card>
                        <CardHeader title="Workspace configuration" subtitle="Settings summary" />
                        <div className="space-y-3 p-4">
                            <button
                                type="button"
                                onClick={() => navigate("/settings?tab=recycle")}
                                className="flex w-full items-center gap-3 rounded-xl border border-secondary p-3 text-left transition hover:border-brand-200 hover:bg-brand-primary_alt/40"
                            >
                                <span className={cx("flex size-9 items-center justify-center rounded-lg", tones.orange.icon)}>
                                    <RefreshCw03 className="size-4.5" />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm font-semibold text-primary">Recycle period</p>
                                    <p className="text-xs text-tertiary">Posts leave your platform after this window</p>
                                </div>
                                <span className="rounded-lg bg-warning-50 px-2 py-1 text-xs font-semibold text-warning-700">{period} days</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => navigate("/settings?tab=password")}
                                className="flex w-full items-center gap-3 rounded-xl border border-secondary p-3 text-left transition hover:border-brand-200 hover:bg-brand-primary_alt/40"
                            >
                                <span className={cx("flex size-9 items-center justify-center rounded-lg", tones.brand.icon)}>
                                    <Shield01 className="size-4.5" />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm font-semibold text-primary">Password policy</p>
                                    <p className="truncate text-xs text-tertiary">{policy.summary}</p>
                                </div>
                                {data.user.passwordExpiresInDays != null && data.user.passwordExpiresInDays < 30 ? (
                                    <span className="rounded-lg bg-warning-50 px-2 py-1 text-xs font-semibold text-warning-700">
                                        {data.user.passwordExpiresInDays}d
                                    </span>
                                ) : (
                                    <span className="rounded-lg bg-success-50 px-2 py-1 text-xs font-semibold text-success-700">OK</span>
                                )}
                            </button>
                            <button
                                type="button"
                                onClick={() => navigate("/settings?tab=mcp")}
                                className="flex w-full items-center gap-3 rounded-xl border border-secondary p-3 text-left transition hover:border-brand-200 hover:bg-brand-primary_alt/40"
                            >
                                <span className={cx("flex size-9 items-center justify-center rounded-lg", tones.teal.icon)}>
                                    <Server01 className="size-4.5" />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm font-semibold text-primary">MCP servers</p>
                                    <p className="text-xs text-tertiary">{stats.mcpServers} enabled</p>
                                </div>
                                <ArrowRight className="size-4 text-fg-quaternary" />
                            </button>
                            <button
                                type="button"
                                onClick={() => navigate("/settings?tab=api")}
                                className="flex w-full items-center gap-3 rounded-xl border border-secondary p-3 text-left transition hover:border-brand-200 hover:bg-brand-primary_alt/40"
                            >
                                <span className={cx("flex size-9 items-center justify-center rounded-lg", tones.blue.icon)}>
                                    <Key01 className="size-4.5" />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm font-semibold text-primary">API recycle period</p>
                                    <p className="text-xs text-tertiary">Keys rotate every {period} days</p>
                                </div>
                                <span className="rounded-lg bg-blue-light-50 px-2 py-1 text-xs font-semibold text-blue-light-700">
                                    {stats.activeKeys} active
                                </span>
                            </button>
                        </div>
                    </Card>

                    <Card className="overflow-hidden">
                        <div className="relative bg-gradient-to-br from-[#ecfdf3] to-[#f0fdf9] p-4">
                            <div className="flex items-center gap-2">
                                <Calendar className="size-4 text-[#079455]" />
                                <p className="text-sm font-semibold text-[#067647]">Next platform purge</p>
                            </div>
                            <p className="mt-1 text-2xl font-semibold text-[#054f31]">
                                {nextDue ? formatDate(nextDue.unpublish_at) : "Nothing scheduled"}
                            </p>
                            <p className="mt-0.5 text-xs text-[#067647]/80">
                                {nextDue ? `“${nextDue.title}” leaves the platform` : "Publish a post to start the clock"}
                            </p>
                        </div>
                        <div className="flex items-center justify-between px-4 py-3">
                            <div className="flex items-center gap-2">
                                {["WordPress", "Medium", "Dev.to", "LinkedIn"].map((platform) => (
                                    <PlatformBadge key={platform} platform={platform} size="sm" />
                                ))}
                            </div>
                            <button
                                type="button"
                                onClick={() => navigate("/linked-applications")}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-brand-secondary"
                            >
                                Apps <ArrowUpRight className="size-3.5" />
                            </button>
                        </div>
                    </Card>
                </div>
            </div>

            <p className="flex items-center justify-center gap-1.5 pb-2 text-xs text-quaternary">
                <DotsVertical className="size-3.5 rotate-90" />
                Data refreshes on every visit · recycle sweep runs server-side every 60 seconds
            </p>

            <NewPostModal isOpen={newPost} onClose={() => setNewPost(false)} />
        </div>
    );
};
