import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
    Bell01,
    BookOpen01,
    ChevronDown,
    HelpCircle,
    Home03,
    Link01,
    LogOut02,
    Menu01,
    Plus,
    SearchLg,
    Settings01,
    User01,
    X as CloseIcon,
} from "@untitledui/icons";

import { BrandLockup } from "@/components/app/Brand";
import { Avatar } from "@/components/base/avatar/avatar";
import { Button } from "@/components/base/buttons/button";
import { useAuth } from "@/lib/auth";
import { cx } from "@/utils/cx";
import { NewPostModal } from "@/pages/app/NewPostModal";

const NAV = [
    { to: "/dashboard", label: "Dashboard", icon: Home03 },
    { to: "/blogs", label: "Blogs", icon: BookOpen01 },
    { to: "/my-blogs", label: "My Blogs", icon: User01 },
    { to: "/linked-applications", label: "Linked Application", icon: Link01 },
    { to: "/settings", label: "Settings", icon: Settings01 },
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
    const [notifyOpen, setNotifyOpen] = useState(false);
    const menuRef = useRef<HTMLDivElement>(null);
    const notifyRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const onClick = (event: MouseEvent) => {
            if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
            if (notifyRef.current && !notifyRef.current.contains(event.target as Node)) setNotifyOpen(false);
        };
        document.addEventListener("mousedown", onClick);
        return () => document.removeEventListener("mousedown", onClick);
    }, []);

    useEffect(() => {
        setMobileOpen(false);
        setMenuOpen(false);
        setNotifyOpen(false);
    }, [location.pathname]);

    const active = NAV.find((item) => location.pathname.startsWith(item.to));

    return (
        <div className="flex min-h-dvh flex-col bg-secondary_alt">
            {/* ---- Top navigation ---- */}
            <header className="sticky top-0 z-30 border-b border-secondary bg-primary/85 backdrop-blur-xl">
                <div className="mx-auto flex h-16 w-full max-w-[1440px] items-center gap-3 px-4 sm:px-6 lg:px-8">
                    <button type="button" onClick={() => navigate("/dashboard")} className="rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand">
                        <BrandLockup className="[&_p:last-child]:hidden sm:[&_p:last-child]:block" subtitle="Blog automation" />
                    </button>

                    <nav className="ml-4 hidden items-center gap-0.5 lg:flex">
                        {NAV.map((item) => (
                            <NavLink
                                key={item.to}
                                to={item.to}
                                className={({ isActive }) =>
                                    cx(
                                        "group relative flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition",
                                        isActive ? "text-brand-secondary" : "text-tertiary hover:bg-primary_hover hover:text-secondary",
                                    )
                                }
                            >
                                {({ isActive }) => (
                                    <>
                                        <item.icon className="size-4" />
                                        {item.label}
                                        {isActive ? (
                                            <span className="absolute inset-x-2.5 -bottom-[17px] h-0.5 rounded-full bg-gradient-to-r from-[#7f56d9] via-[#dd2590] to-[#f79009]" />
                                        ) : null}
                                    </>
                                )}
                            </NavLink>
                        ))}
                    </nav>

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

                        <div className="relative" ref={notifyRef}>
                            <button
                                type="button"
                                aria-label="Notifications"
                                onClick={() => setNotifyOpen((open) => !open)}
                                className="relative flex size-9 items-center justify-center rounded-lg border border-secondary bg-primary text-fg-secondary shadow-xs transition hover:bg-primary_hover"
                            >
                                <Bell01 className="size-4.5" />
                                <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-[#dd2590] ring-2 ring-white" />
                            </button>
                            {notifyOpen ? (
                                <div className="absolute right-0 top-12 w-80 overflow-hidden rounded-xl border border-secondary bg-primary shadow-xl">
                                    <div className="border-b border-secondary px-4 py-3">
                                        <p className="text-sm font-semibold text-primary">Notifications</p>
                                    </div>
                                    <ul className="divide-y divide-border-secondary">
                                        <li className="px-4 py-3">
                                            <p className="text-sm text-secondary">
                                                <span className="font-semibold text-primary">Recycle engine</span> is running every minute across your workspace.
                                            </p>
                                            <p className="mt-0.5 text-xs text-quaternary">Just now</p>
                                        </li>
                                        <li className="px-4 py-3">
                                            <p className="text-sm text-secondary">Posts nearing their recycle date appear on the dashboard.</p>
                                            <p className="mt-0.5 text-xs text-quaternary">Today</p>
                                        </li>
                                    </ul>
                                </div>
                            ) : null}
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
                                <Avatar size="sm" initials={initialsOf(user?.name || "BF")} className="bg-gradient-to-br from-[#7f56d9] to-[#dd2590] text-white" />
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
                                        <Settings01 className="size-4 text-fg-quaternary" /> Account settings
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => navigate("/settings?tab=password")}
                                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-secondary hover:bg-primary_hover"
                                    >
                                        <HelpCircle className="size-4 text-fg-quaternary" /> Password policy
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
                                        <LogOut02 className="size-4" /> Sign out
                                    </button>
                                </div>
                            ) : null}
                        </div>

                        <button
                            type="button"
                            aria-label="Open menu"
                            onClick={() => setMobileOpen((open) => !open)}
                            className="flex size-9 items-center justify-center rounded-lg border border-secondary bg-primary text-fg-secondary lg:hidden"
                        >
                            {mobileOpen ? <CloseIcon className="size-4.5" /> : <Menu01 className="size-4.5" />}
                        </button>
                    </div>
                </div>

                {mobileOpen ? (
                    <div className="border-t border-secondary bg-primary px-4 py-3 lg:hidden">
                        <div className="grid gap-1">
                            {NAV.map((item) => (
                                <NavLink
                                    key={item.to}
                                    to={item.to}
                                    className={({ isActive }) =>
                                        cx(
                                            "flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-semibold",
                                            isActive ? "bg-brand-primary_alt text-brand-secondary" : "text-secondary hover:bg-primary_hover",
                                        )
                                    }
                                >
                                    <item.icon className="size-4" /> {item.label}
                                </NavLink>
                            ))}
                        </div>
                        <Button
                            size="md"
                            color="primary"
                            className="mt-3 w-full"
                            onClick={() => {
                                setNewPostOpen(true);
                                setMobileOpen(false);
                            }}
                        >
                            <Plus className="size-4" data-icon /> New post
                        </Button>
                    </div>
                ) : null}
                <div className="h-px w-full bg-gradient-to-r from-[#7f56d9] via-[#dd2590] to-[#f79009] opacity-60" />
            </header>

            <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
                <div className="mb-4 text-xs font-medium text-quaternary lg:hidden">{active?.label}</div>
                <Outlet />
            </main>

            <footer className="border-t border-secondary bg-primary">
                <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-tertiary sm:px-6 lg:px-8">
                    <p>© {new Date().getFullYear()} BlogFlow — blog post automation.</p>
                    <p className="flex items-center gap-3">
                        <span>Recycle engine v1.0</span>
                        <span className="size-1 rounded-full bg-gray-300" />
                        <span>Untitled UI React + Tailwind CSS</span>
                    </p>
                </div>
            </footer>

            <NewPostModal isOpen={newPostOpen} onClose={() => setNewPostOpen(false)} />
        </div>
    );
};
