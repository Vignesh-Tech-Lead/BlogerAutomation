import InputAdornment from "@mui/material/InputAdornment";
import TextField from "@mui/material/TextField";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import ArrowOutwardIcon from "@mui/icons-material/ArrowOutward";
import MenuBookIcon from "@mui/icons-material/MenuBook";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import HistoryIcon from "@mui/icons-material/History";
import EditIcon from "@mui/icons-material/Edit";
import VisibilityIcon from "@mui/icons-material/Visibility";
import TuneIcon from "@mui/icons-material/Tune";
import AddIcon from "@mui/icons-material/Add";
import RefreshIcon from "@mui/icons-material/Refresh";
import SearchIcon from "@mui/icons-material/Search";
import SendIcon from "@mui/icons-material/Send";

import { Button } from "@/components/base/buttons/button";
import { Card, EmptyState, PageHeader, Skeleton, StatusPill } from "@/components/app/ui";
import { NewPostModal } from "@/pages/app/NewPostModal";
import { api, type Post } from "@/lib/api";
import { coverGradients, formatDate, formatNumber, relativeTime, useDebounced } from "@/lib/format";
import { cx } from "@/utils/cx";

const FILTERS = ["all", "published", "scheduled", "draft", "recycled"] as const;

export const Blogs = () => {
    const [posts, setPosts] = useState<Post[] | null>(null);
    const [params] = useSearchParams();
    const initialStatus = params.get("status");
    const [filter, setFilter] = useState<(typeof FILTERS)[number]>(
        initialStatus && (FILTERS as readonly string[]).includes(initialStatus) ? (initialStatus as (typeof FILTERS)[number]) : "all",
    );
    const [search, setSearch] = useState(params.get("search") ?? "");
    const [newPost, setNewPost] = useState(false);
    const debounced = useDebounced(search, 250);
    const navigate = useNavigate();

    const load = () => {
        api.posts({ status: filter, search: debounced })
            .then((result) => setPosts(result.posts))
            .catch((error) => toast.error(error.message));
    };

    useEffect(() => {
        load();
    }, [filter, debounced]);

    const grouped = useMemo(() => {
        const list = posts ?? [];
        return list.filter((post) => post.status !== "recycled" || filter === "recycled");
    }, [posts, filter]);

    const featured = grouped.find((post) => post.status === "published") ?? grouped[0];

    return (
        <div className="space-y-5">
            <PageHeader
                title="Blogs"
                actions={
                    <Button color="primary" size="sm" onClick={() => setNewPost(true)}>
                        <AddIcon className="size-4" data-icon /> New post
                    </Button>
                }
            />

            <Card className="flex flex-wrap items-center gap-3 p-3">
                <TextField
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search posts"
                    sx={{ flex: 1, minWidth: 220 }}
                    slotProps={{
                        input: {
                            startAdornment: (
                                <InputAdornment position="start">
                                    <SearchIcon fontSize="small" />
                                </InputAdornment>
                            ),
                        },
                    }}
                />
                <div className="flex flex-wrap items-center gap-1 rounded-lg border border-secondary bg-secondary/60 p-1">
                    {FILTERS.map((option) => (
                        <button
                            key={option}
                            type="button"
                            onClick={() => setFilter(option)}
                            className={cx(
                                "rounded-md px-2.5 py-1.5 text-xs font-semibold capitalize transition",
                                filter === option ? "bg-primary text-primary shadow-xs" : "text-tertiary hover:text-secondary",
                            )}
                        >
                            {option}
                        </button>
                    ))}
                </div>
                <Button color="secondary" size="sm" onClick={load}>
                    <RefreshIcon className="size-4" data-icon /> Refresh
                </Button>
            </Card>

            {posts === null ? (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {[0, 1, 2, 3, 4, 5].map((key) => (
                        <Skeleton key={key} className="h-64 rounded-2xl" />
                    ))}
                </div>
            ) : grouped.length === 0 ? (
                <Card>
                    <EmptyState
                        icon={<MenuBookIcon className="size-5" />}
                        title="No posts match this view"
                        action={
                            <Button color="primary" size="sm" onClick={() => setNewPost(true)}>
                                <AddIcon className="size-4" data-icon /> Create post
                            </Button>
                        }
                    />
                </Card>
            ) : (
                <>
                    {featured ? (
                        <Card className="overflow-hidden">
                            <div className="grid md:grid-cols-[1.1fr_1fr]">
                                <div className={cx("relative min-h-[190px]", coverGradients[featured.cover] ?? coverGradients.violet)}>
                                    <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_15%,rgba(255,255,255,.5),transparent_45%)]" />
                                    <div className="relative flex h-full flex-col justify-between p-5">
                                        <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-white/85 px-2.5 py-1 text-xs font-semibold text-[#42307d] backdrop-blur">
                                            Featured · {featured.category}
                                        </span>
                                        <div className="flex items-center gap-3 text-xs font-medium text-white/90">
                                            <span className="inline-flex items-center gap-1">
                                                <VisibilityIcon className="size-3.5" /> {formatNumber(featured.views)} views
                                            </span>
                                            <span className="inline-flex items-center gap-1">
                                                <CalendarMonthIcon className="size-3.5" /> {formatDate(featured.published_at)}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                                <div className="flex flex-col justify-center gap-3 p-5">
                                    <div className="flex items-center gap-2">
                                        <StatusPill status={featured.status} />
                                        {featured.unpublish_at ? (
                                            <span className="inline-flex items-center gap-1 rounded-full bg-brand-primary_alt px-2 py-0.5 text-xs font-semibold text-brand-secondary">
                                                <HistoryIcon className="size-3" /> {featured.days_left}d to recycle
                                            </span>
                                        ) : null}
                                    </div>
                                    <h2 className="text-xl font-semibold tracking-[-0.01em] text-primary">{featured.title}</h2>
                                    <p className="text-sm leading-6 text-tertiary">{featured.excerpt || featured.content.slice(0, 160)}</p>
                                    <div className="flex flex-wrap items-center gap-2 pt-1">
                                        <Button size="sm" color="primary" onClick={() => navigate(`/my-blogs?focus=${featured.id}`)}>
                                            Open in My Blogs <ArrowOutwardIcon className="size-4" data-icon />
                                        </Button>
                                        <Button size="sm" color="secondary" onClick={() => navigate(`/my-blogs?focus=${featured.id}`)}>
                                            <EditIcon className="size-4" data-icon /> Edit
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        </Card>
                    ) : null}

                    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                        {grouped.map((post) => (
                            <Card key={post.id} className="group flex flex-col overflow-hidden transition hover:-translate-y-0.5 hover:shadow-lg">
                                <div className={cx("relative h-32", coverGradients[post.cover] ?? coverGradients.violet)}>
                                    <div className="absolute inset-0 bg-[radial-gradient(circle_at_75%_20%,rgba(255,255,255,.45),transparent_45%)]" />
                                    <div className="absolute left-3 top-3">
                                        <StatusPill status={post.status} className="bg-white/90 ring-0 backdrop-blur" />
                                    </div>
                                    <span className="absolute bottom-3 left-3 rounded-md bg-black/25 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur">
                                        {post.category}
                                    </span>
                                </div>
                                <div className="flex flex-1 flex-col gap-2 p-4">
                                    <h3 className="line-clamp-2 text-md font-semibold leading-6 text-primary">{post.title}</h3>
                                    <p className="line-clamp-2 text-sm text-tertiary">{post.excerpt || post.content.slice(0, 120)}</p>
                                    <div className="mt-1 flex flex-wrap gap-1.5">
                                        {post.tags.slice(0, 3).map((tag) => (
                                            <span key={tag} className="rounded-md bg-secondary px-1.5 py-0.5 text-[11px] font-medium text-tertiary">
                                                #{tag}
                                            </span>
                                        ))}
                                    </div>
                                    <div className="mt-auto flex items-center justify-between pt-3 text-xs text-tertiary">
                                        <span className="inline-flex items-center gap-1">
                                            <VisibilityIcon className="size-3.5" /> {formatNumber(post.views)}
                                        </span>
                                        {post.status === "published" ? (
                                            <span className="inline-flex items-center gap-1 font-medium text-warning-700">
                                                <HistoryIcon className="size-3.5" /> {post.days_left}d left
                                            </span>
                                        ) : post.status === "recycled" ? (
                                            <span className="inline-flex items-center gap-1 text-warning-700">Recycled {relativeTime(post.recycled_at)}</span>
                                        ) : (
                                            <span>Updated {relativeTime(post.updated_at)}</span>
                                        )}
                                    </div>
                                </div>
                            </Card>
                        ))}
                    </div>
                </>
            )}

            <div className="flex justify-end">
                <Button size="sm" color="secondary" onClick={() => navigate("/settings?tab=recycle")}>
                    <TuneIcon className="size-4" data-icon /> Recycle period
                </Button>
            </div>

            <NewPostModal isOpen={newPost} onClose={() => setNewPost(false)} />
        </div>
    );
};
