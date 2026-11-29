import { type ReactNode } from "react";
import { cx } from "@/utils/cx";

/** Surface used everywhere in the app: white card, soft border, gentle shadow. */
export const Card = ({ className, children }: { className?: string; children: ReactNode }) => (
    <div className={cx("card-soft rounded-2xl border border-secondary bg-primary", className)}>{children}</div>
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
    <div className={cx("flex items-start justify-between gap-4 border-b border-secondary px-5 py-4", className)}>
        <div className="min-w-0">
            <h3 className="text-md font-semibold text-primary">{title}</h3>
            {subtitle ? <p className="mt-0.5 text-sm text-tertiary">{subtitle}</p> : null}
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
            {eyebrow ? <p className="text-sm font-semibold text-brand-secondary">{eyebrow}</p> : null}
            <h1 className="mt-1 text-display-xs font-semibold tracking-[-0.02em] text-primary">{title}</h1>
            {description ? <p className="mt-1.5 max-w-2xl text-md text-tertiary">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
);

export const StatusPill = ({ status, className }: { status: string; className?: string }) => {
    const map: Record<string, string> = {
        published: "bg-success-50 text-success-700 ring-success-200",
        draft: "bg-gray-100 text-gray-700 ring-gray-200",
        scheduled: "bg-blue-light-50 text-blue-light-700 ring-blue-light-200",
        recycled: "bg-warning-50 text-warning-700 ring-warning-200",
        connected: "bg-success-50 text-success-700 ring-success-200",
        attention: "bg-warning-50 text-warning-700 ring-warning-200",
        disconnected: "bg-gray-100 text-gray-600 ring-gray-200",
        active: "bg-success-50 text-success-700 ring-success-200",
        rotating: "bg-warning-50 text-warning-700 ring-warning-200",
        expired: "bg-error-50 text-error-700 ring-error-200",
        revoked: "bg-gray-100 text-gray-600 ring-gray-200",
        admin: "bg-brand-50 text-brand-700 ring-brand-200",
        user: "bg-gray-100 text-gray-700 ring-gray-200",
        disabled: "bg-error-50 text-error-700 ring-error-200",
    };
    const dots: Record<string, string> = {
        published: "bg-success-500",
        draft: "bg-gray-400",
        scheduled: "bg-blue-light-500",
        recycled: "bg-warning-500",
        connected: "bg-success-500",
        attention: "bg-warning-500",
        disconnected: "bg-gray-400",
        active: "bg-success-500",
        rotating: "bg-warning-500",
        expired: "bg-error-500",
        revoked: "bg-gray-400",
        admin: "bg-brand-500",
        user: "bg-gray-400",
        disabled: "bg-error-500",
    };
    return (
        <span
            className={cx(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ring-1 ring-inset",
                map[status] ?? "bg-gray-100 text-gray-700 ring-gray-200",
                className,
            )}
        >
            <span className={cx("size-1.5 rounded-full", dots[status] ?? "bg-gray-400")} />
            {status}
        </span>
    );
};
