import Box from "@mui/material/Box";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import ArrowOutwardIcon from "@mui/icons-material/ArrowOutward";
import MenuBookIcon from "@mui/icons-material/MenuBook";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import CheckIcon from "@mui/icons-material/Check";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutlineOutlined";
import HistoryIcon from "@mui/icons-material/History";
import EditIcon from "@mui/icons-material/Edit";
import VisibilityIcon from "@mui/icons-material/Visibility";
import AddIcon from "@mui/icons-material/Add";
import RefreshIcon from "@mui/icons-material/Refresh";
import SendIcon from "@mui/icons-material/Send";
import DeleteIcon from "@mui/icons-material/Delete";
import PersonIcon from "@mui/icons-material/Person";

import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Label } from "@/components/base/input/label";
import { RichTextEditor } from "@/components/app/RichTextEditor";
import { Card, CardHeader, EmptyState, PageHeader, Skeleton, StatusPill } from "@/components/app/ui";
import { Meter } from "@/components/app/widgets";
import { Modal } from "@/components/app/Modal";
import { api, type LinkedApp, type Post, type PublishRecord } from "@/lib/api";
import { coverGradients, formatDate, formatDateTime, formatNumber, relativeTime } from "@/lib/format";
import { cx } from "@/utils/cx";

export const MyBlogs = () => {
    const [posts, setPosts] = useState<Post[] | null>(null);
    const [tab, setTab] = useState<"all" | "published" | "draft" | "scheduled" | "recycled">("all");
    const [selected, setSelected] = useState<Post | null>(null);
    const [editing, setEditing] = useState<Post | null>(null);
    // Where the open post actually lives: one row per application, plus the
    // applications that could receive it.
    const [records, setRecords] = useState<PublishRecord[]>([]);
    const [apps, setApps] = useState<LinkedApp[]>([]);
    const [params] = useSearchParams();
    const navigate = useNavigate();

    const load = () => {
        api.posts()
            .then(({ posts: list }) => {
                setPosts(list);
                const focus = params.get("focus");
                if (focus) {
                    const match = list.find((post) => post.id === focus);
                    if (match) setSelected(match);
                }
                const status = params.get("status");
                if (status && ["published", "draft", "scheduled", "recycled"].includes(status)) {
                    setTab(status as typeof tab);
                }
            })
            .catch((error) => toast.error(error.message));
    };

    useEffect(() => {
        load();
    }, []);

    const loadDestinations = (post: Post) => {
        api.post(post.id)
            .then(({ publish }) => setRecords(publish))
            .catch(() => setRecords([]));
    };

    useEffect(() => {
        if (!selected) return;
        loadDestinations(selected);
        if (!apps.length) {
            api.linkedApps()
                .then(({ apps: list }) => setApps(list))
                .catch(() => setApps([]));
        }
    }, [selected]);

    /** Send the open post to one application, or take it down again. */
    const sendTo = async (app: LinkedApp, action: "send" | "remove") => {
        if (!selected) return;
        try {
            if (action === "send") {
                const { result } = await api.sendToApplication(selected.id, app.id);
                if (result.ok) toast.success(`${app.name} accepted the post${result.url ? `: ${result.url}` : ""}.`);
                else toast.error(`${app.name} refused the post: ${result.message}`);
            } else {
                await api.removeFromApplication(selected.id, app.id);
                toast.success(`Removed from ${app.name}.`);
            }
            loadDestinations(selected);
            load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "That did not work.");
        }
    };

    const filtered = useMemo(() => {
        const list = posts ?? [];
        return tab === "all" ? list : list.filter((post) => post.status === tab);
    }, [posts, tab]);

    const counts = useMemo(() => {
        const list = posts ?? [];
        return {
            all: list.length,
            published: list.filter((post) => post.status === "published").length,
            draft: list.filter((post) => post.status === "draft").length,
            scheduled: list.filter((post) => post.status === "scheduled").length,
            recycled: list.filter((post) => post.status === "recycled").length,
        };
    }, [posts]);

    const act = async (action: "publish" | "recycle" | "restore" | "delete", post: Post) => {
        try {
            if (action === "publish") {
                const { post: updated, publish: report } = await api.publishPost(post.id);
                const synced = report?.synced ?? [];
                const failed = report?.failed ?? [];
                if (synced.length) {
                    toast.success(`Published to ${synced.join(", ")}. It will be recycled on ${formatDate(updated.unpublish_at)}.`);
                } else if (failed.length) {
                    toast.error(`No application accepted it: ${failed.map((row) => `${row.app} — ${row.message}`).join("; ")}`);
                } else {
                    toast.success(`Published. It will be recycled on ${formatDate(updated.unpublish_at)}.`);
                }
            }
            if (action === "recycle") {
                await api.recyclePost(post.id);
                toast.success("Removed from your platform and moved to recycled.");
            }
            if (action === "restore") {
                await api.restorePost(post.id);
                toast.success("Restored to drafts.");
            }
            if (action === "delete") {
                await api.deletePost(post.id);
                toast.success("Post deleted.");
                setSelected(null);
            }
            load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Action failed.");
        }
    };

    return (
        <div className="space-y-5">
            <PageHeader
                title="My Blogs"
                actions={
                    <>
                        <Button color="secondary" size="sm" onClick={load}>
                            <RefreshIcon className="size-4" data-icon /> Refresh
                        </Button>
                        <Button color="primary" size="sm" onClick={() => navigate("/blogs/new")}>
                            <AddIcon className="size-4" data-icon /> New post
                        </Button>
                    </>
                }
            />

            <Card>
                <div className="grid grid-cols-2 divide-x divide-[#e4e7ec] sm:grid-cols-4">
                    {[
                        { key: "published", label: "Published" },
                        { key: "scheduled", label: "Scheduled" },
                        { key: "draft", label: "Drafts" },
                        { key: "recycled", label: "Recycled" },
                    ].map((item) => (
                        <button
                            key={item.key}
                            type="button"
                            onClick={() => setTab(item.key as typeof tab)}
                            className={cx(
                                "px-5 py-4 text-left transition",
                                tab === item.key ? "bg-[#f9fafb]" : "hover:bg-[#f9fafb]",
                            )}
                        >
                            <p className="text-xl font-semibold text-[#1f2933]">{counts[item.key as keyof typeof counts]}</p>
                            <p className="text-xs font-medium text-[#667085]">{item.label}</p>
                        </button>
                    ))}
                </div>
            </Card>

            <Card>
                <CardHeader
                    title="Your posts"
                    subtitle={`${filtered.length} post(s) in this view`}
                    action={
                        <div className="flex items-center gap-2">
                            {(["all", "published", "scheduled", "draft", "recycled"] as const).map((option) => (
                                <button
                                    key={option}
                                    type="button"
                                    onClick={() => setTab(option)}
                                    className={cx(
                                        "px-1 py-1 text-xs font-semibold capitalize transition",
                                        tab === option ? "text-[#1f2933] underline underline-offset-4" : "text-[#98a2b3] hover:text-[#475467]",
                                    )}
                                >
                                    {option}
                                </button>
                            ))}
                        </div>
                    }
                />

                {posts === null ? (
                    <div className="space-y-3 p-4">
                        {[0, 1, 2, 3].map((key) => (
                            <Skeleton key={key} className="h-16" />
                        ))}
                    </div>
                ) : filtered.length === 0 ? (
                    <EmptyState
                        icon={<MenuBookIcon className="size-5" />}
                        title="Nothing here yet"
                        action={
                            <Button size="sm" color="primary" onClick={() => navigate("/blogs/new")}>
                                <AddIcon className="size-4" data-icon /> New post
                            </Button>
                        }
                    />
                ) : (
                    <ul className="divide-y divide-border-secondary">
                        {filtered.map((post) => (
                            <li key={post.id} className="group flex flex-wrap items-center gap-3 px-5 py-4 transition hover:bg-primary_hover">
                                <button
                                    type="button"
                                    onClick={() => setSelected(post)}
                                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                                >
                                    <span className={cx("size-11 shrink-0 rounded-lg", coverGradients[post.cover] ?? coverGradients.violet)} />
                                    <div className="min-w-0">
                                        <p className="truncate text-sm font-semibold text-primary">{post.title}</p>
                                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-tertiary">
                                            <span>{post.category}</span>
                                            <span className="size-1 rounded-full bg-gray-300" />
                                            <span>{post.word_count} words</span>
                                            <span className="size-1 rounded-full bg-gray-300" />
                                            <span className="inline-flex items-center gap-1">
                                                <VisibilityIcon className="size-3" /> {formatNumber(post.views)}
                                            </span>
                                            <span className="size-1 rounded-full bg-gray-300" />
                                            <span>Updated {relativeTime(post.updated_at)}</span>
                                        </p>
                                    </div>
                                </button>

                                <div className="flex items-center gap-3">
                                    <StatusPill status={post.status} />
                                    {post.status === "published" && post.days_left != null ? (
                                        <div className="hidden w-24 sm:block">
                                            <Meter value={Math.max(4, Math.min(100, (post.days_left / 30) * 100))} tone={post.days_left <= 3 ? "orange" : "brand"} height="h-1.5" />
                                            <p className="mt-1 text-[11px] text-tertiary">{post.days_left}d to recycle</p>
                                        </div>
                                    ) : null}
                                    <div className="flex items-center gap-1">
                                        {post.status === "draft" || post.status === "scheduled" ? (
                                            <button
                                                type="button"
                                                onClick={() => act("publish", post)}
                                                title="Publish now"
                                                className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-[#eef1f4] hover:text-[#1f2933]"
                                            >
                                                <SendIcon className="size-4" />
                                            </button>
                                        ) : null}
                                        {post.status === "published" ? (
                                            <button
                                                type="button"
                                                onClick={() => act("recycle", post)}
                                                title="Recycle now"
                                                className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-[#f5f6f7] hover:text-[#1f2933]"
                                            >
                                                <HistoryIcon className="size-4" />
                                            </button>
                                        ) : null}
                                        {post.status === "recycled" ? (
                                            <button
                                                type="button"
                                                onClick={() => act("restore", post)}
                                                title="Restore to drafts"
                                                className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-[#eceff2] hover:text-[#1f2933]"
                                            >
                                                <RefreshIcon className="size-4" />
                                            </button>
                                        ) : null}
                                        <button
                                            type="button"
                                            onClick={() => setEditing(post)}
                                            title="Edit"
                                            className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-secondary"
                                        >
                                            <EditIcon className="size-4" />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setSelected(post)}
                                            title="Details"
                                            className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-secondary"
                                        >
                                            <ArrowOutwardIcon className="size-4" />
                                        </button>
                                    </div>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </Card>

            {/* Details drawer */}
            <Modal isOpen={Boolean(selected)} onClose={() => setSelected(null)} title={selected?.title ?? "Post"} description={selected ? `${selected.category} · ${selected.word_count} words` : undefined} size="lg">
                {selected ? (
                    <div className="space-y-4">
                        <div className="flex flex-wrap items-center gap-2">
                            <StatusPill status={selected.status} />
                            {selected.tags.map((tag) => (
                                <span key={tag} className="rounded-md bg-secondary px-2 py-0.5 text-xs font-medium text-tertiary">#{tag}</span>
                            ))}
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                            {[
                                { label: "Published", value: selected.published_at ? formatDateTime(selected.published_at) : "Not published" },
                                { label: "Recycle date", value: selected.unpublish_at ? formatDate(selected.unpublish_at) : "—" },
                                { label: "Days left", value: selected.days_left != null ? `${selected.days_left} days` : "—" },
                                { label: "Recycled at", value: selected.recycled_at ? formatDateTime(selected.recycled_at) : "—" },
                                { label: "Author", value: selected.author },
                                { label: "Views", value: formatNumber(selected.views) },
                            ].map((row) => (
                                <div key={row.label} className="flex items-baseline justify-between gap-2 border-b border-[#e4e7ec] py-1.5">
                                    <p className="text-xs font-medium text-[#667085]">{row.label}</p>
                                    <p className="text-sm font-medium text-[#1f2933]">{row.value}</p>
                                </div>
                            ))}
                        </div>
                        {/* Where the post is, application by application. A publish is only
                            real once an application has answered, so the answer is shown. */}
                        <div className="border-t border-[#e4e7ec] pt-2">
                            <p className="text-xs font-semibold uppercase tracking-wide text-quaternary">Applications</p>
                            {apps.length ? (
                                <ul className="mt-1 divide-y divide-[#e4e7ec]">
                                    {apps.map((app) => {
                                        const record = records.find((row) => row.app_id === app.id);
                                        const live = Boolean(record?.ok && !record.unpublished_at);
                                        return (
                                            <li key={app.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                                                <div className="min-w-0">
                                                    <p className="text-sm font-medium text-[#1f2933]">{app.name}</p>
                                                    <p className="text-xs text-[#667085]">
                                                        {live
                                                            ? record?.remote_url || "Published"
                                                            : record && !record.ok
                                                              ? record.message
                                                              : app.auto_publish
                                                                ? "Receives published posts automatically"
                                                                : "Not published here yet"}
                                                    </p>
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    {live ? <CheckIcon className="size-4 text-[#1f2933]" /> : null}
                                                    {record && !record.ok ? <ErrorOutlineIcon className="size-4 text-[#b42318]" /> : null}
                                                    {live && record?.remote_url ? (
                                                        <a
                                                            href={record.remote_url}
                                                            target="_blank"
                                                            rel="noreferrer"
                                                            className="text-xs font-medium text-[#1f2933] underline underline-offset-2"
                                                        >
                                                            Open
                                                        </a>
                                                    ) : null}
                                                    {live ? (
                                                        <Button size="sm" color="secondary" onClick={() => sendTo(app, "remove")}>
                                                            Remove
                                                        </Button>
                                                    ) : (
                                                        <Button size="sm" color="secondary" onClick={() => sendTo(app, "send")}>
                                                            <SendIcon className="size-4" data-icon /> Send
                                                        </Button>
                                                    )}
                                                </div>
                                            </li>
                                        );
                                    })}
                                </ul>
                            ) : (
                                <p className="mt-1 text-xs text-[#667085]">
                                    No application is linked yet. Add dev.to in Linked applications, then send the post.
                                </p>
                            )}
                        </div>
                        <div>
                            <p className="text-xs font-semibold uppercase tracking-wide text-quaternary">Summary</p>
                            <p className="mt-1 text-sm text-secondary">{selected.excerpt || "No summary yet."}</p>
                        </div>
                        <div>
                            <p className="whitespace-pre-line text-sm leading-6 text-[#475467]">{selected.content.slice(0, 700) || "No content."}</p>
                        </div>
                        <div className="flex flex-wrap gap-2 border-t border-secondary pt-3">
                            {selected.status !== "published" ? (
                                <Button size="sm" color="primary" onClick={() => { act("publish", selected); setSelected(null); }}>
                                    <SendIcon className="size-4" data-icon /> Publish
                                </Button>
                            ) : (
                                <Button size="sm" color="secondary" onClick={() => { act("recycle", selected); setSelected(null); }}>
                                    <HistoryIcon className="size-4" data-icon /> Recycle now
                                </Button>
                            )}
                            <Button size="sm" color="secondary" onClick={() => { setEditing(selected); setSelected(null); }}>
                                <EditIcon className="size-4" data-icon /> Edit
                            </Button>
                            <Button size="sm" color="secondary-destructive" onClick={() => act("delete", selected)}>
                                <DeleteIcon className="size-4" data-icon /> Delete
                            </Button>
                        </div>
                    </div>
                ) : null}
            </Modal>

            <EditPostModal post={editing} onClose={() => setEditing(null)} onSaved={load} />
        </div>
    );
};

const EditPostModal = ({ post, onClose, onSaved }: { post: Post | null; onClose: () => void; onSaved: () => void }) => {
    const [title, setTitle] = useState("");
    const [excerpt, setExcerpt] = useState("");
    const [content, setContent] = useState("");
    const [category, setCategory] = useState("Growth");
    const [tags, setTags] = useState("");
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!post) return;
        setTitle(post.title);
        setExcerpt(post.excerpt);
        setContent(post.content);
        setCategory(post.category);
        setTags(post.tags.join(", "));
    }, [post]);

    if (!post) return null;

    const save = async () => {
        setSaving(true);
        try {
            await api.updatePost(post.id, {
                title,
                excerpt,
                content,
                category,
                tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean) as any,
            });
            toast.success("Post updated.");
            onSaved();
            onClose();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not update the post.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            isOpen={Boolean(post)}
            onClose={onClose}
            title="Edit post"
            description="Changes do not reset the recycle clock. Publishing again does."
            size="lg"
            footer={
                <>
                    <Button color="secondary" size="sm" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button color="primary" size="sm" onClick={save} isLoading={saving}>
                        Save changes
                    </Button>
                </>
            }
        >
            <Stack spacing={2}>
                <TextField id="edit-title" label="Title" value={title} onChange={(event) => setTitle(event.target.value)} />
                <TextField id="edit-excerpt" label="Summary" value={excerpt} onChange={(event) => setExcerpt(event.target.value)} multiline minRows={2} />
                <RichTextEditor value={content} onChange={setContent} placeholder="Write the post…" />
                <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
                    <TextField id="edit-category" label="Category" select value={category} onChange={(event) => setCategory(event.target.value)}>
                        {["Growth", "Engineering", "Automation", "Analytics", "Strategy", "General"].map((option) => (
                            <MenuItem key={option} value={option}>
                                {option}
                            </MenuItem>
                        ))}
                    </TextField>
                    <TextField id="edit-tags" label="Tags" value={tags} onChange={(event) => setTags(event.target.value)} />
                </Box>
            </Stack>
        </Modal>
    );
};

export const Icons = { PersonIcon };
