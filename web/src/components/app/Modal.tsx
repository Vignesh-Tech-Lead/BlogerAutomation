import { type ReactNode, useEffect } from "react";
import { X as CloseIcon } from "@untitledui/icons";
import { cx } from "@/utils/cx";

export const Modal = ({
    isOpen,
    onClose,
    title,
    description,
    children,
    footer,
    size = "md",
}: {
    isOpen: boolean;
    onClose: () => void;
    title: string;
    description?: string;
    children: ReactNode;
    footer?: ReactNode;
    size?: "sm" | "md" | "lg";
}) => {
    useEffect(() => {
        if (!isOpen) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose();
        };
        document.addEventListener("keydown", onKey);
        document.body.style.overflow = "hidden";
        return () => {
            document.removeEventListener("keydown", onKey);
            document.body.style.overflow = "";
        };
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    const widths = { sm: "max-w-md", md: "max-w-xl", lg: "max-w-3xl" };

    return (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-gray-900/50 p-4 backdrop-blur-sm sm:items-center">
            <button type="button" aria-label="Close dialog" className="absolute inset-0 cursor-default" onClick={onClose} />
            <div
                role="dialog"
                aria-modal="true"
                aria-label={title}
                className={cx("relative z-10 my-8 w-full rounded-2xl border border-secondary bg-primary shadow-2xl", widths[size])}
                style={{ animation: "modal-in .18s ease-out" }}
            >
                <style>{`@keyframes modal-in{from{opacity:0;transform:translateY(8px) scale(.985)}to{opacity:1;transform:none}}`}</style>
                <div className="flex items-start justify-between gap-4 border-b border-secondary px-5 py-4">
                    <div>
                        <h2 className="text-lg font-semibold text-primary">{title}</h2>
                        {description ? <p className="mt-0.5 text-sm text-tertiary">{description}</p> : null}
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg p-1.5 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-secondary"
                        aria-label="Close"
                    >
                        <CloseIcon className="size-4.5" />
                    </button>
                </div>
                <div className="max-h-[70vh] overflow-y-auto px-5 py-4">{children}</div>
                {footer ? <div className="flex items-center justify-end gap-2 border-t border-secondary px-5 py-3.5">{footer}</div> : null}
            </div>
        </div>
    );
};
