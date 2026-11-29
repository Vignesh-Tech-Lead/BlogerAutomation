import Box from "@mui/material/Box";
import { useState } from "react";

/**
 * An application's brand mark.
 *
 * The library carries a logo URL per entry, and the images are served by the
 * application's own CDN (dev.to's media host, GitHub avatars). Hotlinked logos are
 * not always available — an offline laptop, a blocked CDN, a self-hosted Forem
 * with no logo — so this never leaves a hole: if the image fails, it falls back to
 * the entry's initial on a neutral tile, which reads as a placeholder rather than
 * a broken picture.
 */
export const AppLogo = ({
    name,
    src,
    size = 40,
    radius = 8,
}: {
    name: string;
    src?: string | null;
    size?: number;
    radius?: number;
}) => {
    const [failed, setFailed] = useState(false);
    // A new source deserves a fresh attempt (the same component is reused per row).
    const [attempted, setAttempted] = useState<string | null>(null);
    if (src && attempted !== src) {
        setAttempted(src);
        setFailed(false);
    }
    const initial = (name || "?").trim().charAt(0).toUpperCase();
    const showImage = Boolean(src) && !failed;

    return (
        <Box
            sx={{
                flexShrink: 0,
                width: size,
                height: size,
                borderRadius: `${radius}px`,
                border: "1px solid #e4e7ec",
                bgcolor: "#ffffff",
                display: "grid",
                placeItems: "center",
                overflow: "hidden",
            }}
        >
            {showImage ? (
                <Box
                    component="img"
                    src={src as string}
                    alt={`${name} logo`}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={() => setFailed(true)}
                    sx={{ width: "100%", height: "100%", objectFit: "contain", p: size > 28 ? "5px" : "3px" }}
                />
            ) : (
                <Box
                    aria-hidden
                    sx={{
                        width: "100%",
                        height: "100%",
                        display: "grid",
                        placeItems: "center",
                        bgcolor: "#f5f6f7",
                        color: "#475467",
                        fontWeight: 600,
                        fontSize: Math.round(size * 0.42),
                        lineHeight: 1,
                    }}
                >
                    {initial}
                </Box>
            )}
        </Box>
    );
};
