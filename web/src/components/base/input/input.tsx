import InputAdornment from "@mui/material/InputAdornment";
import TextField, { type TextFieldProps } from "@mui/material/TextField";
import { type ElementType, type Ref } from "react";

import { Label } from "@/components/base/input/label";

/**
 * MUI text field presented with the props the app already uses.
 *
 * `onChange` receives the value (not the event) because every existing call site
 * is written that way; `onValueChange` is an alias kept for older call sites.
 */
export interface InputProps
    extends Omit<TextFieldProps, "onChange" | "size" | "label" | "value" | "defaultValue" | "variant" | "error"> {
    /** Field label rendered above the control. */
    label?: string;
    /** Helper text rendered below the control. */
    hint?: string;
    icon?: ElementType;
    isInvalid?: boolean;
    isRequired?: boolean;
    isDisabled?: boolean;
    value?: string | number;
    onChange?: (value: string) => void;
    onValueChange?: (value: string) => void;
    size?: "sm" | "md" | "lg";
    ref?: Ref<HTMLInputElement>;
    // Accepted for API compatibility; the MUI field renders its own chrome.
    groupRef?: unknown;
    tooltip?: string;
    shortcut?: string | boolean;
    wrapperClassName?: string;
    inputClassName?: string;
    iconClassName?: string;
    tooltipClassName?: string;
    hideRequiredIndicator?: boolean;
}

export const Input = ({
    label,
    hint,
    icon: Icon,
    isInvalid,
    isRequired,
    isDisabled,
    value,
    onChange,
    onValueChange,
    size = "md",
    id,
    ref,
    groupRef,
    tooltip,
    shortcut,
    wrapperClassName,
    inputClassName,
    iconClassName,
    tooltipClassName,
    hideRequiredIndicator,
    className,
    ...props
}: InputProps) => (
    <div className={className ? `${className}` : undefined}>
        {label ? (
            <Label htmlFor={id} isRequired={isRequired && !hideRequiredIndicator} isInvalid={isInvalid}>
                {label}
            </Label>
        ) : null}
        <TextField
            {...(props as TextFieldProps)}
            size={size === "sm" ? "small" : size === "lg" ? "medium" : size === "md" ? "small" : size}
            id={id}
            inputRef={ref}
            value={value ?? ""}
            onChange={(event) => {
                onChange?.(event.target.value);
                onValueChange?.(event.target.value);
            }}
            disabled={isDisabled}
            required={isRequired}
            error={isInvalid}
            helperText={hint}
            sx={{ display: "block" }}
            slotProps={{
                input: {
                    className: inputClassName,
                    startAdornment: Icon ? (
                        <InputAdornment position="start">
                            <Icon fontSize="small" className={iconClassName} />
                        </InputAdornment>
                    ) : undefined,
                },
            }}
        />
    </div>
);
