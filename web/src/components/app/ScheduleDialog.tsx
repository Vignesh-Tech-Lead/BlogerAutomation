import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useEffect, useMemo, useState } from "react";

import { Modal } from "@/components/app/Modal";

/**
 * "Publish later": a calendar day and a time, in that order, the way a word
 * processor asks for an appointment. Presets cover the usual cases so most
 * schedules take one click.
 */
const pad = (value: number) => String(value).padStart(2, "0");

/** `YYYY-MM-DDTHH:mm` in the reader's own timezone, which is what <input> wants. */
const toLocalInput = (date: Date) =>
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;

const PRESETS = [
    { label: "In an hour", minutes: 60 },
    { label: "Tomorrow 9:00", minutes: null, at: { dayOffset: 1, hour: 9 } },
    { label: "Monday 9:00", minutes: null, at: { dayOffset: null, hour: 9 } },
] as const;

const nextMondayNine = () => {
    const date = new Date();
    const day = date.getDay();
    const delta = (8 - day) % 7 || 7;
    date.setDate(date.getDate() + delta);
    date.setHours(9, 0, 0, 0);
    return date;
};

export const ScheduleDialog = ({
    open,
    onClose,
    onSchedule,
    initial,
    title = "Publish later",
}: {
    open: boolean;
    onClose: () => void;
    onSchedule: (iso: string) => Promise<void> | void;
    /** An existing schedule, so re-scheduling keeps the day and time. */
    initial?: string | null;
    title?: string;
}) => {
    const start = useMemo(() => {
        if (initial) {
            const date = new Date(initial);
            if (!Number.isNaN(date.getTime())) return toLocalInput(date);
        }
        const date = new Date();
        date.setMinutes(0, 0, 0);
        date.setHours(date.getHours() + 1);
        return toLocalInput(date);
    }, [initial, open]);

    const [when, setWhen] = useState(start);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (open) setWhen(start);
    }, [open, start]);

    const datePart = when.slice(0, 10);
    const timePart = when.slice(11, 16) || "09:00";
    const setDate = (date: string) => setWhen(`${date}T${timePart}`);
    const setTime = (time: string) => setWhen(`${datePart}T${time}`);

    const chosen = new Date(when);
    const past = !Number.isNaN(chosen.getTime()) && chosen.getTime() < Date.now();

    const submit = async () => {
        setSaving(true);
        try {
            await onSchedule(chosen.toISOString());
            onClose();
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            isOpen={open}
            onClose={onClose}
            title={title}
            description="The post stays a draft until this moment, then publishes itself."
            size="sm"
            footer={
                <>
                    <Button onClick={onClose}>Cancel</Button>
                    <Button variant="contained" onClick={submit} disabled={saving || past || Number.isNaN(chosen.getTime())}>
                        {saving ? "Scheduling…" : "Schedule"}
                    </Button>
                </>
            }
        >
            <Box sx={{ display: "grid", gap: 2 }}>
                <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                    {PRESETS.map((preset) => (
                        <Button
                            key={preset.label}
                            size="small"
                            variant="outlined"
                            onClick={() => {
                                if (preset.minutes) {
                                    const date = new Date();
                                    date.setMinutes(date.getMinutes() + preset.minutes);
                                    date.setSeconds(0, 0);
                                    setWhen(toLocalInput(date));
                                } else if ("dayOffset" in preset.at && preset.at.dayOffset === null) {
                                    setWhen(toLocalInput(nextMondayNine()));
                                } else {
                                    const date = new Date();
                                    date.setDate(date.getDate() + 1);
                                    date.setHours(preset.at.hour, 0, 0, 0);
                                    setWhen(toLocalInput(date));
                                }
                            }}
                            sx={{ textTransform: "none" }}
                        >
                            {preset.label}
                        </Button>
                    ))}
                </Box>

                <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1.4fr 1fr" } }}>
                    <TextField
                        id="schedule-date"
                        label="Date"
                        type="date"
                        value={datePart}
                        onChange={(event) => setDate(event.target.value)}
                        slotProps={{ inputLabel: { shrink: true } }}
                    />
                    <TextField
                        id="schedule-time"
                        label="Time"
                        type="time"
                        value={timePart}
                        onChange={(event) => setTime(event.target.value)}
                        slotProps={{ inputLabel: { shrink: true } }}
                    />
                </Box>

                <Typography variant="body2" color="text.secondary">
                    {Number.isNaN(chosen.getTime())
                        ? "Choose a date and a time."
                        : `Goes out ${chosen.toLocaleString(undefined, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })} (${Intl.DateTimeFormat().resolvedOptions().timeZone}).`}
                </Typography>

                {past ? <Alert severity="error">That time has already passed.</Alert> : null}
            </Box>
        </Modal>
    );
};
