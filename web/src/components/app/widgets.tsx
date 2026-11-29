import { type ComponentType, type ReactNode } from "react";
import { cx } from "@/utils/cx";

type Tone = "brand" | "blue" | "teal" | "orange" | "pink" | "indigo" | "green" | "gray";

export const tones: Record<Tone, { icon: string; wash: string; bar: string; text: string; ring: string }> = {
    brand: { icon: "bg-[#7f56d9] text-white", wash: "from-[#f4ebff] to-white", bar: "bg-[#7f56d9]", text: "text-[#6941c6]", ring: "ring-[#e9d7fe]" },
    blue: { icon: "bg-[#1570ef] text-white", wash: "from-[#eff8ff] to-white", bar: "bg-[#1570ef]", text: "text-[#175cd3]", ring: "ring-[#d1e9ff]" },
    teal: { icon: "bg-[#0e9384] text-white", wash: "from-[#f0fdf9] to-white", bar: "bg-[#0e9384]", text: "text-[#107569]", ring: "ring-[#ccfbef]" },
    orange: { icon: "bg-[#dc6803] text-white", wash: "from-[#fffcf5] to-white", bar: "bg-[#dc6803]", text: "text-[#b54708]", ring: "ring-[#fef0c7]" },
    pink: { icon: "bg-[#dd2590] text-white", wash: "from-[#fdf2fa] to-white", bar: "bg-[#dd2590]", text: "text-[#c11574]", ring: "ring-[#fce7f6]" },
    indigo: { icon: "bg-[#444ce7] text-white", wash: "from-[#f5f8ff] to-white", bar: "bg-[#444ce7]", text: "text-[#3538cd]", ring: "ring-[#e0eaff]" },
    green: { icon: "bg-[#079455] text-white", wash: "from-[#ecfdf3] to-white", bar: "bg-[#079455]", text: "text-[#067647]", ring: "ring-[#d1fadf]" },
    gray: { icon: "bg-[#475467] text-white", wash: "from-[#f9fafb] to-white", bar: "bg-[#475467]", text: "text-[#344054]", ring: "ring-[#eaecf0]" },
};

export const StatCard = ({
    label,
    value,
    hint,
    icon: Icon,
    tone = "brand",
    trend,
    spark,
}: {
    label: string;
    value: ReactNode;
    hint?: ReactNode;
    icon: ComponentType<{ className?: string }>;
    tone?: Tone;
    trend?: { value: string; positive?: boolean };
    spark?: number[];
}) => {
    const t = tones[tone];
    const max = Math.max(...(spark ?? [1]), 1);
    return (
        <div className="card-soft group relative overflow-hidden rounded-2xl border border-secondary bg-primary p-5">
            <div className={cx("pointer-events-none absolute inset-x-0 -top-24 h-40 bg-gradient-to-b opacity-70 blur-2xl", t.wash)} />
            <div className="relative flex items-start justify-between gap-3">
                <div>
                    <p className="text-sm font-medium text-tertiary">{label}</p>
                    <p className="mt-1.5 text-display-xs font-semibold tracking-[-0.02em] text-primary">{value}</p>
                </div>
                <span className={cx("inline-flex size-11 items-center justify-center rounded-xl shadow-xs", t.icon)}>
                    <Icon className="size-5" />
                </span>
            </div>
            <div className="relative mt-4 flex items-end justify-between gap-3">
                <div className="flex items-center gap-2">
                    {trend ? (
                        <span
                            className={cx(
                                "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset",
                                trend.positive === false
                                    ? "bg-error-50 text-error-700 ring-error-200"
                                    : "bg-success-50 text-success-700 ring-success-200",
                            )}
                        >
                            {trend.value}
                        </span>
                    ) : null}
                    {hint ? <span className="text-xs text-tertiary">{hint}</span> : null}
                </div>
                {spark?.length ? (
                    <div className="flex h-8 items-end gap-1">
                        {spark.map((point, index) => (
                            <span
                                key={index}
                                className={cx("w-1.5 rounded-full transition-all", t.bar)}
                                style={{ height: `${Math.max(12, (point / max) * 100)}%`, opacity: 0.25 + (index / spark.length) * 0.75 }}
                            />
                        ))}
                    </div>
                ) : null}
            </div>
        </div>
    );
};

export const MiniStat = ({ label, value, tone = "gray" }: { label: string; value: ReactNode; tone?: Tone }) => {
    const t = tones[tone];
    return (
        <div className={cx("rounded-xl border border-secondary bg-primary p-3 ring-1 ring-inset", t.ring)}>
            <p className="text-xs font-medium text-tertiary">{label}</p>
            <p className={cx("mt-1 text-lg font-semibold", t.text)}>{value}</p>
        </div>
    );
};

/** Horizontal progress meter used for recycle windows and quotas. */
export const Meter = ({
    value,
    tone = "brand",
    className,
    height = "h-2",
}: {
    value: number;
    tone?: Tone;
    className?: string;
    height?: string;
}) => (
    <div className={cx("w-full overflow-hidden rounded-full bg-tertiary", height, className)}>
        <div
            className={cx("h-full rounded-full transition-all duration-500", tones[tone].bar)}
            style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
        />
    </div>
);

const PLATFORM_LOOK: Record<string, { tone: Tone; initials: string }> = {
    WordPress: { tone: "blue", initials: "W" },
    Medium: { tone: "gray", initials: "M" },
    "Dev.to": { tone: "indigo", initials: "D" },
    LinkedIn: { tone: "blue", initials: "in" },
    Ghost: { tone: "purple" as Tone, initials: "G" },
    Hashnode: { tone: "indigo", initials: "H" },
    Blogger: { tone: "orange", initials: "B" },
    Notion: { tone: "gray", initials: "N" },
    Substack: { tone: "orange", initials: "S" },
};

export const PlatformBadge = ({ platform, size = "md" }: { platform: string; size?: "sm" | "md" }) => {
    const look = PLATFORM_LOOK[platform] ?? { tone: "brand" as Tone, initials: platform.slice(0, 2) };
    const t = tones[look.tone] ?? tones.brand;
    return (
        <span
            className={cx(
                "inline-flex items-center justify-center rounded-lg font-semibold shadow-xs",
                t.icon,
                size === "sm" ? "size-7 text-xs" : "size-10 text-sm",
            )}
            title={platform}
        >
            {look.initials}
        </span>
    );
};
