import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import SaveIcon from "@mui/icons-material/Save";
import SendIcon from "@mui/icons-material/Send";
import { useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { RichTextEditor, type RichTextHandle } from "@/components/app/RichTextEditor";
import { PageHeader } from "@/components/app/ui";
import { api } from "@/lib/api";
import { coverGradients, coverKeys } from "@/lib/format";
import { cx } from "@/utils/cx";

const CATEGORIES = ["Growth", "Engineering", "Automation", "Analytics", "Strategy", "General"];

/**
 * Full-page composer. A blog is written here — not in a dialog — with the
 * rich-text editor occupying the page and the metadata alongside it.
 */
export const CreateBlog = () => {
    const navigate = useNavigate();
    const [params] = useSearchParams();
    const editorRef = useRef<RichTextHandle>(null);

    const [title, setTitle] = useState("");
    const [excerpt, setExcerpt] = useState("");
    const [content, setContent] = useState("");
    const [category, setCategory] = useState("Growth");
    const [tags, setTags] = useState("");
    const [cover, setCover] = useState("violet");
    const [saving, setSaving] = useState(false);

    // Opening the composer from a filtered list keeps the reader's context.
    const returnTo = params.get("from") ?? "my-blogs";

    const submit = async (publish: boolean) => {
        if (title.trim().length < 3) {
            toast.error("Give your post a title first.");
            return;
        }
        const markdown = editorRef.current?.getMarkdown() ?? content;
        setSaving(true);
        try {
            const { post } = await api.createPost({
                title: title.trim(),
                excerpt: excerpt.trim(),
                content: markdown,
                category,
                tags: tags
                    .split(",")
                    .map((tag) => tag.trim())
                    .filter(Boolean) as never,
                cover,
            });
            if (publish) {
                const { post: published } = await api.publishPost(post.id);
                toast.success(`Published. Recycle date: ${new Date(published.unpublish_at || Date.now()).toLocaleDateString()}`);
            } else {
                toast.success("Draft saved.");
            }
            navigate(`/${returnTo}`);
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not save the post.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <Stack spacing={3}>
            <PageHeader
                title="Create blog"
                actions={
                    <>
                        <Button onClick={() => navigate(-1)} disabled={saving}>
                            Cancel
                        </Button>
                        <Button onClick={() => submit(false)} disabled={saving} startIcon={<SaveIcon />}>
                            Save draft
                        </Button>
                        <Button variant="contained" onClick={() => submit(true)} disabled={saving} startIcon={<SendIcon />}>
                            Publish
                        </Button>
                    </>
                }
            />

            <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 320px" }, alignItems: "start" }}>
                {/* ---- Editor ---- */}
                <Paper variant="outlined" sx={{ overflow: "hidden" }}>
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
                        <RichTextEditor ref={editorRef} value={content} onChange={setContent} placeholder="Write the post…" />
                    </Box>
                </Paper>

                {/* ---- Metadata ---- */}
                <Stack spacing={2}>
                    <Paper variant="outlined" sx={{ p: 2.5 }}>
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
                    </Paper>

                    <Paper variant="outlined" sx={{ p: 2.5 }}>
                        <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1.5 }}>
                            Cover
                        </Typography>
                        <div className="flex flex-wrap gap-2">
                            {coverKeys.map((key) => (
                                <button
                                    key={key}
                                    type="button"
                                    aria-label={`Cover ${key}`}
                                    onClick={() => setCover(key)}
                                    className={cx(
                                        "size-8 rounded-lg ring-2 ring-offset-2 transition",
                                        coverGradients[key],
                                        cover === key ? "ring-[#1f2933]" : "ring-transparent",
                                    )}
                                />
                            ))}
                        </div>
                    </Paper>
                </Stack>
            </Box>
        </Stack>
    );
};
