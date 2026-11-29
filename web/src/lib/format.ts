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

export const coverGradients: Record<string, string> = {
    violet: "from-[#7f56d9] via-[#b692f6] to-[#f4ebff]",
    blue: "from-[#1570ef] via-[#53b1fd] to-[#d1e9ff]",
    purple: "from-[#9e77ed] via-[#dd2590] to-[#fce7f6]",
    teal: "from-[#0e9384] via-[#2ed3b7] to-[#ccfbef]",
    indigo: "from-[#444ce7] via-[#8098f9] to-[#e0eaff]",
    orange: "from-[#dc6803] via-[#fdb022] to-[#fef0c7]",
    pink: "from-[#dd2590] via-[#f670c7] to-[#fce7f6]",
    slate: "from-[#475467] via-[#98a2b3] to-[#f2f4f7]",
};

export const coverKeys = Object.keys(coverGradients);

export const statusStyles: Record<string, { label: string; className: string; dot: string }> = {
    published: { label: "Published", className: "bg-success-50 text-success-700 ring-success-200", dot: "bg-success-500" },
    draft: { label: "Draft", className: "bg-gray-100 text-gray-700 ring-gray-200", dot: "bg-gray-400" },
    scheduled: { label: "Scheduled", className: "bg-blue-light-50 text-blue-light-700 ring-blue-light-200", dot: "bg-blue-light-500" },
    recycled: { label: "Recycled", className: "bg-warning-50 text-warning-700 ring-warning-200", dot: "bg-warning-500" },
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
