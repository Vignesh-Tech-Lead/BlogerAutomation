import MuiCheckbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import { type ReactNode } from "react";

/**
 * MUI checkbox. Kept `isSelected` / `onChange(selected)` so call sites read the
 * same as before while the control is @mui/material's.
 */
export interface CheckboxProps {
    isSelected?: boolean;
    isDisabled?: boolean;
    isIndeterminate?: boolean;
    onChange?: (selected: boolean) => void;
    label?: ReactNode;
    hint?: ReactNode;
    size?: "sm" | "md";
    className?: string;
    "aria-label"?: string;
    id?: string;
}

export const Checkbox = ({ isSelected, isDisabled, isIndeterminate, onChange, label, hint, size = "sm", className, ...rest }: CheckboxProps) => {
    const control = (
        <MuiCheckbox
            checked={Boolean(isSelected)}
            disabled={isDisabled}
            indeterminate={isIndeterminate}
            size={size === "md" ? "medium" : "small"}
            onChange={(event) => onChange?.(event.target.checked)}
            slotProps={{ input: rest["aria-label"] ? { inputProps: { "aria-label": rest["aria-label"] } } : undefined } as never }
            id={rest.id}
            sx={{ py: 0.25 }}
        />
    );

    if (!label && !hint) return <span className={className}>{control}</span>;

    return (
        <div className={className}>
            <FormControlLabel
                control={control}
                label={label ?? ""}
                sx={{
                    m: 0,
                    alignItems: "flex-start",
                    "& .MuiFormControlLabel-label": { fontSize: 14, fontWeight: 500, color: "#344054" },
                }}
            />
            {hint ? <p className="ml-8 text-xs text-[#667085]">{hint}</p> : null}
        </div>
    );
};

/** Retained export: the old primitive is no longer needed with MUI. */
export const CheckboxBase = MuiCheckbox;
