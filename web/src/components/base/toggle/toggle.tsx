import FormControlLabel from "@mui/material/FormControlLabel";
import Switch from "@mui/material/Switch";
import { type ReactNode } from "react";

/**
 * MUI switch. Accepts the app's `isSelected` / `onChange(selected)` props so the
 * existing settings and linked-app toggles keep working unchanged.
 */
export interface ToggleProps {
    isSelected?: boolean;
    isDisabled?: boolean;
    onChange?: (selected: boolean) => void;
    label?: string;
    hint?: ReactNode;
    size?: "sm" | "md";
    slim?: boolean;
    className?: string;
    "aria-label"?: string;
    id?: string;
}

export const Toggle = ({ isSelected, isDisabled, onChange, label, hint, size = "sm", className, id, ...rest }: ToggleProps) => {
    const control = (
        <Switch
            checked={Boolean(isSelected)}
            disabled={isDisabled}
            size={size === "md" ? "medium" : "small"}
            onChange={(event) => onChange?.(event.target.checked)}
            id={id}
            slotProps={{ input: rest["aria-label"] ? { inputProps: { "aria-label": rest["aria-label"] } } : undefined } as never }
        />
    );

    if (!label) return <span className={className}>{control}</span>;

    return (
        <div className={className}>
            <FormControlLabel
                control={control}
                label={label}
                labelPlacement="start"
                sx={{ m: 0, gap: 0.5, "& .MuiFormControlLabel-label": { fontSize: 14, fontWeight: 500, color: "#344054" } }}
            />
            {hint ? <p className="text-xs text-[#667085]">{hint}</p> : null}
        </div>
    );
};

export const ToggleBase = Switch;
