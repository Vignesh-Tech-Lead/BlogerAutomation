import AddIcon from "@mui/icons-material/Add";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import DeleteIcon from "@mui/icons-material/Delete";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutlineOutlined";
import LinkIcon from "@mui/icons-material/Link";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import PauseOutlinedIcon from "@mui/icons-material/PauseOutlined";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import PlayArrowOutlinedIcon from "@mui/icons-material/PlayArrowOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import IconButton from "@mui/material/IconButton";
import Link from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { AppLogo } from "@/components/app/AppLogo";
import { Modal } from "@/components/app/Modal";
import { Card, CardGroup, PageHeader, Skeleton, StatusPill } from "@/components/app/ui";
import { api, type AppTest, type LibraryApplication, type LinkedApp } from "@/lib/api";
import { relativeTime } from "@/lib/format";

type Tab = "linked" | "library";

const TABS: { key: Tab; label: string }[] = [
    { key: "linked", label: "Linked applications" },
    { key: "library", label: "Library" },
];

/** Stored JSON settings, tolerant of an older row that holds nothing. */
const safeParse = (value: string): Record<string, string> => {
    try {
        const parsed = JSON.parse(value);
        return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
        return {};
    }
};

/** The saved key is write-only, so every form asks for it explicitly. */
const TestResult = ({ test }: { test: AppTest | null }) =>
    test ? (
        <Box
            sx={{
                display: "flex",
                alignItems: "flex-start",
                gap: 1,
                borderLeft: "2px solid",
                borderColor: test.ok ? "#1f2933" : "#b42318",
                bgcolor: "#f9fafb",
                px: 1.5,
                py: 1,
            }}
        >
            {test.ok ? <CheckCircleIcon sx={{ fontSize: 16, mt: 0.25 }} /> : <ErrorOutlineIcon sx={{ fontSize: 16, mt: 0.25, color: "#b42318" }} />}
            <Box>
                <Typography variant="body2" sx={{ fontWeight: 500 }}>
                    {test.ok ? "Key accepted" : "Key rejected"}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                    {test.message}
                </Typography>
            </Box>
        </Box>
    ) : null;

