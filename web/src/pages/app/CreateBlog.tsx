import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import SaveIcon from "@mui/icons-material/Save";
import ScheduleIcon from "@mui/icons-material/Schedule";
import SendIcon from "@mui/icons-material/Send";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { CoverField } from "@/components/app/CoverField";
import { RichTextEditor, type RichTextHandle } from "@/components/app/RichTextEditor";
import { Card, PageHeader } from "@/components/app/ui";
import { ScheduleDialog } from "@/components/app/ScheduleDialog";
import { api, type Post } from "@/lib/api";
import { formatDateTime } from "@/lib/format";

const CATEGORIES = ["Growth", "Engineering", "Automation", "Analytics", "Strategy", "General"];

/**
 * Full-page composer, for both a new post and an existing one.
 *
 * `/blogs/new` creates; `/blogs/:id/edit` loads the post it is given. The page
 * only renders the editor once the post's content is in state, because the
 * editor builds its document when it mounts.
 */
export const CreateBlog = () => {
    const navigate = useNavigate();
    const [params] = useSearchParams();
    const { id } = useParams();
    const editing = Boolean(id);
    const editorRef = useRef<RichTextHandle>(null);

    const [post, setPost] = useState<Post | null>(null);
    const [loading, setLoading] = useState(editing);
    const [loadError, setLoadError] = useState<string | null>(null);

    const [title, setTitle] = useState("");
    const [excerpt, setExcerpt] = useState("");
    const [content, setContent] = useState("");
    const [category, setCategory] = useState("Growth");
    const [tags, setTags] = useState("");
    const [cover, setCover] = useState("violet");
    const [saving, setSaving] = useState(false);
    const [scheduleOpen, setScheduleOpen] = useState(false);
    /** Applications whose live article the last save refreshed. */
    const [liveNotice, setLiveNotice] = useState<string | null>(null);

    // Opening the composer from a filtered list keeps the reader's context.
    const returnTo = params.get("from") ?? "my-blogs";

    useEffect(() => {
        if (!editing) return;
        let active = true;
        setLoading(true);
        api.post(id as string)
            .then(({ post: loaded }) => {
                if (!active) return;
                setPost(loaded);
                setTitle(loaded.title);
                setExcerpt(loaded.excerpt);
                setContent(loaded.content);
                setCategory(loaded.category);
                setTags(loaded.tags.join(", "));
                setCover(loaded.cover || "violet");
            })
            .catch((error) => active && setLoadError(error instanceof Error ? error.message : "Could not open that post."))
            .finally(() => active && setLoading(false));
        return () => {
            active = false;
        };
    }, [editing, id]);

    const fields = () => ({
        title: title.trim(),
        excerpt: excerpt.trim(),
        content: editorRef.current?.getMarkdown() ?? content,
        cover,
        category,
        tags: tags
            .split(",")
            .map((tag) => tag.trim())
            .filter(Boolean) as never,
    });

    /** Save (create or update) and hand back the stored post. */
    const persist = async () => {
        const body = fields();
        if (editing) {
            const { post: saved, live_update: liveUpdate } = await api.updatePost(post!.id, body);
            const updated = liveUpdate?.updated ?? [];
            const failed = liveUpdate?.failed ?? [];
            if (failed.length) {
                setLiveNotice(`Saved here, but ${failed.map((row) => `${row.app} could not be updated (${row.message})`).join("; ")}.`);
            } else if (updated.length) {
                setLiveNotice(`The live copy on ${updated.join(", ")} was updated.`);
            }
            return saved;
        }
        return (await api.createPost(body)).post;
    };

    const submit = async (publish: boolean) => {
        if (title.trim().length < 3) {
            toast.error("Give your post a title first.");
            return;
        }
        setSaving(true);
        try {
            const saved = await persist();
            if (publish) {
                const { post: published, publish: report } = await api.publishPost(saved.id);
                const synced = report?.synced ?? [];
                const failed = report?.failed ?? [];
                if (synced.length) {
                    toast.success(`Published to ${synced.join(", ")}. Recycle date: ${new Date(published.unpublish_at || Date.now()).toLocaleDateString()}`);
                } else if (failed.length) {
                    // The post is live here, but no application took it — say so plainly.
                    toast.error(`Saved, but no application accepted it: ${failed.map((row) => `${row.app} — ${row.message}`).join("; ")}`);
                } else {
                    toast.success(`Published. Recycle date: ${new Date(published.unpublish_at || Date.now()).toLocaleDateString()}`);
                }
            } else {
                toast.success(editing ? "Changes saved." : "Draft saved.");
            }
            navigate(`/${returnTo}`);
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not save the post.");
        } finally {
            setSaving(false);
        }
    };

    /** Save first, then let the server hold the post until the chosen moment. */
    const schedule = async (iso: string) => {
        if (title.trim().length < 3) {
            toast.error("Give your post a title first.");
            return;
        }
        setSaving(true);
        try {
            const saved = await persist();
            const { post: scheduled } = await api.schedulePost(saved.id, iso);
            toast.success(`Scheduled for ${formatDateTime(scheduled.scheduled_at)}.`);
            navigate(`/${returnTo}`);
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not schedule the post.");
        } finally {
            setSaving(false);
        }
    };

    if (loadError) {
        return (
            <Stack spacing={2}>
                <PageHeader title="Edit blog" actions={<Button onClick={() => navigate(-1)}>Back</Button>} />
                <Card sx={{ p: 3 }}>
                    <Typography variant="body2" color="error">
                        {loadError}
                    </Typography>
                </Card>
            </Stack>
        );
    }

    return (
        <Stack spacing={3}>
            <PageHeader
                title={editing ? "Edit blog" : "Create blog"}
                actions={
                    <>
                        <Button onClick={() => navigate(-1)} disabled={saving}>
                            Cancel
                        </Button>
                        <Button onClick={() => submit(false)} disabled={saving || loading} startIcon={<SaveIcon />}>
                            {editing ? "Save changes" : "Save draft"}
                        </Button>
                        <Button onClick={() => setScheduleOpen(true)} disabled={saving || loading} startIcon={<ScheduleIcon />}>
                            Publish later
                        </Button>
                        <Button variant="contained" onClick={() => submit(true)} disabled={saving || loading} startIcon={<SendIcon />}>
                            Publish
                        </Button>
                    </>
                }
            />

            {liveNotice ? (
                <Card sx={{ p: 2, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.5 }}>
                    <SendIcon fontSize="small" />
                    <Typography variant="body2" sx={{ flex: 1, minWidth: 220 }}>
                        {liveNotice}
                    </Typography>
                    <Button size="small" onClick={() => setLiveNotice(null)}>
                        Dismiss
                    </Button>
                </Card>
            ) : null}

            {post?.status === "published" ? (
                <Card sx={{ p: 2, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.5 }}>
                    <SendIcon fontSize="small" />
                    <Typography variant="body2" sx={{ flex: 1, minWidth: 220 }}>
                        This post is live. Saving changes updates the article on{" "}
                        <strong>{post.sync_platforms.length ? post.sync_platforms.join(", ") : "every application that has it"}</strong> too, so what
                        you review here is what readers see.
                    </Typography>
                </Card>
            ) : null}

            {post?.status === "scheduled" && post.scheduled_at ? (
                <Card sx={{ p: 2, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.5 }}>
                    <ScheduleIcon fontSize="small" />
                    <Typography variant="body2" sx={{ flex: 1, minWidth: 200 }}>
                        Scheduled to publish on <strong>{formatDateTime(post.scheduled_at)}</strong>.
                    </Typography>
                </Card>
            ) : null}

            <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 280px" }, alignItems: "start" }}>
                {/* ---- Editor ---- */}
                <Card>
                    <Box sx={{ px: 3, pt: 2.5, pb: 1.5, borderBottom: "1px solid", borderColor: "divider" }}>
                        <TextField
                            id="blog-title"
                            label="Title"
                            placeholder="How we halved our publishing time"
                            value={title}
                            onChange={(event) => setTitle(event.target.value)}
                            variant="standard"
                            required
                            slotProps={{ input: { sx: { fontSize: 22, fontWeight: 600 } } }}
                        />
                    </Box>
                    <Box sx={{ px: 4, py: 3 }}>
                        {loading ? (
                            <Box sx={{ minHeight: 480, display: "grid", placeItems: "center" }}>
                                <Typography variant="body2" color="text.secondary">
                                    Opening the post…
                                </Typography>
                            </Box>
                        ) : (
                            <RichTextEditor ref={editorRef} value={content} onChange={setContent} placeholder="Write the post…" />
                        )}
                    </Box>
                </Card>

                {/* ---- Metadata ---- */}
                <Stack spacing={2}>
                    <Card sx={{ p: 2.5 }}>
                        <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1.5 }}>
                            Cover image
                        </Typography>
                        <CoverField value={cover} onChange={setCover} compact />
                    </Card>
                    <Card sx={{ p: 2.5 }}>
                        <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1.5 }}>
                            Details
                        </Typography>
                        <Stack spacing={2}>
                            <TextField id="blog-excerpt" label="Summary" value={excerpt} onChange={(event) => setExcerpt(event.target.value)} multiline minRows={2} />
                            <TextField id="blog-category" label="Category" select value={category} onChange={(event) => setCategory(event.target.value)}>
                                {CATEGORIES.map((option) => (
                                    <MenuItem key={option} value={option}>
                                        {option}
                                    </MenuItem>
                                ))}
                            </TextField>
                            <TextField
                                id="blog-tags"
                                label="Tags"
                                placeholder="seo, workflow"
                                value={tags}
                                onChange={(event) => setTags(event.target.value)}
                                helperText={undefined}
                            />
                        </Stack>
                    </Card>
                </Stack>
            </Box>

            <ScheduleDialog
                open={scheduleOpen}
                onClose={() => setScheduleOpen(false)}
                onSchedule={schedule}
                initial={post?.scheduled_at ?? null}
                title={editing ? "Reschedule" : "Publish later"}
            />
        </Stack>
    );
};
