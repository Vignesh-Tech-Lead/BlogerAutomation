import TextField from "@mui/material/TextField";
import { type Ref } from "react";

/**
 * MUI multiline text field. `onChange` receives the value, matching the rest of
 * the app's fields.
 */
export interface TextAreaProps {
    id?: string;
    value?: string;
    onChange?: (value: string) => void;
    label?: string;
    hint?: string;
    placeholder?: string;
    rows?: number;
    cols?: number;
    isRequired?: boolean;
    isDisabled?: boolean;
    isInvalid?: boolean;
    className?: string;
    size?: "sm" | "md";
    textAreaClassName?: string;
    textAreaRef?: Ref<HTMLTextAreaElement>;
    tooltip?: string;
    hideRequiredIndicator?: boolean;
    name?: string;
}

export const TextArea = ({
    id,
    value,
    onChange,
    label,
    hint,
    placeholder,
    rows = 4,
    isRequired,
    isDisabled,
    isInvalid,
    className,
    textAreaRef,
    name,
}: TextAreaProps) => (
    <TextField
        id={id}
        name={name}
        className={className}
        value={value ?? ""}
        onChange={(event) => onChange?.(event.target.value)}
        placeholder={placeholder}
        label={label}
        required={isRequired}
        disabled={isDisabled}
        error={isInvalid}
        helperText={hint}
        multiline
        minRows={rows}
        inputRef={textAreaRef}
        fullWidth
    />
);

export const TextAreaBase = TextArea;
