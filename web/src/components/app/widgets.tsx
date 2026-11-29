import { type ComponentType, type ReactNode } from "react";
import { cx } from "@/utils/cx";

type Tone = "brand" | "blue" | "teal" | "orange" | "pink" | "indigo" | "green" | "gray";

/**
 * One classic palette for the whole app: ink on light surfaces, with the brand
 * accent as the only colour. Every tone resolves to the same classic values so
 * the screens read as a single material instead of a rainbow.
 */
const classic = {
    icon: "bg-[#1f2933] text-white",
    wash: "",
    bar: "bg-[#1f2933]",
    text: "text-[#1f2933]",
    ring: "ring-[#e4e7ec]",
};

export const tones: Record<Tone, { icon: string; wash: string; bar: string; text: string; ring: string }> = Object.fromEntries(
    (["brand", "blue", "teal", "orange", "pink", "indigo", "green", "gray"] as Tone[]).map((tone) => [tone, classic]),
) as Record<Tone, { icon: string; wash: string; bar: string; text: string; ring: string }>;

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
                                    ? "bg-[#f7f1f1] text-[#7f1d1d] ring-error-200"
                                    : "bg-[#eef1f4] text-[#1f2933] ring-success-200",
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

