import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, onUnauthorized, type User } from "./api";

type AuthState = {
    user: User | null;
    loading: boolean;
    login: (email: string, password: string, remember?: boolean) => Promise<User>;
    register: (name: string, email: string, password: string) => Promise<User>;
    logout: () => Promise<void>;
    refresh: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
    const [user, setUser] = useState<User | null>(null);
    const [loading, setLoading] = useState(true);

    const refresh = useCallback(async () => {
        try {
            const { user: current } = await api.me();
            setUser(current);
        } catch {
            setUser(null);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        refresh();
        onUnauthorized(() => setUser(null));
    }, [refresh]);

    const value = useMemo<AuthState>(
        () => ({
            user,
            loading,
            login: async (email, password, remember = true) => {
                const { user: next } = await api.login(email, password, remember);
                setUser(next);
                return next;
            },
            register: async (name, email, password) => {
                const { user: next } = await api.register(name, email, password);
                setUser(next);
                return next;
            },
            logout: async () => {
                await api.logout().catch(() => undefined);
                setUser(null);
            },
            refresh,
        }),
        [user, loading, refresh],
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth() {
    const context = useContext(AuthContext);
    if (!context) throw new Error("useAuth must be used inside <AuthProvider>");
    return context;
}
