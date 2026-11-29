import CardBase from "@mui/material/Card";
import Chip from "@mui/material/Chip";
import Typography from "@mui/material/Typography";
import { type ReactNode } from "react";
import { cx } from "@/utils/cx";

/** Surface used everywhere in the app: an outlined MUI card with no shadow. */
export const Card = ({ className, children }: { className?: string; children: ReactNode }) => (
    <CardBase variant="outlined" className={className}>
        {children}
    </CardBase>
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
    <div className={cx("flex items-start justify-between gap-4 border-b border-[#e4e7ec] px-5 py-4", className)}>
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
            <h2 className="text-xl font-semibold tracking-[-0.01em] text-primary">{title}</h2>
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
    <div className={cx("animate-pulse rounded-lg bg-tertiary", className)} />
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

