import { type ReactNode } from "react";
import { Navigate, Route, Routes, useSearchParams } from "react-router-dom";
import { Toaster } from "sonner";

import { AppShell } from "@/components/app/AppShell";
import { AuthProvider, useAuth } from "@/lib/auth";
import { LoginPage } from "@/pages/auth/LoginPage";
import { Dashboard } from "@/pages/app/Dashboard";
import { Blogs } from "@/pages/app/Blogs";
import { CreateBlog } from "@/pages/app/CreateBlog";
import { MyBlogs } from "@/pages/app/MyBlogs";
import { LinkedApplications } from "@/pages/app/LinkedApplications";
import { Settings } from "@/pages/app/Settings";

const FullScreenLoader = () => (
    <div className="flex min-h-dvh items-center justify-center bg-primary">
        <div className="flex flex-col items-center gap-3">
            <span className="size-10 animate-spin rounded-full border-[3px] border-brand-200 border-t-brand-600" />
            <p className="text-sm font-medium text-tertiary">Loading your workspace…</p>
        </div>
    </div>
);

const Protected = () => {
    const { user, loading } = useAuth();
    if (loading) return <FullScreenLoader />;
    if (!user) return <Navigate to="/login" replace />;
    return <AppShell />;
};

const PublicOnly = () => {
    const { user, loading } = useAuth();
    const [params] = useSearchParams();
    // Already signed in and arriving to approve a connection: continue there.
    const next = params.get("next") || "";
    if (loading) return <FullScreenLoader />;
    if (user) return next.startsWith("/") && !next.startsWith("//") ? <Navigate to={next} replace /> : <Navigate to="/dashboard" replace />;
    return <LoginPage />;
};

export const AppRoutes = () => (
    <>
        <Routes>
            <Route path="/login" element={<PublicOnly />} />
            <Route path="/" element={<Protected />}>
                <Route index element={<Navigate to="/dashboard" replace />} />
                <Route path="dashboard" element={<Dashboard />} />
                <Route path="blogs" element={<Blogs />} />
                <Route path="blogs/new" element={<CreateBlog />} />
                <Route path="blogs/:id/edit" element={<CreateBlog />} />
                <Route path="my-blogs" element={<MyBlogs />} />
                <Route path="linked-applications" element={<LinkedApplications />} />
                <Route path="settings" element={<Settings />} />
            </Route>
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
        <Toaster position="top-right" richColors closeButton toastOptions={{ className: "text-sm" }} />
    </>
);

export const App = ({ children }: { children?: ReactNode }) => <AuthProvider>{children ?? <AppRoutes />}</AuthProvider>;