export const LinkedApplications = () => {
    const [tab, setTab] = useState<Tab>("linked");
    const [apps, setApps] = useState<LinkedApp[] | null>(null);
    const [library, setLibrary] = useState<LibraryApplication[]>([]);
    const [busyId, setBusyId] = useState<string | null>(null);

    // The library picker: every application, with its logo and what it is for.
    // Adding one moves to the key form below, so the first choice is "which
    // application", not "paste a key and hope it is the right one".
    const [pickerOpen, setPickerOpen] = useState(false);

    // Library form: choose an entry, paste the key, prove it, then add.
    const [addOpen, setAddOpen] = useState(false);
    const [entryId, setEntryId] = useState("");
    const [libraryKey, setLibraryKey] = useState("");
    const [libraryUrl, setLibraryUrl] = useState("");
    const [libraryTest, setLibraryTest] = useState<AppTest | null>(null);
    // Extra non-secret settings an entry asks for (Outrank: the product id).
    const [librarySettings, setLibrarySettings] = useState<Record<string, string>>({});
    const [testing, setTesting] = useState(false);

    // Manual form.
    const [manualOpen, setManualOpen] = useState(false);
    const [draft, setDraft] = useState({ name: "", url: "", api_key: "" });
    const [manualTest, setManualTest] = useState<AppTest | null>(null);
    const [saving, setSaving] = useState(false);

    // Edit form.
    const [editing, setEditing] = useState<LinkedApp | null>(null);
    const [editDraft, setEditDraft] = useState({ name: "", url: "", api_key: "" });
    const [editSettings, setEditSettings] = useState<Record<string, string>>({});

    // Delete confirmation.
    const [removing, setRemoving] = useState<LinkedApp | null>(null);
    const [removingBusy, setRemovingBusy] = useState(false);

    const load = () =>
        api
            .linkedApps()
            .then(({ apps: list }) => setApps(list))
            .catch((error) => toast.error(error.message));

    useEffect(() => {
        load();
        api
            .library()
            .then(({ applications }) => setLibrary(applications))
            .catch(() => undefined);
    }, []);

    const entry = useMemo(() => library.find((item) => item.id === entryId), [library, entryId]);
    /** Settings fields the entry being added asks for (Outrank: the product id). */
    const entryFields = useMemo(() => entry?.api.settings ?? [], [entry]);
    /**
     * A required setting that was never stored (an Outrank application added
     * before its product id existed) — named on the row, because a publish would
     * otherwise fail with no visible reason.
     */
    const missingSettings = (app: LinkedApp) => {
        const fields = library.find((item) => item.id === app.library_id)?.api.settings ?? [];
        const stored = typeof app.settings === "string" ? safeParse(app.settings) : ((app.settings ?? {}) as Record<string, string>);
        const missing = fields.filter((field) => field.required && !String(stored[field.key] ?? "").trim());
        return missing.map((field) => field.label).join(", ");
    };

    /** Settings fields for the application being edited. */
    const editFields = useMemo(
        () => library.find((item) => item.id === editing?.library_id)?.api.settings ?? [],
        [library, editing],
    );

    /** From the picker: the chosen entry opens its key form. */
    const chooseEntry = (id: string) => {
        setEntryId(id);
        setLibraryKey("");
        setLibraryUrl("");
        setLibrarySettings({});
        setLibraryTest(null);
        setPickerOpen(false);
        setAddOpen(true);
    };

    /** Back from the key form to the list of every application. */
    const backToPicker = () => {
        setAddOpen(false);
        setPickerOpen(true);
    };

    const testLibraryKey = async () => {
        setTesting(true);
        try {
            const { test } = await api.testLinkedAppKey({
                library_id: entryId,
                url: libraryUrl.trim() || undefined,
                api_key: libraryKey.trim(),
                settings: librarySettings,
            });
            setLibraryTest(test);
        } catch (error) {
            setLibraryTest({
                ok: false,
                status: 0,
                message: error instanceof Error ? error.message : "The test could not run.",
            });
        } finally {
            setTesting(false);
        }
    };

    const addFromLibrary = async () => {
        setSaving(true);
        try {
            const { test } = await api.addLinkedAppFromLibrary({
                library_id: entryId,
                api_key: libraryKey.trim(),
                url: libraryUrl.trim() || undefined,
                settings: librarySettings,
            });
            toast.success(`Added. ${test.message}`);
            setAddOpen(false);
            setTab("linked");
            load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not add the application.");
        } finally {
            setSaving(false);
        }
    };

    const testManual = async () => {
        setTesting(true);
        try {
            const { test } = await api.testLinkedAppKey({ url: draft.url.trim(), api_key: draft.api_key.trim() });
            setManualTest(test);
        } catch (error) {
            setManualTest({
                ok: false,
                status: 0,
                message: error instanceof Error ? error.message : "The test could not run.",
            });
        } finally {
            setTesting(false);
        }
    };

    const addManual = async () => {
        setSaving(true);
        try {
            await api.addLinkedApp({ name: draft.name.trim(), url: draft.url.trim(), api_key: draft.api_key.trim() });
            toast.success(`${draft.name.trim()} added.`);
            setDraft({ name: "", url: "", api_key: "" });
            setManualTest(null);
            setManualOpen(false);
            load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not add the application.");
        } finally {
            setSaving(false);
        }
    };

    const saveEdit = async () => {
        if (!editing) return;
        setSaving(true);
        try {
            const body: Record<string, string | Record<string, string>> = {
                name: editDraft.name.trim(),
                url: editDraft.url.trim(),
            };
            if (editDraft.api_key.trim()) body.api_key = editDraft.api_key.trim();
            // Only send settings when the entry actually declares some.
            if (editFields.length) body.settings = editSettings;
            await api.updateLinkedApp(editing.id, body);
            toast.success(`${editDraft.name.trim()} updated.`);
            setEditing(null);
            load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not update the application.");
        } finally {
            setSaving(false);
        }
    };

    const testSaved = async (app: LinkedApp) => {
        setBusyId(app.id);
        try {
            const { test } = await api.testLinkedApp(app.id);
            if (test.ok) toast.success(`${app.name}: ${test.message}`);
            else toast.error(`${app.name}: ${test.message}`);
            load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "The test could not run.");
        } finally {
            setBusyId(null);
        }
    };

    const toggleAutoPublish = async (app: LinkedApp) => {
        try {
            await api.updateLinkedApp(app.id, { auto_publish: app.auto_publish ? 0 : 1 });
            load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not update the application.");
        }
    };

    /** Deleting a link is irreversible, so it asks first. */
    const confirmRemove = async () => {
        if (!removing) return;
        setRemovingBusy(true);
        try {
            await api.removeLinkedApp(removing.id);
            toast.success(`${removing.name} removed.`);
            setRemoving(null);
            load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not remove the application.");
        } finally {
            setRemovingBusy(false);
        }
    };

    const openEdit = (app: LinkedApp) => {
        setEditing(app);
        setEditDraft({ name: app.name, url: app.url, api_key: "" });
        // Settings arrive as JSON; show them as editable values.
        const stored = typeof app.settings === "string" ? safeParse(app.settings) : app.settings;
        setEditSettings({ ...(stored ?? {}) } as Record<string, string>);
    };

    return (
        <Stack spacing={2}>
            <PageHeader
                title="Linked applications"
                actions={
                    <>
                        <Button onClick={() => setManualOpen(true)}>Configure manually</Button>
                        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setPickerOpen(true)}>
                            Add from library
                        </Button>
                    </>
                }
            />

            <Box sx={{ display: "flex", gap: 0.5, borderBottom: "1px solid", borderColor: "divider" }}>
                {TABS.map((item) => (
                    <Button
                        key={item.key}
                        onClick={() => setTab(item.key)}
                        disableRipple
                        sx={{
                            px: 1.5,
                            py: 1.25,
                            minHeight: 42,
                            borderRadius: 0,
                            color: tab === item.key ? "text.primary" : "text.secondary",
                            borderBottom: "2px solid",
                            borderColor: tab === item.key ? "primary.main" : "transparent",
                        }}
                    >
                        {item.label}
                    </Button>
                ))}
            </Box>

            {tab === "linked" ? (
                apps === null ? (
                    <Stack spacing={1}>
                        {[0, 1].map((key) => (
                            <Skeleton key={key} className="h-20" />
                        ))}
                    </Stack>
                ) : apps.length === 0 ? (
                    <Card sx={{ p: 6, textAlign: "center" }}>
                        <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                            Nothing linked yet
                        </Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                            Pick an application from the library — dev.to, Forem, Mataroa, Qiita or Outrank — and paste its API key.
                        </Typography>
                        <Button variant="contained" sx={{ mt: 2 }} startIcon={<AddIcon />} onClick={() => setPickerOpen(true)}>
                            Browse the library
                        </Button>
                    </Card>
                ) : (
                    <CardGroup>
                        {apps.map((app) => (
                            <Box key={app.id} sx={{ px: 2.5, py: 2 }}>
                                <Box sx={{ display: "flex", alignItems: "flex-start", gap: 2, flexWrap: "wrap" }}>
                                    <AppLogo name={app.name} src={library.find((item) => item.id === app.library_id)?.logo} size={44} />
                                    <Box sx={{ minWidth: 0, flex: 1 }}>
                                        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
                                            <Typography variant="subtitle1" sx={{ fontWeight: 600 }} noWrap>
                                                {app.name}
                                            </Typography>
                                            <StatusPill status={app.status} />
                                            {app.library_id ? (
                                                <Typography variant="caption" color="text.secondary">
                                                    library · {app.library_id}
                                                </Typography>
                                            ) : null}
                                        </Box>

                                        <Stack direction="row" spacing={1} sx={{ mt: 0.5, alignItems: "center", color: "text.secondary" }}>
                                            <LinkIcon sx={{ fontSize: 15 }} />
                                            <Link href={app.url} target="_blank" rel="noreferrer noopener" variant="body2" underline="hover" noWrap>
                                                {app.url}
                                            </Link>
                                        </Stack>

                                        <Box sx={{ display: "flex", flexWrap: "wrap", gap: { xs: 0.5, sm: 3 }, mt: 1 }}>
                                            <Typography variant="caption" color="text.secondary">
                                                API key <Box component="span" sx={{ fontFamily: "monospace" }}>{app.api_key_hint || "not stored"}</Box>
                                            </Typography>
                                            <Typography variant="caption" color="text.secondary">
                                                Added {relativeTime(app.created_at)}
                                            </Typography>
                                            {missingSettings(app) ? (
                                                <Typography variant="caption" color="error">
                                                    {missingSettings(app)} — add it in Edit
                                                </Typography>
                                            ) : null}
                                            <Typography variant="caption" color={app.last_status === "ok" ? "text.secondary" : app.last_status === "error" ? "error" : "text.secondary"}>
                                                {app.last_checked_at ? `${app.last_status === "ok" ? "Verified" : "Failed"} ${relativeTime(app.last_checked_at)}` : "Never tested"}
                                                {app.last_message ? ` · ${app.last_message}` : ""}
                                            </Typography>
                                        </Box>
                                    </Box>

                                    <Stack direction="row" spacing={0.25} sx={{ alignItems: "center" }}>
                                        <Tooltip title={app.auto_publish ? "Auto-publish is on — click to pause" : "Auto-publish is paused — click to turn on"}>
                                            <IconButton
                                                size="small"
                                                color={app.auto_publish ? "primary" : "default"}
                                                onClick={() => toggleAutoPublish(app)}
                                                aria-label={app.auto_publish ? `Pause auto-publish for ${app.name}` : `Turn on auto-publish for ${app.name}`}
                                                aria-pressed={Boolean(app.auto_publish)}
                                            >
                                                {app.auto_publish ? <PauseOutlinedIcon fontSize="small" /> : <PlayArrowOutlinedIcon fontSize="small" />}
                                            </IconButton>
                                        </Tooltip>
                                        <Tooltip title="Test this connection">
                                            <span>
                                                <IconButton size="small" onClick={() => testSaved(app)} disabled={busyId === app.id} aria-label={`Test ${app.name}`}>
                                                    {busyId === app.id ? <CircularProgress size={16} /> : <PlayArrowIcon fontSize="small" />}
                                                </IconButton>
                                            </span>
                                        </Tooltip>
                                        <Tooltip title="Edit">
                                            <IconButton size="small" onClick={() => openEdit(app)} aria-label={`Edit ${app.name}`}>
                                                <EditOutlinedIcon fontSize="small" />
                                            </IconButton>
                                        </Tooltip>
                                        <Tooltip title="Remove">
                                            <IconButton size="small" color="error" onClick={() => setRemoving(app)} aria-label={`Remove ${app.name}`}>
                                                <DeleteIcon fontSize="small" />
                                            </IconButton>
                                        </Tooltip>
                                    </Stack>
                                </Box>
                            </Box>
                        ))}
                    </CardGroup>
                )
            ) : (
                <CardGroup>
                    {library.length === 0 ? (
                        <Box sx={{ px: 2.5, py: 6, textAlign: "center" }}>
                            <Skeleton className="mx-auto h-6 w-48" />
                        </Box>
                    ) : (
                        library.map((item) => (
                            <Box key={item.id} sx={{ display: "flex", alignItems: "flex-start", gap: 2, px: 2.5, py: 2, flexWrap: "wrap" }}>
                                <AppLogo name={item.name} src={item.logo} size={44} />
                                <Box sx={{ minWidth: 0, flex: 1 }}>
                                    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                                        <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                                            {item.name}
                                        </Typography>
                                        <Typography variant="caption" color="text.secondary">
                                            {item.protocol.toUpperCase()}
                                        </Typography>
                                    </Box>
                                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, maxWidth: 640 }}>
                                        {item.description}
                                    </Typography>
                                    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 2, mt: 1 }}>
                                        <Link href={item.url} target="_blank" rel="noreferrer noopener" variant="caption" underline="hover">
                                            {item.url}
                                        </Link>
                                        <Link href={item.docs} target="_blank" rel="noreferrer noopener" variant="caption" underline="hover">
                                            API reference <OpenInNewIcon sx={{ fontSize: 12, ml: 0.25 }} />
                                        </Link>
                                        {item.api.min_tags ? (
                                            <Typography variant="caption" color="text.secondary">
                                                {item.api.min_tags}–{item.api.max_tags} tags per post
                                            </Typography>
                                        ) : null}
                                        <Typography variant="caption" color="text.secondary">
                                            {item.api.auth === "bearer" ? (
                                                <>
                                                    auth <Box component="span" sx={{ fontFamily: "monospace" }}>Authorization: Bearer</Box>
                                                </>
                                            ) : (
                                                <>
                                                    key header <Box component="span" sx={{ fontFamily: "monospace" }}>{item.api.key_header}</Box>
                                                </>
                                            )}
                                        </Typography>
                                    </Box>
                                </Box>
                                <Button variant="contained" size="small" startIcon={<AddIcon />} onClick={() => chooseEntry(item.id)}>
                                    Add with API key
                                </Button>
                            </Box>
                        ))
                    )}
                </CardGroup>
            )}

            {/* ---- Add from the library ---- */}
            <Modal
                isOpen={addOpen}
                onClose={() => setAddOpen(false)}
                title={`Add ${entry?.name ?? "application"}`}
                footer={
                    <>
                        <Button onClick={() => setAddOpen(false)}>Cancel</Button>
                        <Button
                            onClick={testLibraryKey}
                            disabled={
                                testing ||
                                !libraryKey.trim() ||
                                entryFields.some((field) => field.required && !(librarySettings[field.key] ?? "").trim())
                            }
                            startIcon={<PlayArrowIcon />}
                        >
                            {testing ? <CircularProgress size={16} /> : "Test key"}
                        </Button>
                        <Button
                            variant="contained"
                            onClick={addFromLibrary}
                            disabled={
                                saving ||
                                !libraryKey.trim() ||
                                !libraryTest?.ok ||
                                entryFields.some((field) => field.required && !(librarySettings[field.key] ?? "").trim())
                            }
                        >
                            {saving ? <CircularProgress size={16} color="inherit" /> : "Add application"}
                        </Button>
                    </>
                }
            >
                <Stack spacing={2}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                        <AppLogo name={entry?.name ?? "Application"} src={entry?.logo} size={36} />
                        <Typography variant="caption" color="text.secondary" sx={{ wordBreak: "break-all" }}>
                            {entry?.url}
                        </Typography>
                    </Box>
                    <Typography variant="body2" color="text.secondary">
                        Paste the API key from {entry?.name ?? "the application"}. The key is checked against the API before
                        anything is saved — {entry?.api.verify.method ?? "GET"} {entry?.api.verify.path ?? "/api/users/me"}.
                    </Typography>
                    <TextField
                        label="API key"
                        value={libraryKey}
                        onChange={(event) => {
                            setLibraryKey(event.target.value);
                            setLibraryTest(null);
                        }}
                        type="password"
                        placeholder="Paste the key"
                        required
                    />
                    {entryFields.map((field) => (
                        <TextField
                            key={field.key}
                            label={field.label}
                            value={librarySettings[field.key] ?? ""}
                            onChange={(event) => {
                                setLibrarySettings({ ...librarySettings, [field.key]: event.target.value });
                                setLibraryTest(null);
                            }}
                            placeholder={field.placeholder}
                            helperText={field.helper}
                            required={field.required}
                        />
                    ))}
                    <TextField
                        label="Instance URL"
                        value={libraryUrl}
                        onChange={(event) => {
                            setLibraryUrl(event.target.value);
                            setLibraryTest(null);
                        }}
                        placeholder={entry?.url ?? "https://dev.to"}
                        helperText="Leave blank for the default address; set it for a self-hosted instance."
                    />
                    <TestResult test={libraryTest} />
                </Stack>
            </Modal>

            {/* ---- Configure by hand ---- */}
            <Modal
                isOpen={manualOpen}
                onClose={() => setManualOpen(false)}
                title="Configure an application"
                footer={
                    <>
                        <Button onClick={() => setManualOpen(false)}>Cancel</Button>
                        <Button
                            onClick={testManual}
                            disabled={testing || !draft.url.trim() || !draft.api_key.trim()}
                            startIcon={<PlayArrowIcon />}
                        >
                            {testing ? <CircularProgress size={16} /> : "Test key"}
                        </Button>
                        <Button
                            variant="contained"
                            onClick={addManual}
                            disabled={saving || !draft.name.trim() || !draft.url.trim() || !draft.api_key.trim() || !manualTest?.ok}
                        >
                            {saving ? <CircularProgress size={16} color="inherit" /> : "Add application"}
                        </Button>
                    </>
                }
            >
                <Stack spacing={2}>
                    <TextField label="Application name" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="Company blog" required />
                    <TextField label="URL" value={draft.url} onChange={(event) => setDraft({ ...draft, url: event.target.value })} placeholder="https://dev.to" type="url" required />
                    <TextField
                        label="API key"
                        value={draft.api_key}
                        onChange={(event) => {
                            setDraft({ ...draft, api_key: event.target.value });
                            setManualTest(null);
                        }}
                        placeholder="Paste the key"
                        type="password"
                        required
                    />
                    <TestResult test={manualTest} />
                </Stack>
            </Modal>

            {/* ---- Edit ---- */}
            <Modal
                isOpen={Boolean(editing)}
                onClose={() => setEditing(null)}
                title="Edit application"
                footer={
                    <>
                        <Button onClick={() => setEditing(null)}>Cancel</Button>
                        <Button variant="contained" onClick={saveEdit} disabled={saving || !editDraft.name.trim() || !editDraft.url.trim()}>
                            {saving ? <CircularProgress size={16} color="inherit" /> : "Save"}
                        </Button>
                    </>
                }
            >
                <Stack spacing={2}>
                    <TextField label="Application name" value={editDraft.name} onChange={(event) => setEditDraft({ ...editDraft, name: event.target.value })} required />
                    <TextField label="URL" value={editDraft.url} onChange={(event) => setEditDraft({ ...editDraft, url: event.target.value })} type="url" required />
                    {editFields.map((field) => (
                        <TextField
                            key={field.key}
                            label={field.label}
                            value={editSettings[field.key] ?? ""}
                            onChange={(event) => setEditSettings({ ...editSettings, [field.key]: event.target.value })}
                            placeholder={field.placeholder}
                            helperText={field.helper}
                            required={field.required}
                        />
                    ))}
                    <TextField
                        label="API key"
                        value={editDraft.api_key}
                        onChange={(event) => setEditDraft({ ...editDraft, api_key: event.target.value })}
                        type="password"
                        placeholder={editing?.api_key_hint ? `Leave blank to keep ${editing.api_key_hint}` : "Paste the key"}
                        helperText="A new key is tested against the application before it replaces the stored one."
                    />
                    {editing?.last_message ? (
                        <Typography variant="caption" color="text.secondary">
                            Last check: {editing.last_status === "ok" ? "verified" : "failed"} · {editing.last_message}
                        </Typography>
                    ) : null}
                </Stack>
            </Modal>

            {/* ---- Delete confirmation ---- */}
            <Modal
                isOpen={Boolean(removing)}
                onClose={() => (removingBusy ? undefined : setRemoving(null))}
                title="Remove this application?"
                size="sm"
                footer={
                    <>
                        <Button onClick={() => setRemoving(null)} disabled={removingBusy}>
                            Keep it
                        </Button>
                        <Button
                            variant="contained"
                            color="error"
                            onClick={confirmRemove}
                            disabled={removingBusy}
                            startIcon={removingBusy ? <CircularProgress size={16} color="inherit" /> : <DeleteIcon />}
                        >
                            Remove
                        </Button>
                    </>
                }
            >
                <Typography variant="body2" color="text.secondary">
                    <Box component="span" sx={{ fontWeight: 600, color: "text.primary" }}>
                        {removing?.name}
                    </Box>{" "}
                    will be unlinked. Published posts stay on the application, but new posts will no longer reach it. This cannot be undone.
                </Typography>
            </Modal>
        </Stack>
    );
};
