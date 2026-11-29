import CardBase from "@mui/material/Card";
import type { SxProps, Theme } from "@mui/material/styles";
import Chip from "@mui/material/Chip";
import Typography from "@mui/material/Typography";
import { type ReactNode } from "react";
import { cx } from "@/utils/cx";

/**
 * The one surface in the app.
 *
 * Flat means flat: no border, no shadow, no radius — a light panel separated
 * from the page by a hairline rule. Every screen uses this single shape, so the
 * UI stops looking like a patchwork of differently-styled boxes.
 */
export const Card = ({ className, sx, children }: { className?: string; sx?: SxProps<Theme>; children: ReactNode }) => (
    <CardBase variant="outlined" elevation={0} className={cx("block-surface", className)} sx={sx}>
        {children}
    </CardBase>
);

/** A group of cards, separated by hairlines instead of gaps. */
export const CardGroup = ({ className, children }: { className?: string; children: ReactNode }) => (
    <div className={cx("block-group", className)}>{children}</div>
);

export const CardHeader = ({
    title,
    subtitle,
    action,
    className,
}: {
    title: ReactNode;
    subtitle?: ReactNode;
    action?: ReactNode;
    className?: string;
}) => (
    <div className={cx("flex items-start justify-between gap-4 border-b border-[#e4e7ec] px-5 py-3.5", className)}>
        <div className="min-w-0">
            <Typography variant="subtitle1" sx={{ fontWeight: 600 }} component="h3">
                {title}
            </Typography>
            {subtitle ? (
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                    {subtitle}
                </Typography>
            ) : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
    </div>
);

export const SectionHeading = ({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) => (
    <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
            <h2 className="text-sm font-semibold uppercase tracking-[0.08em] text-[#667085]">{title}</h2>
            {subtitle ? <p className="mt-1 text-sm text-tertiary">{subtitle}</p> : null}
        </div>
        {action}
    </div>
);

export const EmptyState = ({
    icon,
    title,
    description,
    action,
}: {
    icon?: ReactNode;
    title: string;
    description?: string;
    action?: ReactNode;
}) => (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
        {icon ? <div className="flex size-12 items-center justify-center rounded-full bg-secondary text-tertiary">{icon}</div> : null}
        <div>
            <p className="text-md font-semibold text-primary">{title}</p>
            {description ? <p className="mx-auto mt-1 max-w-sm text-sm text-tertiary">{description}</p> : null}
        </div>
        {action}
    </div>
);

export const Skeleton = ({ className }: { className?: string }) => (
    <div className={cx("animate-pulse bg-[#e4e7ec]", className)} />
);

export const PageHeader = ({
    eyebrow,
    title,
    description,
    actions,
}: {
    eyebrow?: string;
    title: string;
    description?: string;
    actions?: ReactNode;
}) => (
    <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
            {eyebrow ? (
                <Typography variant="overline" color="primary" sx={{ fontWeight: 600 }}>
                    {eyebrow}
                </Typography>
            ) : null}
            <Typography variant="h1" component="h1">
                {title}
            </Typography>
            {description ? (
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, maxWidth: 640 }}>
                    {description}
                </Typography>
            ) : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
);

export const StatusPill = ({ status, className }: { status: string; className?: string }) => {
    const tone: Record<string, "success" | "default" | "info" | "warning" | "error"> = {
        published: "success",
        draft: "default",
        scheduled: "info",
        recycled: "warning",
        connected: "success",
        attention: "warning",
        disconnected: "default",
        active: "success",
        rotating: "warning",
        expired: "error",
        revoked: "default",
        pending: "warning",
        accepted: "success",
    };
    return (
        <Chip
            size="small"
            variant="outlined"
            color={tone[status] ?? "default"}
            label={status}
            className={cx("capitalize", className)}
            sx={{ textTransform: "capitalize" }}
        />
    );
};

