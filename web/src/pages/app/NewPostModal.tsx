import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Send01 } from "@untitledui/icons";

import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Label } from "@/components/base/input/label";
import { TextArea } from "@/components/base/textarea/textarea";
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
            description="Drafts are private until you publish. Publishing starts the recycle clock."
            footer={
                <>
                    <Button color="secondary" size="sm" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button color="secondary" size="sm" onClick={() => submit(false)} isLoading={saving}>
                        Save draft
                    </Button>
                    <Button color="primary" size="sm" onClick={() => submit(true)} isLoading={saving}>
                        <Send01 className="size-4" data-icon /> Publish now
                    </Button>
                </>
            }
        >
            <div className="space-y-4">
                <div>
                    <Label htmlFor="post-title">Title</Label>
                    <Input id="post-title" placeholder="How we halved our publishing time" value={title} onChange={setTitle} className="mt-1.5" />
                </div>
                <div>
                    <Label htmlFor="post-excerpt">Short summary</Label>
                    <TextArea
                        id="post-excerpt"
                        placeholder="One or two lines that appear on cards and social previews."
                        value={excerpt}
                        onChange={setExcerpt}
                        rows={2}
                        className="mt-1.5"
                    />
                </div>
                <div>
                    <Label htmlFor="post-content">Content</Label>
                    <TextArea
                        id="post-content"
                        placeholder="Markdown is supported…"
                        value={content}
                        onChange={setContent}
                        rows={6}
                        className="mt-1.5"
                    />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                        <Label htmlFor="post-category">Category</Label>
                        <select
                            id="post-category"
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
                        <Label htmlFor="post-tags">Tags</Label>
                        <Input id="post-tags" placeholder="seo, workflow" value={tags} onChange={setTags} className="mt-1.5" />
                    </div>
                </div>
                <div>
                    <Label>Cover colour</Label>
                    <div className="mt-2 flex flex-wrap gap-2">
                        {coverKeys.map((key) => (
                            <button
                                key={key}
                                type="button"
                                aria-label={`Cover ${key}`}
                                onClick={() => setCover(key)}
                                className={cx(
                                    "size-8 rounded-lg bg-gradient-to-br ring-2 ring-offset-2 transition",
                                    coverGradients[key],
                                    cover === key ? "ring-[#7f56d9]" : "ring-transparent",
                                )}
                            />
                        ))}
                    </div>
                </div>
            </div>
        </Modal>
    );
};
