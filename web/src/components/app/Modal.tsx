import CloseIcon from "@mui/icons-material/Close";
import Box from "@mui/material/Box";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import Typography from "@mui/material/Typography";
import { type ReactNode } from "react";

/**
 * MUI dialog with the app's call signature, so every existing modal keeps working
 * while the chrome comes from @mui/material.
 */
export const Modal = ({
    isOpen,
    onClose,
    title,
    description,
    children,
    footer,
    size = "md",
}: {
    isOpen: boolean;
    onClose: () => void;
    title: string;
    description?: string;
    children: ReactNode;
    footer?: ReactNode;
    size?: "sm" | "md" | "lg";
}) => {
    const widths = { sm: "sm", md: "md", lg: "lg" } as const;

    return (
        <Dialog open={isOpen} onClose={onClose} fullWidth maxWidth={widths[size]} scroll="paper">
            <DialogTitle sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 2, pr: 1 }}>
                <Box sx={{ minWidth: 0 }}>
                    {title}
                    {description ? (
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, fontWeight: 400 }}>
                            {description}
                        </Typography>
                    ) : null}
                </Box>
                <IconButton onClick={onClose} size="small" aria-label="Close dialog">
                    <CloseIcon fontSize="small" />
                </IconButton>
            </DialogTitle>
            <DialogContent dividers>{children}</DialogContent>
            {footer ? <DialogActions sx={{ px: 3, py: 2 }}>{footer}</DialogActions> : null}
        </Dialog>
    );
};
