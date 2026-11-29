/**
 * URL-safe slug for posts. Shared by the API routes and the provisioning
 * script so a title always maps to the same slug.
 */
export const slugify = (value) =>
    String(value || "")
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "")
        .slice(0, 120) || "untitled";
