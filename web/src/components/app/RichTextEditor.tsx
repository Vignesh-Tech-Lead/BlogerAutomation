import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Popover from "@mui/material/Popover";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import CodeIcon from "@mui/icons-material/Code";
import DataObjectIcon from "@mui/icons-material/DataObject";
import FormatAlignCenterIcon from "@mui/icons-material/FormatAlignCenter";
import FormatAlignJustifyIcon from "@mui/icons-material/FormatAlignJustify";
import FormatAlignLeftIcon from "@mui/icons-material/FormatAlignLeft";
import FormatAlignRightIcon from "@mui/icons-material/FormatAlignRight";
import FormatBoldIcon from "@mui/icons-material/FormatBold";
import FormatItalicIcon from "@mui/icons-material/FormatItalic";
import FormatListBulletedIcon from "@mui/icons-material/FormatListBulleted";
import FormatListNumberedIcon from "@mui/icons-material/FormatListNumbered";
import FormatQuoteIcon from "@mui/icons-material/FormatQuote";
import FormatStrikethroughIcon from "@mui/icons-material/FormatStrikethrough";
import FormatUnderlinedIcon from "@mui/icons-material/FormatUnderlined";
import HorizontalRuleIcon from "@mui/icons-material/HorizontalRule";
import LinkIcon from "@mui/icons-material/Link";
import TableChartIcon from "@mui/icons-material/TableChart";
import { BasicBlocksPlugin, HorizontalRulePlugin } from "@platejs/basic-nodes/react";
import { BoldPlugin, CodePlugin, HighlightPlugin, ItalicPlugin, StrikethroughPlugin, UnderlinePlugin } from "@platejs/basic-nodes/react";
import { setAlign } from "@platejs/basic-styles";
import { FontFamilyPlugin, FontSizePlugin, TextAlignPlugin } from "@platejs/basic-styles/react";
import { CodeBlockPlugin, CodeLinePlugin } from "@platejs/code-block/react";
import { LinkPlugin } from "@platejs/link/react";
import { toggleList } from "@platejs/list";
import { ListPlugin } from "@platejs/list/react";
import { MarkdownPlugin, convertNodesDeserialize, convertNodesSerialize, remarkMdx } from "@platejs/markdown";
import { insertTable } from "@platejs/table";
import { TableCellHeaderPlugin, TableCellPlugin, TablePlugin, TableRowPlugin } from "@platejs/table/react";
import type { Value } from "platejs";
import { Plate, PlateContent, useEditorRef, useEditorSelector, usePlateEditor } from "platejs/react";
import { useImperativeHandle, useState, type ReactNode, type Ref } from "react";
import remarkGfm from "remark-gfm";

import { cx } from "@/utils/cx";

/**
 * Rich-text editor for the blog composer.
 *
 * Documents are stored as Markdown: the toolbar exposes the marks and blocks of a
 * word processor (font, size, bold/italic/underline, alignment, lists, quote,
 * inline code, link, divider, code block, table) and everything serialises back
 * to plain Markdown so excerpts, word counts and publishing keep working.
 */
export type RichTextHandle = {
    /** The current document as Markdown. */
    getMarkdown: () => string;
    /** Focus the writing surface (used after inserting from the toolbar). */
    focus: () => void;
};

const FONT_FAMILIES = [
    { label: "Default", value: "" },
    { label: "Georgia", value: "Georgia, 'Times New Roman', serif" },
    { label: "Garamond", value: "Garamond, 'Times New Roman', serif" },
    { label: "Helvetica", value: "Helvetica, Arial, sans-serif" },
    { label: "Arial", value: "Arial, Helvetica, sans-serif" },
    { label: "Verdana", value: "Verdana, Geneva, sans-serif" },
    { label: "Courier", value: "'Courier New', Courier, monospace" },
];

const FONT_SIZES = ["", "12px", "14px", "16px", "18px", "20px", "24px", "28px", "32px", "40px"];

const BLOCK_STYLES = [
    { label: "Body text", value: "p" },
    { label: "Title", value: "h1" },
    { label: "Heading", value: "h2" },
    { label: "Subheading", value: "h3" },
    { label: "Quote", value: "blockquote" },
];

const CONTROL_HEIGHT = 30;

