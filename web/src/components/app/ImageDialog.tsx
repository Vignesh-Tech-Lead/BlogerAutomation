import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Modal } from "@/components/app/Modal";
import { api, type ImageStatus, type StoredImage } from "@/lib/api";

/**
 * Insert an image into a post.
 *
 * Two ways in, because both are normal: upload a file from disk, or paste the
 * address of an image that already exists on the web. Either way the result is a
 * Markdown image — `![alt](url)` — which is what dev.to, Mataroa and the editor
 * itself all understand. The file is stored by the API (Supabase Storage when the
 * deployment has it) so the post body only ever carries a URL.
 *
 * Dropping or pasting a file straight into the writing surface is handled by the
 * editor itself and calls `onUpload`; this dialog is the deliberate route, with
 * alt text and a preview before anything is inserted.
 */
export const ImageDialog = ({
    open,
    onClose,
    onInsert,
    onUpload,
    defaultAlt = "",
}: {
    open: boolean;
    onClose: () => void;
    /** Insert the stored image into the document (Markdown). */
    onInsert: (image: StoredImage) => void;
    /** Upload a file and hand back the stored image. */
    onUpload: (file: File) => Promise<StoredImage>;
    defaultAlt?: string;
}) => {
    const [mode, setMode] = useState<"upload" | "link">("upload");
    const [status, setStatus] = useState<ImageStatus | null>(null);
    const [file, setFile] = useState<File | null>(null);
    const [preview, setPreview] = useState<string | null>(null);
    const [url, setUrl] = useState("");
    const [alt, setAlt] = useState(defaultAlt);
    const [busy, setBusy] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (!open) return;
        setAlt(defaultAlt);
        setFile(null);
        setPreview(null);
        setUrl("");
        api.imageStatus()
            .then(setStatus)
            .catch(() => setStatus(null));
    }, [open, defaultAlt]);

    // A local object URL previews the file without an upload round trip.
    useEffect(() => {
        if (!file) return;
        const objectUrl = URL.createObjectURL(file);
        setPreview(objectUrl);
        return () => URL.revokeObjectURL(objectUrl);
    }, [file]);

    const pick = (next: File | null) => {
        if (!next) return;
        if (!next.type.startsWith("image/")) {
            toast.error("Pick an image file — PNG, JPEG, GIF or WebP.");
            return;
        }
        setFile(next);
        if (!alt.trim()) {
            setAlt(
                next.name
                    .replace(/\.[a-z0-9]+$/i, "")
                    .replace(/[-_]+/g, " ")
                    .trim(),
            );
        }
    };

    const limitMb = status ? Math.round((status.storage === "supabase" ? status.max_upload_bytes : status.max_inline_bytes) / (1024 * 1024)) : 2;

    const insert = async () => {
        if (mode === "upload" && !file) {
            toast.error("Choose an image to upload.");
            return;
        }
        if (mode === "link" && !url.trim()) {
            toast.error("Paste the image address.");
            return;
        }
        setBusy(true);
        try {
            let image: StoredImage;
            if (mode === "upload") {
                image = await onUpload(file as File);
            } else {
                image = (await api.linkImage({ url, alt })).image;
            }
            onInsert({ ...image, alt: alt.trim() || image.alt });
            onClose();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "The image could not be added.");
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal
            isOpen={open}
            onClose={onClose}
            title="Insert image"
            footer={
                <>
                    <Button onClick={onClose}>Cancel</Button>
                    <Button variant="contained" onClick={insert} disabled={busy}>
                        {busy ? <CircularProgress size={16} color="inherit" /> : "Insert image"}
                    </Button>
                </>
            }
        >
            <Stack spacing={2}>
                <Tabs value={mode} onChange={(_event, value: "upload" | "link") => setMode(value)} variant="fullWidth">
                    <Tab value="upload" label="Upload a file" />
                    <Tab value="link" label="Use an image URL" />
                </Tabs>

                {mode === "upload" ? (
                    <Box
                        onClick={() => inputRef.current?.click()}
                        onDragOver={(event) => event.preventDefault()}
                        onDrop={(event) => {
                            event.preventDefault();
                            pick(event.dataTransfer.files?.[0] ?? null);
                        }}
                        sx={{
                            border: "1px dashed #d0d5dd",
                            bgcolor: "#f9fafb",
                            px: 2,
                            py: 4,
                            textAlign: "center",
                            cursor: "pointer",
                            "&:hover": { bgcolor: "#f5f6f7" },
                        }}
                    >
                        {preview ? (
                            <Box
                                component="img"
                                src={preview}
                                alt="Selected image preview"
                                sx={{ maxWidth: "100%", maxHeight: 220, mx: "auto", display: "block" }}
                            />
                        ) : (
                            <>
                                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                    Click to choose an image, or drop one here
                                </Typography>
                                <Typography variant="caption" color="text.secondary">
                                    PNG, JPEG, GIF or WebP · up to {limitMb} MB
                                </Typography>
                            </>
                        )}
                        <input
                            ref={inputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/gif,image/webp"
                            hidden
                            onChange={(event) => {
                                pick(event.target.files?.[0] ?? null);
                                event.target.value = "";
                            }}
                        />
                    </Box>
                ) : (
                    <Stack spacing={2}>
                        <TextField
                            autoFocus
                            label="Image URL"
                            placeholder="https://images.unsplash.com/photo-…"
                            value={url}
                            onChange={(event) => setUrl(event.target.value)}
                            helperText="The address is checked before it is inserted; nothing is copied."
                        />
                        {url.trim().match(/^https?:\/\//i) ? (
                            <Box
                                component="img"
                                src={url}
                                alt=""
                                sx={{ maxWidth: "100%", maxHeight: 220, mx: "auto", display: "block", border: "1px solid #e4e7ec" }}
                            />
                        ) : null}
                    </Stack>
                )}

                <TextField
                    label="Alt text"
                    placeholder="What the image shows"
                    value={alt}
                    onChange={(event) => setAlt(event.target.value)}
                    helperText="Read out by screen readers and shown if the image cannot load. Worth filling in."
                />

                {status ? (
                    <Typography variant="caption" color="text.secondary">
                        {status.note}
                    </Typography>
                ) : null}
            </Stack>
        </Modal>
    );
};

/** Size and type limits, phrased for a tooltip or a hint. */
export const imageLimitLabel = (status: ImageStatus | null) => {
    if (!status) return "PNG, JPEG, GIF or WebP";
    const mb = Math.round((status.storage === "supabase" ? status.max_upload_bytes : status.max_inline_bytes) / (1024 * 1024));
    return `PNG, JPEG, GIF or WebP · up to ${mb} MB`;
};
