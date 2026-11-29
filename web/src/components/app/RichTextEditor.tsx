import Box from "@mui/material/Box";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import CodeIcon from "@mui/icons-material/Code";
import FormatBoldIcon from "@mui/icons-material/FormatBold";
import FormatItalicIcon from "@mui/icons-material/FormatItalic";
import FormatListBulletedIcon from "@mui/icons-material/FormatListBulleted";
import FormatListNumberedIcon from "@mui/icons-material/FormatListNumbered";
import FormatQuoteIcon from "@mui/icons-material/FormatQuote";
import HorizontalRuleIcon from "@mui/icons-material/HorizontalRule";
import StrikethroughSIcon from "@mui/icons-material/StrikethroughS";
import { BasicBlocksPlugin, BasicMarksPlugin, HorizontalRulePlugin } from "@platejs/basic-nodes/react";
import { ListPlugin } from "@platejs/list/react";
import { toggleList } from "@platejs/list";
import { MarkdownPlugin } from "@platejs/markdown";
import type { Value } from "platejs";
import { Plate, PlateContent, useEditorRef, useEditorSelector, usePlateEditor } from "platejs/react";
import { useImperativeHandle, type ReactNode, type Ref } from "react";

import { cx } from "@/utils/cx";

/**
 * Rich-text editor for the blog composer.
 *
 * Documents are stored as Markdown, so the rest of the app (excerpts, word
 * counts, publishing) keeps working with plain text while authoring happens on a
 * real block editor with formatting controls.
 */
export type RichTextHandle = {
    /** The current document as Markdown. */
    getMarkdown: () => string;
};

const ToolbarButton = ({
    label,
    active,
    onClick,
    children,
}: {
    label: string;
    active?: boolean;
    onClick: () => void;
    children: ReactNode;
}) => (
    <Tooltip title={label} arrow>
        <IconButton
            size="small"
            aria-label={label}
            aria-pressed={Boolean(active)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onClick}
            sx={{
                borderRadius: 1,
                color: active ? "text.primary" : "text.secondary",
                bgcolor: active ? "action.selected" : "transparent",
                "&:hover": { bgcolor: "action.hover" },
            }}
        >
            {children}
        </IconButton>
    </Tooltip>
);

const Toolbar = () => {
    const editor = useEditorRef();

    // Re-render the bar whenever the marks or block type under the cursor change.
    const marks = useEditorSelector((editor) => {
        const current = (editor.api.marks() ?? {}) as Record<string, unknown>;
        return {
            bold: Boolean(current.bold),
            italic: Boolean(current.italic),
            code: Boolean(current.code),
            strike: Boolean(current.strikethrough),
            block: editor.api.block()?.[0]?.type as string | undefined,
        };
    }, []);

    return (
        <Box
            sx={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: 0.25,
                px: 1.5,
                py: 1,
                borderBottom: "1px solid",
                borderColor: "divider",
                bgcolor: "background.default",
            }}
        >
            <TextField
                size="small"
                select
                value={(marks.block as string) ?? "p"}
                onChange={(event) => editor.tf.setNodes({ type: event.target.value })}
                aria-label="Block style"
                sx={{ width: 132, mr: 1, "& .MuiInputBase-root": { height: 32, fontSize: 13 } }}
            >
                <MenuItem value="p">Paragraph</MenuItem>
                <MenuItem value="h1">Heading 1</MenuItem>
                <MenuItem value="h2">Heading 2</MenuItem>
                <MenuItem value="h3">Heading 3</MenuItem>
                <MenuItem value="blockquote">Quote</MenuItem>
            </TextField>

            <ToolbarButton label="Bold" active={marks.bold} onClick={() => editor.tf.toggleMark("bold")}>
                <FormatBoldIcon fontSize="small" />
            </ToolbarButton>
            <ToolbarButton label="Italic" active={marks.italic} onClick={() => editor.tf.toggleMark("italic")}>
                <FormatItalicIcon fontSize="small" />
            </ToolbarButton>
            <ToolbarButton label="Strikethrough" active={marks.strike} onClick={() => editor.tf.toggleMark("strikethrough")}>
                <StrikethroughSIcon fontSize="small" />
            </ToolbarButton>
            <ToolbarButton label="Inline code" active={marks.code} onClick={() => editor.tf.toggleMark("code")}>
                <CodeIcon fontSize="small" />
            </ToolbarButton>

            <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />

            <ToolbarButton label="Bulleted list" onClick={() => toggleList(editor, { listStyleType: "disc" })}>
                <FormatListBulletedIcon fontSize="small" />
            </ToolbarButton>
            <ToolbarButton label="Numbered list" onClick={() => toggleList(editor, { listStyleType: "decimal" })}>
                <FormatListNumberedIcon fontSize="small" />
            </ToolbarButton>
            <ToolbarButton label="Quote" active={marks.block === "blockquote"} onClick={() => editor.tf.toggleBlock("blockquote")}>
                <FormatQuoteIcon fontSize="small" />
            </ToolbarButton>
            <ToolbarButton label="Divider" onClick={() => editor.tf.insertNodes({ type: "hr", children: [{ text: "" }] })}>
                <HorizontalRuleIcon fontSize="small" />
            </ToolbarButton>
        </Box>
    );
};

export const RichTextEditor = ({
    id,
    value,
    onChange,
    placeholder = "Start writing…",
    readOnly = false,
    ref,
}: {
    id?: string;
    value: string;
    onChange: (markdown: string) => void;
    placeholder?: string;
    readOnly?: boolean;
    ref?: Ref<RichTextHandle>;
}) => {
    const editor = usePlateEditor(
        {
            plugins: [BasicBlocksPlugin, BasicMarksPlugin, ListPlugin, HorizontalRulePlugin, MarkdownPlugin],
            value: (editor) => editor.getApi(MarkdownPlugin).markdown.deserialize(value || "") as Value,
        },
        [],
    );

    useImperativeHandle(
        ref,
        () => ({
            getMarkdown: () => editor.getApi(MarkdownPlugin).markdown.serialize(),
        }),
        [editor],
    );

    return (
        <Plate
            editor={editor}
            readOnly={readOnly}
            onChange={() => {
                onChange(editor.getApi(MarkdownPlugin).markdown.serialize());
            }}
        >
            <div className="rounded-lg border border-[#e4e7ec] bg-white">
                {readOnly ? null : <Toolbar />}
                <PlateContent
                    id={id}
                    aria-label="Post content"
                    placeholder={placeholder}
                    className={cx(
                        "plate-content min-h-[420px] w-full px-4 py-3 text-[15px] leading-7 text-[#1f2933] outline-none",
                        "data-[placeholder]:before:text-[#98a2b3]",
                    )}
                />
            </div>
        </Plate>
    );
};

/** Read-only renderer for stored Markdown, used where a post is previewed. */
export const RichTextViewer = ({ value }: { value: string }) => (
    <RichTextEditor value={value} onChange={() => undefined} readOnly placeholder="" />
);