const selectSx = {
    width: "100%",
    "& .MuiInputBase-root": { height: CONTROL_HEIGHT, fontSize: 13, borderRadius: 0 },
    "& .MuiSelect-select": { py: 0.5 },
    "& .MuiOutlinedInput-notchedOutline": { borderColor: "#e4e7ec" },
};

const ToolButton = ({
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
                width: 30,
                height: CONTROL_HEIGHT,
                borderRadius: 0,
                color: active ? "#ffffff" : "#475467",
                bgcolor: active ? "#1f2933" : "transparent",
                "&:hover": { bgcolor: active ? "#1f2933" : "#eceff2" },
            }}
        >
            {children}
        </IconButton>
    </Tooltip>
);

const Rule = () => <Box sx={{ width: "1px", height: 20, bgcolor: "#e4e7ec", mx: 0.75, flexShrink: 0 }} />;

/** Inline link editor — a small popover, the only way to set or clear a link. */
const LinkControl = ({ active }: { active: boolean }) => {
    const editor = useEditorRef();
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const [url, setUrl] = useState("");

    const open = (event: React.MouseEvent<HTMLElement>) => {
        const current = editor.api.node({ match: { type: editor.getType("a") } });
        setUrl((current?.[0] as { url?: string } | undefined)?.url ?? "");
        setAnchor(event.currentTarget);
    };

    const apply = () => {
        const href = url.trim();
        if (!href) {
            editor.tf.unsetNodes("url", { match: { type: editor.getType("a") } });
            setAnchor(null);
            return;
        }
        const normalised = /^(https?:|mailto:|#|\/)/i.test(href) ? href : `https://${href}`;
        editor.tf.insertNodes(
            {
                type: editor.getType("a"),
                url: normalised,
                children: [{ text: editor.api.string(editor.selection) || normalised }],
            },
            { select: true },
        );
        setAnchor(null);
    };

    return (
        <>
            <ToolButton label={active ? "Edit link" : "Insert link"} active={active} onClick={() => undefined}>
                <span onClick={open} style={{ display: "flex" }}>
                    <LinkIcon fontSize="small" />
                </span>
            </ToolButton>
            <Popover
                open={Boolean(anchor)}
                anchorEl={anchor}
                onClose={() => setAnchor(null)}
                anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
            >
                <Box sx={{ display: "flex", gap: 1, p: 1.5, alignItems: "center", width: 360 }}>
                    <TextField
                        autoFocus
                        size="small"
                        label="Link URL"
                        placeholder="https://example.com"
                        value={url}
                        onChange={(event) => setUrl(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === "Enter") {
                                event.preventDefault();
                                apply();
                            }
                        }}
                    />
                    <Button variant="contained" onClick={apply} sx={{ flexShrink: 0 }}>
                        Apply
                    </Button>
                </Box>
            </Popover>
        </>
    );
};

