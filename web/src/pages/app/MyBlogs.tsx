import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
    ArrowUpRight,
    BookOpen01,
    Calendar,
    Check,
    ClockRewind,
    Edit04,
    Eye,
    Plus,
    RefreshCw03,
    Send01,
    Trash01,
    User01,
} from "@untitledui/icons";

import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Label } from "@/components/base/input/label";
import { TextArea } from "@/components/base/textarea/textarea";
import { Card, CardHeader, EmptyState, PageHeader, Skeleton, StatusPill } from "@/components/app/ui";
import { Meter } from "@/components/app/widgets";
import { Modal } from "@/components/app/Modal";
import { NewPostModal } from "@/pages/app/NewPostModal";
import { api, type Post } from "@/lib/api";
import { coverGradients, formatDate, formatDateTime, formatNumber, relativeTime } from "@/lib/format";
import { cx } from "@/utils/cx";

export const MyBlogs = () => {
    const [posts, setPosts] = useState<Post[] | null>(null);
    const [tab, setTab] = useState<"all" | "published" | "draft" | "scheduled" | "recycled">("all");
    const [selected, setSelected] = useState<Post | null>(null);
    const [editing, setEditing] = useState<Post | null>(null);
    const [newPost, setNewPost] = useState(false);
    const [params] = useSearchParams();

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
                const { post: updated } = await api.publishPost(post.id);
                toast.success(`Published. It will be recycled on ${formatDate(updated.unpublish_at)}.`);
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
                eyebrow="Workspace"
                title="My Blogs"
                description="Your personal library. Publish, recycle, restore or edit any post — the recycle date is recalculated every time you publish."
                actions={
                    <>
                        <Button color="secondary" size="sm" onClick={load}>
                            <RefreshCw03 className="size-4" data-icon /> Refresh
                        </Button>
                        <Button color="primary" size="sm" onClick={() => setNewPost(true)}>
                            <Plus className="size-4" data-icon /> New post
                        </Button>
                    </>
                }
            />

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {[
                    { key: "published", label: "Published", tone: "success", icon: Send01 },
                    { key: "scheduled", label: "Scheduled", tone: "blue", icon: Calendar },
                    { key: "draft", label: "Drafts", tone: "gray", icon: Edit04 },
                    { key: "recycled", label: "Recycled", tone: "warning", icon: ClockRewind },
                ].map((item) => {
                    const palette: Record<string, string> = {
                        success: "from-[#ecfdf3] to-white text-[#067647]",
                        blue: "from-[#eff8ff] to-white text-[#175cd3]",
                        gray: "from-[#f9fafb] to-white text-[#344054]",
                        warning: "from-[#fffcf5] to-white text-[#b54708]",
                    };
                    return (
                        <button
                            key={item.key}
                            type="button"
                            onClick={() => setTab(item.key as typeof tab)}
                            className={cx(
                                "card-soft flex items-center gap-3 rounded-xl border bg-gradient-to-br p-4 text-left transition hover:-translate-y-0.5",
                                palette[item.tone],
                                tab === item.key ? "border-brand-300 ring-2 ring-brand/20" : "border-secondary",
                            )}
                        >
                            <span className="flex size-10 items-center justify-center rounded-lg bg-white/80 shadow-xs">
                                <item.icon className="size-5" />
                            </span>
                            <div>
                                <p className="text-xl font-semibold">{counts[item.key as keyof typeof counts]}</p>
                                <p className="text-xs font-medium opacity-80">{item.label}</p>
                            </div>
                        </button>
                    );
                })}
            </div>

            <Card>
                <CardHeader
                    title="Your posts"
                    subtitle={`${filtered.length} post(s) in this view`}
                    action={
                        <div className="flex rounded-lg border border-secondary p-0.5">
                            {(["all", "published", "scheduled", "draft", "recycled"] as const).map((option) => (
                                <button
                                    key={option}
                                    type="button"
                                    onClick={() => setTab(option)}
                                    className={cx(
                                        "rounded-md px-2.5 py-1 text-xs font-semibold capitalize transition",
                                        tab === option ? "bg-primary text-primary shadow-xs" : "text-tertiary hover:text-secondary",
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
                            <Skeleton key={key} className="h-16 rounded-xl" />
                        ))}
                    </div>
                ) : filtered.length === 0 ? (
                    <EmptyState
                        icon={<BookOpen01 className="size-5" />}
                        title="Nothing here yet"
                        description="Posts you create appear in this list with their recycle countdown."
                        action={
                            <Button size="sm" color="primary" onClick={() => setNewPost(true)}>
                                <Plus className="size-4" data-icon /> New post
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
                                    <span className={cx("size-11 shrink-0 rounded-lg bg-gradient-to-br", coverGradients[post.cover] ?? coverGradients.violet)} />
                                    <div className="min-w-0">
                                        <p className="truncate text-sm font-semibold text-primary">{post.title}</p>
                                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-tertiary">
                                            <span>{post.category}</span>
                                            <span className="size-1 rounded-full bg-gray-300" />
                                            <span>{post.word_count} words</span>
                                            <span className="size-1 rounded-full bg-gray-300" />
                                            <span className="inline-flex items-center gap-1">
                                                <Eye className="size-3" /> {formatNumber(post.views)}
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
                                                className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-success-50 hover:text-success-700"
                                            >
                                                <Send01 className="size-4" />
                                            </button>
                                        ) : null}
                                        {post.status === "published" ? (
                                            <button
                                                type="button"
                                                onClick={() => act("recycle", post)}
                                                title="Recycle now"
                                                className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-warning-50 hover:text-warning-700"
                                            >
                                                <ClockRewind className="size-4" />
                                            </button>
                                        ) : null}
                                        {post.status === "recycled" ? (
                                            <button
                                                type="button"
                                                onClick={() => act("restore", post)}
                                                title="Restore to drafts"
                                                className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-blue-light-50 hover:text-blue-light-700"
                                            >
                                                <RefreshCw03 className="size-4" />
                                            </button>
                                        ) : null}
                                        <button
                                            type="button"
                                            onClick={() => setEditing(post)}
                                            title="Edit"
                                            className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-secondary"
                                        >
                                            <Edit04 className="size-4" />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setSelected(post)}
                                            title="Details"
                                            className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-secondary"
                                        >
                                            <ArrowUpRight className="size-4" />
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
                                <div key={row.label} className="rounded-xl border border-secondary p-3">
                                    <p className="text-xs font-medium text-quaternary">{row.label}</p>
                                    <p className="mt-0.5 text-sm font-semibold text-primary">{row.value}</p>
                                </div>
                            ))}
                        </div>
                        {selected.sync_platforms.length ? (
                            <div className="flex items-center gap-2 rounded-xl bg-success-50 p-3 text-xs text-success-700">
                                <Check className="size-4" /> Syndicated to {selected.sync_platforms.join(", ")}
                            </div>
                        ) : null}
                        <div>
                            <p className="text-xs font-semibold uppercase tracking-wide text-quaternary">Summary</p>
                            <p className="mt-1 text-sm text-secondary">{selected.excerpt || "No summary yet."}</p>
                        </div>
                        <div className="rounded-xl border border-secondary bg-secondary/50 p-3">
                            <p className="whitespace-pre-line text-sm leading-6 text-secondary">{selected.content.slice(0, 700) || "No content."}</p>
                        </div>
                        <div className="flex flex-wrap gap-2 border-t border-secondary pt-3">
                            {selected.status !== "published" ? (
                                <Button size="sm" color="primary" onClick={() => { act("publish", selected); setSelected(null); }}>
                                    <Send01 className="size-4" data-icon /> Publish
                                </Button>
                            ) : (
                                <Button size="sm" color="secondary" onClick={() => { act("recycle", selected); setSelected(null); }}>
                                    <ClockRewind className="size-4" data-icon /> Recycle now
                                </Button>
                            )}
                            <Button size="sm" color="secondary" onClick={() => { setEditing(selected); setSelected(null); }}>
                                <Edit04 className="size-4" data-icon /> Edit
                            </Button>
                            <Button size="sm" color="secondary-destructive" onClick={() => act("delete", selected)}>
                                <Trash01 className="size-4" data-icon /> Delete
                            </Button>
                        </div>
                    </div>
                ) : null}
            </Modal>

            <EditPostModal post={editing} onClose={() => setEditing(null)} onSaved={load} />
            <NewPostModal isOpen={newPost} onClose={() => setNewPost(false)} />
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
            <div className="space-y-4">
                <div>
                    <Label htmlFor="edit-title">Title</Label>
                    <Input id="edit-title" value={title} onChange={setTitle} className="mt-1.5" />
                </div>
                <div>
                    <Label htmlFor="edit-excerpt">Summary</Label>
                    <TextArea id="edit-excerpt" value={excerpt} onChange={setExcerpt} rows={2} className="mt-1.5" />
                </div>
                <div>
                    <Label htmlFor="edit-content">Content</Label>
                    <TextArea id="edit-content" value={content} onChange={setContent} rows={8} className="mt-1.5" />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                        <Label htmlFor="edit-category">Category</Label>
                        <select
                            id="edit-category"
                            value={category}
                            onChange={(event) => setCategory(event.target.value)}
                            className="mt-1.5 h-10 w-full rounded-lg border border-primary bg-primary px-3 text-sm text-primary shadow-xs outline-none focus:border-brand focus:ring-4 focus:ring-brand/10"
                        >
                            {["Growth", "Engineering", "Automation", "Analytics", "Strategy", "General"].map((option) => (
                                <option key={option} value={option}>
                                    {option}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <Label htmlFor="edit-tags">Tags</Label>
                        <Input id="edit-tags" value={tags} onChange={setTags} className="mt-1.5" />
                    </div>
                </div>
            </div>
        </Modal>
    );
};

export const Icons = { User01 };
