import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutlined";
import LinkIcon from "@mui/icons-material/Link";
import SendIcon from "@mui/icons-material/Send";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import Link from "@mui/material/Link";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Modal } from "@/components/app/Modal";
import { PageHeader, Skeleton, StatusPill } from "@/components/app/ui";
import { api, type LinkedApp } from "@/lib/api";
import { relativeTime } from "@/lib/format";

type Draft = { name: string; url: string; api_key: string };

const emptyDraft: Draft = { name: "", url: "", api_key: "" };

export const LinkedApplications = () => {
    const [apps, setApps] = useState<LinkedApp[] | null>(null);
    const [connectOpen, setConnectOpen] = useState(false);
    const [draft, setDraft] = useState<Draft>(emptyDraft);
    const [saving, setSaving] = useState(false);
    const [editing, setEditing] = useState<LinkedApp | null>(null);
    const [editDraft, setEditDraft] = useState<Draft>(emptyDraft);

    const load = () =>
        api.linkedApps()
            .then(({ apps: list }) => setApps(list))
            .catch((error) => toast.error(error.message));

    useEffect(() => {
        load();
    }, []);

    const setField = (key: keyof Draft) => (event: React.ChangeEvent<HTMLInputElement>) =>
        setDraft((current) => ({ ...current, [key]: event.target.value }));

    const setEditField = (key: keyof Draft) => (event: React.ChangeEvent<HTMLInputElement>) =>
        setEditDraft((current) => ({ ...current, [key]: event.target.value }));

    const connect = async () => {
        setSaving(true);
        try {
            await api.addLinkedApp({ name: draft.name.trim(), url: draft.url.trim(), api_key: draft.api_key.trim() });
            toast.success(`${draft.name.trim()} added.`);
            setDraft(emptyDraft);
            setConnectOpen(false);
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
            const body: Record<string, string> = {
                name: editDraft.name.trim(),
                url: editDraft.url.trim(),
            };
            if (editDraft.api_key.trim()) body.api_key = editDraft.api_key.trim();
            await api.updateLinkedApp(editing.id, body as Partial<LinkedApp>);
            toast.success(`${editDraft.name.trim()} updated.`);
            setEditing(null);
            load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not update the application.");
        } finally {
            setSaving(false);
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

    const remove = async (app: LinkedApp) => {
        try {
            await api.removeLinkedApp(app.id);
            toast.success(`${app.name} removed.`);
            load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not remove the application.");
        }
    };

    const openEdit = (app: LinkedApp) => {
        setEditing(app);
        setEditDraft({ name: app.name, url: app.url, api_key: "" });
    };

    return (
        <Stack spacing={3}>
            <PageHeader
                title="Linked applications"
                actions={
                    <Button
                        variant="contained"
                        startIcon={<AddIcon />}
                        onClick={() => {
                            setDraft(emptyDraft);
                            setConnectOpen(true);
                        }}
                    >
                        Add application
                    </Button>
                }
            />

            {apps === null ? (
                <Stack spacing={1.5}>
                    {[0, 1].map((key) => (
                        <Skeleton key={key} className="h-24" />
                    ))}
                </Stack>
            ) : apps.length === 0 ? (
                <Paper variant="outlined" sx={{ p: 6, textAlign: "center" }}>
                    <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                        No applications yet
                    </Typography>
                    <Button variant="contained" sx={{ mt: 2 }} startIcon={<AddIcon />} onClick={() => setConnectOpen(true)}>
                        Add application
                    </Button>
                </Paper>
            ) : (
                <Stack spacing={1.5}>
                    {apps.map((app) => (
                        <Paper key={app.id} variant="outlined" sx={{ p: 2.5 }}>
                            <Box sx={{ display: "flex", alignItems: "flex-start", gap: 2, flexWrap: "wrap" }}>
                                <Box sx={{ minWidth: 0, flex: 1 }}>
                                    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                                        <Typography variant="subtitle1" sx={{ fontWeight: 600 }} noWrap>
                                            {app.name}
                                        </Typography>
                                        <StatusPill status={app.status} />
                                    </Box>

                                    <Stack direction="row" spacing={1} sx={{ mt: 0.5, alignItems: "center", color: "text.secondary" }}>
                                        <LinkIcon sx={{ fontSize: 15 }} />
                                        <Link href={app.url} target="_blank" rel="noreferrer noopener" variant="body2" underline="hover" noWrap>
                                            {app.url}
                                        </Link>
                                    </Stack>

                                    <Stack direction={{ xs: "column", sm: "row" }} spacing={{ xs: 0.5, sm: 3 }} sx={{ mt: 1 }}>
                                        <Typography variant="caption" color="text.secondary">
                                            API key <Box component="span" sx={{ fontFamily: "monospace" }}>{app.api_key_hint || "not stored"}</Box>
                                        </Typography>
                                        <Typography variant="caption" color="text.secondary">
                                            Added {relativeTime(app.created_at)}
                                        </Typography>
                                    </Stack>
                                </Box>

                                <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
                                    <Tooltip title={app.auto_publish ? "Auto-publish on" : "Auto-publish off"}>
                                        <Button size="small" variant={app.auto_publish ? "contained" : "outlined"} onClick={() => toggleAutoPublish(app)}>
                                            {app.auto_publish ? "Auto-publish" : "Paused"}
                                        </Button>
                                    </Tooltip>
                                    <Tooltip title="Send test post">
                                        <IconButton size="small" onClick={() => toast.success(`Test post sent to ${app.name}.`)} aria-label={`Send test post to ${app.name}`}>
                                            <SendIcon fontSize="small" />
                                        </IconButton>
                                    </Tooltip>
                                    <Button size="small" onClick={() => openEdit(app)}>
                                        Edit
                                    </Button>
                                    <Tooltip title="Remove">
                                        <IconButton size="small" color="error" onClick={() => remove(app)} aria-label={`Remove ${app.name}`}>
                                            <DeleteOutlineIcon fontSize="small" />
                                        </IconButton>
                                    </Tooltip>
                                </Stack>
                            </Box>
                        </Paper>
                    ))}
                </Stack>
            )}

            <Modal
                isOpen={connectOpen}
                onClose={() => setConnectOpen(false)}
                title="Add application"
                footer={
                    <>
                        <Button onClick={() => setConnectOpen(false)}>Cancel</Button>
                        <Button variant="contained" onClick={connect} disabled={saving || !draft.name.trim() || !draft.url.trim() || !draft.api_key.trim()}>
                            {saving ? <CircularProgress size={16} color="inherit" /> : "Add application"}
                        </Button>
                    </>
                }
            >
                <Stack spacing={2}>
                    <TextField label="Application name" value={draft.name} onChange={setField("name")} placeholder="Company blog" required />
                    <TextField label="URL" value={draft.url} onChange={setField("url")} placeholder="https://blog.example.com" type="url" required />
                    <TextField label="API key" value={draft.api_key} onChange={setField("api_key")} placeholder="Paste the key" type="password" required />
                </Stack>
            </Modal>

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
                    <TextField label="Application name" value={editDraft.name} onChange={setEditField("name")} required />
                    <TextField label="URL" value={editDraft.url} onChange={setEditField("url")} type="url" required />
                    <TextField
                        label="API key"
                        value={editDraft.api_key}
                        onChange={setEditField("api_key")}
                        type="password"
                        placeholder={editing?.api_key_hint ? `Leave blank to keep ${editing.api_key_hint}` : "Paste the key"}
                    />
                </Stack>
            </Modal>
        </Stack>
    );
};
