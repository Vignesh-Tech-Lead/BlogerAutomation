import MuiButton, { type ButtonProps as MuiButtonProps } from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import { type ElementType, type FC, type ReactNode, isValidElement } from "react";

import { isReactComponent } from "@/utils/is-react-component";

/**
 * MUI button with the vocabulary the app already uses (`color`, `size`,
 * `isDisabled`, `isLoading`, `iconLeading`), so callers stay unchanged while the
 * rendered control is @mui/material's.
 */
type Tone =
    | "primary"
    | "secondary"
    | "tertiary"
    | "link-color"
    | "link-gray"
    | "color"
    | "link-destructive"
    | "secondary-destructive"
    | "tertiary-destructive"
    | "destructive";

export interface CommonProps {
    isDisabled?: boolean;
    isLoading?: boolean;
    size?: "xs" | "sm" | "md" | "lg" | "xl";
    color?: Tone;
    iconLeading?: FC<{ className?: string }> | ReactNode;
    iconTrailing?: FC<{ className?: string }> | ReactNode;
    noTextPadding?: boolean;
    showTextWhileLoading?: boolean;
    children?: ReactNode;
    className?: string;
    href?: string;
}

export type ButtonProps = CommonProps &
    Omit<MuiButtonProps, "color" | "size" | "children" | "className" | "disabled">;

const muiSize = (size: CommonProps["size"]): MuiButtonProps["size"] =>
    size === "xs" || size === "sm" ? "small" : size === "lg" || size === "xl" ? "large" : "medium";

const muiVariant = (tone: Tone): MuiButtonProps["variant"] =>
    tone === "primary" ? "contained" : tone === "tertiary" || tone.startsWith("link") ? "text" : "outlined";

const muiColor = (tone: Tone): MuiButtonProps["color"] =>
    tone.includes("destructive") ? "error" : tone === "secondary" || tone === "link-gray" ? "secondary" : tone === "tertiary" ? "inherit" : "primary";

const icon = (value: CommonProps["iconLeading"]) => {
    if (!value) return undefined;
    if (isValidElement(value)) return value as ReactNode;
    if (isReactComponent(value)) {
        const Component = value as ElementType;
        return <Component className="size-4" />;
    }
    return value as ReactNode;
};

export const Button = ({
    size = "sm",
    color = "primary",
    children,
    className,
    isDisabled,
    isLoading,
    iconLeading: IconLeading,
    iconTrailing: IconTrailing,
    showTextWhileLoading,
    href,
    ...props
}: ButtonProps) => {
    const leading = icon(IconLeading);
    const trailing = icon(IconTrailing);
    const tone = (color === "color" ? "primary" : color) as Tone;

    return (
        <MuiButton
            {...props}
            href={href}
            variant={muiVariant(tone)}
            color={muiColor(tone)}
            size={muiSize(size)}
            className={className}
            disabled={isDisabled || isLoading}
            startIcon={isLoading ? <CircularProgress size={14} color="inherit" /> : leading}
            endIcon={isLoading && !showTextWhileLoading ? undefined : trailing}
            sx={[
                { whiteSpace: "nowrap", textTransform: "none" },
                tone.startsWith("link")
                    ? { px: 0, minWidth: 0, textDecoration: "underline", textUnderlineOffset: 3, "&:hover": { textDecoration: "underline" } }
                    : {},
            ]}
        >
            {children}
        </MuiButton>
    );
};
