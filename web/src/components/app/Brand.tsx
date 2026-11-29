import { cx } from "@/utils/cx";

/** BlogFlow mark — a gradient rounded square with a stylised "flowing B". */
export const BrandMark = ({ className }: { className?: string }) => (
    <span
        className={cx(
            "relative inline-flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-gradient-to-br from-[#7f56d9] via-[#9e77ed] to-[#dd2590] shadow-[0_4px_14px_-4px_rgba(127,86,217,0.7)]",
            className,
        )}
    >
        <svg viewBox="0 0 32 32" className="size-6" fill="none" aria-hidden="true">
            <path
                d="M10 24V8h7a4.5 4.5 0 0 1 1.2 8.84A4.6 4.6 0 0 1 17.4 24H10Z"
                stroke="white"
                strokeWidth="2.2"
                strokeLinejoin="round"
            />
            <path d="M14.4 8v16" stroke="white" strokeOpacity=".55" strokeWidth="1.4" strokeLinecap="round" />
            <circle cx="23.5" cy="9" r="2.2" fill="white" fillOpacity=".85" />
        </svg>
    </span>
);

export const BrandLockup = ({ subtitle, className }: { subtitle?: string; className?: string }) => (
    <div className={cx("flex items-center gap-2.5", className)}>
        <BrandMark />
        <div className="leading-tight">
            <p className="text-md font-semibold tracking-[-0.01em] text-primary">BlogFlow</p>
            {subtitle ? <p className="text-xs text-tertiary">{subtitle}</p> : null}
        </div>
    </div>
);
