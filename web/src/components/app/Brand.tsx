import { cx } from "@/utils/cx";

/**
 * BlogFlow wordmark — letters only.
 *
 * Set in Bruno Ace SC (loaded in index.html). There is deliberately no icon, no
 * badge, no image and no gradient: the brand is the type.
 */
export const BrandWordmark = ({
    className,
    tone = "default",
}: {
    className?: string;
    tone?: "default" | "inverted";
}) => (
    <span
        className={cx(
            "font-logo select-none whitespace-nowrap leading-none tracking-[0.02em]",
            tone === "inverted" ? "text-white" : "text-primary",
            className,
        )}
    >
        BlogFlow
    </span>
);

/** Compact alias used by the shell and the login screen. */
export const BrandLockup = ({ className, tone }: { className?: string; tone?: "default" | "inverted" }) => (
    <BrandWordmark className={className} tone={tone} />
);
