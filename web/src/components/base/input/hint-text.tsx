import { type ReactNode } from "react";

/** Helper or error text under a field, styled to match MUI's FormHelperText. */
export const HintText = ({
    children,
    isInvalid,
    size = "md",
    className,
}: {
    children: ReactNode;
    isInvalid?: boolean;
    size?: "sm" | "md";
    className?: string;
}) => (
    <p
        className={[
            "mt-1",
            size === "sm" ? "text-[11px]" : "text-xs",
            isInvalid ? "text-[#b42318]" : "text-[#667085]",
            className ?? "",
        ].join(" ")}
    >
        {children}
    </p>
);
