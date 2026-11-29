import InputAdornment from "@mui/material/InputAdornment";
import TextField from "@mui/material/TextField";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import MenuBookIcon from "@mui/icons-material/MenuBook";
import HistoryIcon from "@mui/icons-material/History";
import VisibilityIcon from "@mui/icons-material/Visibility";
import TuneIcon from "@mui/icons-material/Tune";
import AddIcon from "@mui/icons-material/Add";
import RefreshIcon from "@mui/icons-material/Refresh";
import SearchIcon from "@mui/icons-material/Search";

import { Button } from "@/components/base/buttons/button";
import { CoverSwatch } from "@/components/app/CoverField";
import { Card, CardGroup, EmptyState, PageHeader, Skeleton, StatusPill } from "@/components/app/ui";
import { api, type Post } from "@/lib/api";
import { coverGradients, formatNumber, relativeTime, useDebounced } from "@/lib/format";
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

    return (
        <div className="space-y-5">
            <PageHeader
                title="Blogs"
                actions={
                    <Button color="primary" size="sm" onClick={() => navigate("/blogs/new")}>
                        <AddIcon className="size-4" data-icon /> New post
                    </Button>
                }
            />

            <Card className="flex flex-wrap items-center gap-3 px-4 py-3">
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
                <div className="flex flex-wrap items-center gap-2">
                    {FILTERS.map((option) => (
                        <button
                            key={option}
                            type="button"
                            onClick={() => setFilter(option)}
                            className={cx(
                                "px-1 py-1 text-xs font-semibold capitalize transition",
                                filter === option ? "text-[#1f2933] underline underline-offset-4" : "text-[#98a2b3] hover:text-[#475467]",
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
                        <Skeleton key={key} className="h-64" />
                    ))}
                </div>
            ) : grouped.length === 0 ? (
                <Card>
                    <EmptyState
                        icon={<MenuBookIcon className="size-5" />}
                        title="No posts match this view"
                        action={
                            <Button color="primary" size="sm" onClick={() => navigate("/blogs/new")}>
                                <AddIcon className="size-4" data-icon /> Create post
                            </Button>
                        }
                    />
                </Card>
            ) : (
                <>
                    {grouped.length ? (
                        <CardGroup>
                            {grouped.map((post) => (
                                <div key={post.id} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:gap-4">
                                    <CoverSwatch post={post} className="hidden size-10 shrink-0 sm:block" />
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2">
                                            <StatusPill status={post.status} />
                                            <span className="text-xs text-[#98a2b3]">{post.category}</span>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => navigate(`/blogs/${post.id}/edit?from=blogs`)}
                                            title="Open in the editor"
                                            className="mt-1 block max-w-full truncate text-left text-sm font-semibold text-[#1f2933] hover:underline"
                                        >
                                            {post.title}
                                        </button>
                                        <p className="mt-0.5 line-clamp-1 text-xs text-[#667085]">{post.excerpt || post.content.slice(0, 120)}</p>
                                    </div>
                                    <div className="flex items-center gap-4 text-xs text-[#667085] sm:w-56 sm:justify-end">
                                        <span className="inline-flex items-center gap-1">
                                            <VisibilityIcon className="size-3.5" /> {formatNumber(post.views)}
                                        </span>
                                        {post.status === "published" ? (
                                            <span className="inline-flex items-center gap-1 font-medium text-[#1f2933]">
                                                <HistoryIcon className="size-3.5" /> {post.days_left}d left
                                            </span>
                                        ) : post.status === "recycled" ? (
                                            <span>Recycled {relativeTime(post.recycled_at)}</span>
                                        ) : (
                                            <span>Updated {relativeTime(post.updated_at)}</span>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </CardGroup>
                    ) : null}
                </>
            )}

            <div className="flex justify-end">
                <Button size="sm" color="secondary" onClick={() => navigate("/settings?tab=publishing")}>
                    <TuneIcon className="size-4" data-icon /> Recycle period
                </Button>
            </div>

        </div>
    );
};
