import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { ChevronDown, Menu01, Plus, SearchLg, X as CloseIcon } from "@untitledui/icons";

import { BrandWordmark } from "@/components/app/Brand";
import { Avatar } from "@/components/base/avatar/avatar";
import { Button } from "@/components/base/buttons/button";
import { useAuth } from "@/lib/auth";
import { cx } from "@/utils/cx";
import { NewPostModal } from "@/pages/app/NewPostModal";

const NAV = [
    { to: "/dashboard", label: "Dashboard" },
    { to: "/blogs", label: "Blogs" },
    { to: "/my-blogs", label: "My Blogs" },
    { to: "/linked-applications", label: "Linked Applications" },
    { to: "/settings", label: "Settings" },
];

const initialsOf = (name: string) =>
    name
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase())
        .join("");

export const AppShell = () => {
    const { user, logout } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const [menuOpen, setMenuOpen] = useState(false);
    const [mobileOpen, setMobileOpen] = useState(false);
    const [newPostOpen, setNewPostOpen] = useState(false);
    const menuRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const onClick = (event: MouseEvent) => {
            if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
        };
        document.addEventListener("mousedown", onClick);
        return () => document.removeEventListener("mousedown", onClick);
    }, []);

    useEffect(() => {
        setMobileOpen(false);
        setMenuOpen(false);
    }, [location.pathname]);

    const active = NAV.find((item) => location.pathname.startsWith(item.to));

    return (
        <div className="flex min-h-dvh flex-col bg-secondary_alt">
            {/* ---- Top navigation ---- */}
            <header className="sticky top-0 z-30 border-b border-secondary bg-primary/85 backdrop-blur-xl">
                <div className="mx-auto flex h-16 w-full max-w-[1440px] items-center gap-3 px-4 sm:px-6 lg:px-8">
                    <button type="button" onClick={() => navigate("/dashboard")} className="rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-brand">
                        <BrandWordmark className="text-[19px] sm:text-[21px]" />
                    </button>

                    <div className="ml-auto flex items-center gap-2">
                        <div className="relative hidden md:block">
                            <SearchLg className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-quaternary" />
                            <input
                                type="search"
                                placeholder="Search posts, apps…"
                                onKeyDown={(event) => {
                                    if (event.key === "Enter") {
                                        const value = (event.target as HTMLInputElement).value.trim();
                                        navigate(`/blogs?search=${encodeURIComponent(value)}`);
                                    }
                                }}
                                className="h-9 w-56 rounded-lg border border-secondary bg-primary py-2 pl-9 pr-3 text-sm text-primary shadow-xs outline-none transition placeholder:text-placeholder focus:border-brand focus:ring-4 focus:ring-brand/10 xl:w-64"
                            />
                        </div>

                        <Button size="sm" color="primary" onClick={() => setNewPostOpen(true)} className="hidden sm:inline-flex">
                            <Plus className="size-4" data-icon /> New post
                        </Button>

                        <div className="relative" ref={menuRef}>
                            <button
                                type="button"
                                onClick={() => setMenuOpen((open) => !open)}
                                className="flex items-center gap-2 rounded-lg border border-secondary bg-primary p-1 pr-2 shadow-xs transition hover:bg-primary_hover"
                            >
                                <Avatar size="sm" initials={initialsOf(user?.name || "BF")} className="bg-brand-solid text-white" />
                                <span className="hidden text-left sm:block">
                                    <span className="block text-xs font-semibold leading-4 text-primary">{user?.name ?? "Account"}</span>
                                    <span className="block text-[11px] leading-4 text-tertiary">{user?.email}</span>
                                </span>
                                <ChevronDown className="size-4 text-fg-quaternary" />
                            </button>
                            {menuOpen ? (
                                <div className="absolute right-0 top-12 w-64 overflow-hidden rounded-xl border border-secondary bg-primary p-1.5 shadow-xl">
                                    <div className="px-2.5 py-2">
                                        <p className="text-sm font-semibold text-primary">{user?.name}</p>
                                        <p className="text-xs text-tertiary">{user?.email}</p>
                                    </div>
                                    <div className="my-1 h-px bg-border-secondary" />
                                    <button
                                        type="button"
                                        onClick={() => navigate("/settings?tab=account")}
                                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-secondary hover:bg-primary_hover"
                                    >
                                        Account settings
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => navigate("/settings?tab=password")}
                                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-secondary hover:bg-primary_hover"
                                    >
                                        Password policy
                                    </button>
                                    <div className="my-1 h-px bg-border-secondary" />
                                    <button
                                        type="button"
                                        onClick={async () => {
                                            await logout();
                                            navigate("/login", { replace: true });
                                        }}
                                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-error-700 hover:bg-error-50"
                                    >
                                        Sign out
                                    </button>
                                </div>
                            ) : null}
                        </div>

                    </div>
                </div>

            </header>

            {/* ---- Plan bar: its own band, below the header, not inside it ---- */}
            <div className="sticky top-16 z-20 border-b border-secondary bg-secondary_alt">
                <div className="mx-auto flex w-full max-w-[1440px] items-center gap-1 px-4 sm:px-6 lg:px-8">
                    <nav className="hidden items-center gap-1 lg:flex">
                        {NAV.map((item) => (
                            <NavLink
                                key={item.to}
                                to={item.to}
                                className={({ isActive }) =>
                                    cx(
                                        "relative px-3 py-2.5 text-[13px] font-semibold uppercase tracking-[0.06em] transition",
                                        isActive ? "text-primary" : "text-tertiary hover:text-secondary",
                                    )
                                }
                            >
                                {({ isActive }) => (
                                    <>
                                        {item.label}
                                        {isActive ? <span className="absolute inset-x-2 bottom-0 h-0.5 bg-brand-solid" /> : null}
                                    </>
                                )}
                            </NavLink>
                        ))}
                    </nav>

                    <div className="flex w-full items-center justify-between py-2 lg:hidden">
                        <span className="text-[13px] font-semibold uppercase tracking-[0.06em] text-primary">{active?.label ?? "Workspace"}</span>
                        <button
                            type="button"
                            aria-label="Open menu"
                            onClick={() => setMobileOpen((open) => !open)}
                            className="flex size-8 items-center justify-center rounded-md border border-secondary text-fg-secondary"
                        >
                            {mobileOpen ? <CloseIcon className="size-4" /> : <Menu01 className="size-4" />}
                        </button>
                    </div>
                </div>

                {mobileOpen ? (
                    <div className="border-t border-secondary bg-primary px-4 py-3 lg:hidden">
                        <div className="grid gap-0.5">
                            {NAV.map((item) => (
                                <NavLink
                                    key={item.to}
                                    to={item.to}
                                    className={({ isActive }) =>
                                        cx(
                                            "rounded-md px-3 py-2.5 text-sm font-semibold",
                                            isActive ? "bg-secondary text-primary" : "text-secondary hover:bg-primary_hover",
                                        )
                                    }
                                >
                                    {item.label}
                                </NavLink>
                            ))}
                        </div>
                        <Button size="md" color="primary" className="mt-3 w-full" onClick={() => setNewPostOpen(true)}>
                            <Plus className="size-4" data-icon /> New post
                        </Button>
                    </div>
                ) : null}
            </div>


            <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
                <Outlet />
            </main>

            <footer className="border-t border-secondary bg-primary">
                <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-tertiary sm:px-6 lg:px-8">
                    <p>© {new Date().getFullYear()} BlogFlow</p>
                    <p className="font-logo text-[11px] tracking-[0.08em] text-quaternary">BlogFlow</p>
                </div>
            </footer>

            <NewPostModal isOpen={newPostOpen} onClose={() => setNewPostOpen(false)} />
        </div>
    );
};