const Toolbar = () => {
    const editor = useEditorRef();

    // Re-render the bar whenever the marks or block under the cursor change.
    const state = useEditorSelector((editor) => {
        const marks = (editor.api.marks() ?? {}) as Record<string, unknown>;
        const block = editor.api.block()?.[0] as Record<string, unknown> | undefined;
        const inTable = Boolean(editor.api.above({ match: { type: editor.getType("table") } }));
        const inLink = Boolean(editor.api.above({ match: { type: editor.getType("a") } }));
        const inCode = Boolean(editor.api.above({ match: { type: editor.getType("code_block") } }));
        return {
            bold: Boolean(marks.bold),
            italic: Boolean(marks.italic),
            underline: Boolean(marks.underline),
            strike: Boolean(marks.strikethrough),
            code: Boolean(marks.code),
            highlight: Boolean(marks.highlight),
            type: (block?.type as string) ?? "p",
            align: (block?.align as string) ?? "start",
            fontFamily: (marks.fontFamily as string) ?? "",
            fontSize: (marks.fontSize as string) ?? "",
            inTable,
            inLink,
            inCode,
        };
    }, []);

    const toggleMark = (key: string) => editor.tf.toggleMark(key);
    const setMark = (key: string, value: string | undefined) => {
        if (!value) editor.tf.removeMark(key);
        else editor.tf.addMark(key, value);
        editor.tf.focus();
    };

    return (
        <Box sx={{ borderBottom: "1px solid #e4e7ec", bgcolor: "#f9fafb" }}>
            {/* Row 1 — block style, font, size, then the inline marks. */}
            <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 0.5, px: 1.5, pt: 1 }}>
                <TextField
                    select
                    size="small"
                    value={BLOCK_STYLES.some((style) => style.value === state.type) ? state.type : "p"}
                    onChange={(event) => {
                        editor.tf.setNodes({ type: event.target.value });
                        editor.tf.focus();
                    }}
                    aria-label="Block style"
                    sx={{ ...selectSx, width: 148 }}
                >
                    {BLOCK_STYLES.map((style) => (
                        <MenuItem key={style.value} value={style.value} sx={{ fontSize: 13 }}>
                            {style.label}
                        </MenuItem>
                    ))}
                </TextField>
                <TextField
                    select
                    size="small"
                    label="Font"
                    value={state.fontFamily}
                    onChange={(event) => setMark("fontFamily", event.target.value)}
                    aria-label="Font"
                    sx={{ ...selectSx, width: 132 }}
                >
                    {FONT_FAMILIES.map((font) => (
                        <MenuItem key={font.label} value={font.value} sx={{ fontSize: 13, fontFamily: font.value || undefined }}>
                            {font.label}
                        </MenuItem>
                    ))}
                </TextField>
                <TextField
                    select
                    size="small"
                    label="Size"
                    value={state.fontSize}
                    onChange={(event) => setMark("fontSize", event.target.value)}
                    aria-label="Font size"
                    sx={{ ...selectSx, width: 88 }}
                >
                    {FONT_SIZES.map((size) => (
                        <MenuItem key={size || "default"} value={size} sx={{ fontSize: 13 }}>
                            {size ? size.replace("px", "") : "Auto"}
                        </MenuItem>
                    ))}
                </TextField>

                <Rule />

                <ToolButton label="Bold" active={state.bold} onClick={() => toggleMark("bold")}>
                    <FormatBoldIcon fontSize="small" />
                </ToolButton>
                <ToolButton label="Italic" active={state.italic} onClick={() => toggleMark("italic")}>
                    <FormatItalicIcon fontSize="small" />
                </ToolButton>
                <ToolButton label="Underline" active={state.underline} onClick={() => toggleMark("underline")}>
                    <FormatUnderlinedIcon fontSize="small" />
                </ToolButton>
                <ToolButton label="Strikethrough" active={state.strike} onClick={() => toggleMark("strikethrough")}>
                    <FormatStrikethroughIcon fontSize="small" />
                </ToolButton>
                <ToolButton label="Inline code" active={state.code} onClick={() => toggleMark("code")}>
                    <CodeIcon fontSize="small" />
                </ToolButton>
                <ToolButton label="Highlight" active={state.highlight} onClick={() => toggleMark("highlight")}>
                    <span style={{ fontSize: 12, fontWeight: 700, lineHeight: 1 }}>HL</span>
                </ToolButton>
            </Box>

            {/* Row 2 — alignment, lists, quote, link, divider, code block, table. */}
            <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 0.5, px: 1.5, py: 1 }}>
                <ToolButton label="Align left" active={state.align === "left" || state.align === "start"} onClick={() => setAlign(editor, "left")}>
                    <FormatAlignLeftIcon fontSize="small" />
                </ToolButton>
                <ToolButton label="Align centre" active={state.align === "center"} onClick={() => setAlign(editor, "center")}>
                    <FormatAlignCenterIcon fontSize="small" />
                </ToolButton>
                <ToolButton label="Align right" active={state.align === "right"} onClick={() => setAlign(editor, "right")}>
                    <FormatAlignRightIcon fontSize="small" />
                </ToolButton>
                <ToolButton label="Justify" active={state.align === "justify"} onClick={() => setAlign(editor, "justify")}>
                    <FormatAlignJustifyIcon fontSize="small" />
                </ToolButton>

                <Rule />

                <ToolButton label="Bulleted list" onClick={() => toggleList(editor, { listStyleType: "disc" })}>
                    <FormatListBulletedIcon fontSize="small" />
                </ToolButton>
                <ToolButton label="Numbered list" onClick={() => toggleList(editor, { listStyleType: "decimal" })}>
                    <FormatListNumberedIcon fontSize="small" />
                </ToolButton>
                <ToolButton
                    label="Quote"
                    active={state.type === "blockquote"}
                    onClick={() => {
                        editor.tf.toggleBlock("blockquote");
                        editor.tf.focus();
                    }}
                >
                    <FormatQuoteIcon fontSize="small" />
                </ToolButton>

                <Rule />

                <LinkControl active={state.inLink} />
                <ToolButton
                    label="Divider"
                    onClick={() => {
                        editor.tf.insertNodes({ type: "hr", children: [{ text: "" }] });
                        editor.tf.focus();
                    }}
                >
                    <HorizontalRuleIcon fontSize="small" />
                </ToolButton>
                <ToolButton
                    label="Code block"
                    active={state.inCode}
                    onClick={() => {
                        editor.tf.toggleBlock("code_block");
                        editor.tf.focus();
                    }}
                >
                    <DataObjectIcon fontSize="small" />
                </ToolButton>
                <ToolButton
                    label="Table"
                    active={state.inTable}
                    onClick={() => {
                        insertTable(editor, { rowCount: 3, colCount: 3 });
                        editor.tf.focus();
                    }}
                >
                    <TableChartIcon fontSize="small" />
                </ToolButton>
            </Box>
        </Box>
    );
};

