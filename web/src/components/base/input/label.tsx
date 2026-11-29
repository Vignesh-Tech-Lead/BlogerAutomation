import { type ReactNode, type Ref } from "react";

interface LabelProps {
    children: ReactNode;
    htmlFor?: string;
    id?: string;
    /** Renders the required asterisk. */
    isRequired?: boolean;
    isInvalid?: boolean;
    /** Kept for API compatibility; the MUI label shows the text only. */
    tooltip?: string;
    tooltipDescription?: string;
    className?: string;
    ref?: Ref<HTMLLabelElement>;
    onPress?: never;
}

/**
 * MUI-consistent field label: a plain <label> using the theme's caption colour and
 * weight, so it lines up with MUI form controls.
 */
export const Label = ({ children, htmlFor, id, isRequired, isInvalid, className, ref }: LabelProps) => (
    <label
        ref={ref}
        id={id}
        htmlFor={htmlFor}
        className={[
            "mb-1.5 flex items-center gap-0.5 text-[13px] font-medium",
            isInvalid ? "text-[#b42318]" : "text-[#344054]",
            className ?? "",
        ].join(" ")}
    >
        {children}
        {isRequired ? <span className="text-[#7f56d9]">*</span> : null}
    </label>
);
