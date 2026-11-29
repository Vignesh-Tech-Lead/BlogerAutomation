import { useEffect, useMemo, useState } from "react";

const DAY = 24 * 60 * 60 * 1000;

export const formatDate = (value: string | null | undefined, options: Intl.DateTimeFormatOptions = {}) => {
    if (!value) return "—";
    return new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", ...options });
};

export const formatDateTime = (value: string | null | undefined) => {
    if (!value) return "—";
    return new Date(value).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};

export const daysUntil = (value: string | null | undefined) => {
    if (!value) return null;
    return Math.ceil((new Date(value).getTime() - Date.now()) / DAY);
};

export const relativeTime = (value: string | null | undefined) => {
    if (!value) return "—";
    const diff = Date.now() - new Date(value).getTime();
    const minutes = Math.round(diff / 60000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.round(hours / 24);
    if (days < 30) return `${days}d ago`;
    return formatDate(value);
};

export const formatNumber = (value: number) => {
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}m`;
    if (value >= 1_000) return `${(value / 1_000).toFixed(value >= 10_000 ? 0 : 1)}k`;
    return String(value);
};

export const pluralize = (count: number, singular: string, plural = `${singular}s`) => `${count} ${count === 1 ? singular : plural}`;

export function useCopy(timeout = 1600) {
    const [copied, setCopied] = useState<string | null>(null);
    useEffect(() => {
        if (!copied) return;
        const timer = setTimeout(() => setCopied(null), timeout);
        return () => clearTimeout(timer);
    }, [copied, timeout]);

    return {
        copied,
        copy: async (value: string, key = value) => {
            try {
                await navigator.clipboard.writeText(value);
            } catch {
                /* clipboard may be blocked in an iframe — fall back to a temporary textarea */
                const area = document.createElement("textarea");
                area.value = value;
                document.body.appendChild(area);
                area.select();
                document.execCommand("copy");
                area.remove();
            }
            setCopied(key);
        },
    };
}

/**
 * Flat cover tints. Solid, muted surfaces only — the design is flat, so these are
 * single-colour swatches rather than gradients.
 */
/**
 * Cover tints. One classic family of light neutral greys, so the blog grid reads
 * as a single material rather than a set of coloured cards.
 */
export const coverGradients: Record<string, string> = {
    violet: "bg-[#eef0f3]",
    blue: "bg-[#e8ebee]",
    purple: "bg-[#f1f3f5]",
    teal: "bg-[#e5e9ec]",
    indigo: "bg-[#eceff1]",
    orange: "bg-[#f4f2ee]",
    pink: "bg-[#f3f0f1]",
    slate: "bg-[#e9ecef]",
};
export const coverKeys = Object.keys(coverGradients);

/** Statuses share one classic treatment: ink text on a light neutral chip. */
export const statusStyles: Record<string, { label: string; className: string; dot: string }> = {
    published: { label: "Published", className: "bg-[#eef1f4] text-[#1f2933] ring-[#dfe3e8]", dot: "bg-[#1f2933]" },
    draft: { label: "Draft", className: "bg-[#f5f6f7] text-[#475467] ring-[#e4e7ec]", dot: "bg-[#98a2b3]" },
    scheduled: { label: "Scheduled", className: "bg-[#eef1f4] text-[#1f2933] ring-[#dfe3e8]", dot: "bg-[#1f2933]" },
    recycled: { label: "Recycled", className: "bg-[#f5f6f7] text-[#475467] ring-[#e4e7ec]", dot: "bg-[#98a2b3]" },
};

export const useDebounced = <T,>(value: T, delay = 350) => {
    const [debounced, setDebounced] = useState(value);
    useEffect(() => {
        const timer = setTimeout(() => setDebounced(value), delay);
        return () => clearTimeout(timer);
    }, [value, delay]);
    return debounced;
};

export const useGreeting = () => {
    return useMemo(() => {
        const hour = new Date().getHours();
        if (hour < 12) return "Good morning";
        if (hour < 18) return "Good afternoon";
        return "Good evening";
    }, []);
};
