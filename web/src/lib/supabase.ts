/**
 * Browser-side Supabase Auth helper — used for one thing only: asking Supabase to
 * email a password-reset link.
 *
 * Sign-in and every data call still go through our own API. Two values are
 * compiled into the bundle by vite.config.ts: the project URL and the
 * **publishable** key. Both are public by design — the publishable key names the
 * project and grants nothing on its own, exactly like the legacy anon key.
 *
 * Opaque keys (sb_publishable_…) are not JWTs, so they must travel on the
 * `apikey` header only. Sending one as `Authorization: Bearer …` is rejected by
 * the gateway.
 */

const url = (typeof __SUPABASE_URL__ !== "undefined" ? __SUPABASE_URL__ : "").replace(/\/+$/, "");
const publishableKey =
    typeof __SUPABASE_PUBLISHABLE_KEY__ !== "undefined" ? __SUPABASE_PUBLISHABLE_KEY__ : "";

const appUrl = (typeof __APP_URL__ !== "undefined" ? __APP_URL__ : "").replace(/\/+$/, "");

export const supabaseBrowserConfigured = Boolean(url && publishableKey);

/**
 * Sends the Supabase recovery email. Resolves unless Supabase returns an error;
 * a missing account is reported as success by Supabase on purpose, so the form
 * cannot be used to discover who has an account.
 */
export async function requestPasswordReset(email: string): Promise<void> {
    if (!supabaseBrowserConfigured) {
        throw new Error(
            "Password reset is not configured. Ask a workspace owner to send the reset from Supabase.",
        );
    }

    const redirectTo = (() => {
        if (appUrl) return `${appUrl}/login`;
        if (typeof window !== "undefined") return `${window.location.origin}/login`;
        return undefined;
    })();

    const response = await fetch(`${url}/auth/v1/recover`, {
        method: "POST",
        headers: {
            apikey: publishableKey,
            "Content-Type": "application/json",
        },
        body: JSON.stringify({ email, ...(redirectTo ? { redirect_to: redirectTo } : {}) }),
    });

    if (!response.ok) {
        let message = "We could not send the reset email. Please try again.";
        try {
            const payload = await response.json();
            if (response.status === 429) message = "Too many reset emails requested. Try again later.";
            else if (payload?.msg || payload?.message) message = payload.msg || payload.message;
        } catch {
            /* keep the generic message */
        }
        throw new Error(message);
    }
}