/**
 * Alignment has no Markdown syntax, so an aligned paragraph is written as
 * `<p align="center">…</p>`: it stays readable Markdown, survives a reload and
 * is ignored by clients that only render plain text.
 */
const ALIGNED_BLOCK = /^(p|h1|h2|h3|blockquote)$/;

const alignmentRules = {
    p: {
        serialize: (node: { children: unknown[]; align?: string }, options: never) =>
            node.align && !["start", "left"].includes(node.align)
                ? {
                      type: "mdxJsxFlowElement",
                      name: "p",
                      attributes: [{ type: "mdxJsxAttribute", name: "align", value: node.align }],
                      children: [{ type: "paragraph", children: convertNodesSerialize(node.children as never, options) }],
                  }
                : { type: "paragraph", children: convertNodesSerialize(node.children as never, options) },
        deserialize: (node: never, deco: never, options: never) => {
            const element = node as unknown as {
                attributes?: { name: string; value?: string }[];
                children: { type: string; value?: string; children?: unknown[] }[];
            };
            const align = element.attributes?.find((attribute) => attribute.name === "align")?.value;
            const inline = element.children.every((child) => child.type === "paragraph" || child.type === "text");
            const children = inline
                ? element.children.flatMap((child) =>
                      child.type === "text" ? [{ text: child.value ?? "" }] : convertNodesDeserialize(child.children as never, deco, options),
                  )
                : convertNodesDeserialize(element.children as never, deco, options);
            return { type: "p", children, ...(align ? { align } : {}) };
        },
    },
};

const markdown = MarkdownPlugin.configure({
    options: {
        // GFM is what makes tables, strikethrough and task lists parse from
        // Markdown; remarkMdx is what lets the serializer write styled marks.
        remarkPlugins: [remarkGfm, remarkMdx],
        rules: alignmentRules as never,
    } as never,
});

const plugins = [
    BasicBlocksPlugin,
    BoldPlugin,
    ItalicPlugin,
    UnderlinePlugin,
    StrikethroughPlugin,
    CodePlugin,
    HighlightPlugin,
    HorizontalRulePlugin,
    ListPlugin,
    LinkPlugin,
    CodeBlockPlugin,
    CodeLinePlugin,
    TextAlignPlugin,
    FontFamilyPlugin,
    FontSizePlugin,
    TablePlugin,
    TableRowPlugin,
    TableCellPlugin,
    TableCellHeaderPlugin,
    markdown,
];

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
            plugins,
            value: (editor) => editor.getApi(MarkdownPlugin).markdown.deserialize(value || "") as Value,
        },
        [],
    );

    useImperativeHandle(
        ref,
        () => ({
            getMarkdown: () => editor.getApi(MarkdownPlugin).markdown.serialize(),
            focus: () => editor.tf.focus(),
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
            <div className="border border-[#e4e7ec] bg-white">
                {readOnly ? null : <Toolbar />}
                <PlateContent
                    id={id}
                    aria-label="Post content"
                    placeholder={placeholder}
                    className={cx(
                        "plate-content min-h-[480px] w-full px-6 py-5 text-[15px] leading-7 text-[#1f2933] outline-none",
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
