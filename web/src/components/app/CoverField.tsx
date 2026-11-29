import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import DeleteIcon from "@mui/icons-material/Delete";
import ImageIcon from "@mui/icons-material/Image";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { ImageDialog } from "@/components/app/ImageDialog";
import { api, type Post, type StoredImage } from "@/lib/api";
import { coverGradients } from "@/lib/format";
import { cx } from "@/utils/cx";

/**
 * The post's cover picture.
 *
 * A post's `cover` is either a plain tint (`violet`, `slate`, …) or an image URL,
 * so the list views keep working whichever is chosen. This control is the way in:
 * upload a file, paste an address, or go back to the neutral tint. The chosen
 * value is what the composer saves with the post.
 */
export const CoverField = ({
    value,
    onChange,
    compact = false,
}: {
    value: string;
    onChange: (cover: string) => void;
    compact?: boolean;
}) => {
    const [dialogOpen, setDialogOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const isImage = value.includes("://");

    const upload = async (file: File) => {
        setBusy(true);
        try {
            const { image } = await api.uploadFile(file);
            onChange(image.url);
            toast.success("Cover image added.");
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "The cover image could not be added.");
        } finally {
            setBusy(false);
        }
    };

    return (
        <Stack spacing={1.5}>
            <Box
                sx={{
                    position: "relative",
                    height: compact ? 92 : 148,
                    bgcolor: isImage ? "#f5f6f7" : undefined,
                    backgroundImage: isImage ? `url("${value}")` : undefined,
                    backgroundSize: "cover",
                    backgroundPosition: "center",
                    border: "1px solid",
                    borderColor: "divider",
                }}
                className={isImage ? undefined : coverGradients[value] ?? coverGradients.violet}
            >
                {busy ? (
                    <Box sx={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", bgcolor: "rgba(255,255,255,.7)" }}>
                        <CircularProgress size={22} />
                    </Box>
                ) : null}
                {!isImage && !compact ? (
                    <Typography
                        variant="caption"
                        sx={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#98a2b3" }}
                    >
                        No cover image
                    </Typography>
                ) : null}
            </Box>

            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                <Button size="small" startIcon={<ImageIcon />} onClick={() => setDialogOpen(true)} disabled={busy}>
                    {isImage ? "Change image" : "Add cover image"}
                </Button>
                <Button size="small" onClick={() => inputRef.current?.click()} disabled={busy}>
                    Upload
                </Button>
                {isImage ? (
                    <Button size="small" color="inherit" startIcon={<DeleteIcon />} onClick={() => onChange("violet")} disabled={busy}>
                        Remove
                    </Button>
                ) : null}
                <input
                    ref={inputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/gif,image/webp"
                    hidden
                    onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        if (file) void upload(file);
                    }}
                />
            </Box>

            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
                {Object.keys(coverGradients).map((tint) => (
                    <Box
                        key={tint}
                        component="button"
                        type="button"
                        aria-label={`Cover tint ${tint}`}
                        onClick={() => onChange(tint)}
                        className={cx("size-6 rounded-full border", coverGradients[tint], value === tint ? "border-[#1f2933]" : "border-[#e4e7ec]")}
                    />
                ))}
            </Box>

            <ImageDialog
                open={dialogOpen}
                onClose={() => setDialogOpen(false)}
                onInsert={(image: StoredImage) => onChange(image.url)}
                onUpload={async (file) => (await api.uploadFile(file)).image}
            />
        </Stack>
    );
};

/** The cover as it appears in a list: an image when there is one, else the tint. */
export const CoverSwatch = ({ post, className }: { post: Pick<Post, "cover">; className?: string }) => {
    const isImage = Boolean(post.cover?.includes("://"));
    return (
        <span
            aria-hidden
            className={cx("bg-center bg-cover bg-no-repeat", isImage ? "bg-[#eceff2]" : coverGradients[post.cover] ?? coverGradients.violet, className)}
            style={isImage ? { backgroundImage: `url("${post.cover}")` } : undefined}
        />
    );
};
