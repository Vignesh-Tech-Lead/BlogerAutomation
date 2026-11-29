import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import SendIcon from "@mui/icons-material/Send";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { Modal } from "@/components/app/Modal";
import { api } from "@/lib/api";
import { coverGradients, coverKeys } from "@/lib/format";
import { cx } from "@/utils/cx";

export const NewPostModal = ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) => {
    const navigate = useNavigate();
    const [title, setTitle] = useState("");
    const [excerpt, setExcerpt] = useState("");
    const [content, setContent] = useState("");
    const [category, setCategory] = useState("Growth");
    const [tags, setTags] = useState("");
    const [cover, setCover] = useState("violet");
    const [saving, setSaving] = useState(false);

    const reset = () => {
        setTitle("");
        setExcerpt("");
        setContent("");
        setTags("");
        setCategory("Growth");
        setCover("violet");
    };

    const submit = async (publish: boolean) => {
        if (title.trim().length < 3) {
            toast.error("Give your post a title first.");
            return;
        }
        setSaving(true);
        try {
            const { post } = await api.createPost({ title, excerpt, content, category, tags: tags.split(",").map((t) => t.trim()).filter(Boolean) as any, cover });
            if (publish) {
                const { post: published } = await api.publishPost(post.id);
                toast.success(`Published. Recycle date: ${new Date(published.unpublish_at || Date.now()).toLocaleDateString()}`);
            } else {
                toast.success("Draft saved.");
            }
            reset();
            onClose();
            navigate("/my-blogs");
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not save the post.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title="Create a new post"
            description=""
            footer={
                <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end", width: "100%" }}>
                    <Button onClick={onClose}>Cancel</Button>
                    <Button onClick={() => submit(false)} disabled={saving}>
                        Save draft
                    </Button>
                    <Button variant="contained" onClick={() => submit(true)} disabled={saving} startIcon={<SendIcon />}>
                        Publish now
                    </Button>
                </Stack>
            }
        >
            <Stack spacing={2}>
                <TextField id="post-title" label="Title" placeholder="How we halved our publishing time" value={title} onChange={(event) => setTitle(event.target.value)} required />
                <TextField id="post-excerpt" label="Short summary" value={excerpt} onChange={(event) => setExcerpt(event.target.value)} multiline minRows={2} />
                <TextField id="post-content" label="Content" value={content} onChange={(event) => setContent(event.target.value)} multiline minRows={6} />
                <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
                    <TextField id="post-category" label="Category" select value={category} onChange={(event) => setCategory(event.target.value)}>
                        {["Growth", "Engineering", "Automation", "Analytics", "Strategy", "General"].map((option) => (
                            <MenuItem key={option} value={option}>
                                {option}
                            </MenuItem>
                        ))}
                    </TextField>
                    <TextField id="post-tags" label="Tags" placeholder="seo, workflow" value={tags} onChange={(event) => setTags(event.target.value)} />
                </Box>
                <div>
                    <Typography variant="caption" color="text.secondary">
                        Cover colour
                    </Typography>
                    <div className="mt-2 flex flex-wrap gap-2">
                        {coverKeys.map((key) => (
                            <button
                                key={key}
                                type="button"
                                aria-label={`Cover ${key}`}
                                onClick={() => setCover(key)}
                                className={cx(
                                    "size-8 rounded-lg ring-2 ring-offset-2 transition",
                                    coverGradients[key],
                                    cover === key ? "ring-[#7f56d9]" : "ring-transparent",
                                )}
                            />
                        ))}
                    </div>
                </div>
            </Stack>
        </Modal>
    );
};
