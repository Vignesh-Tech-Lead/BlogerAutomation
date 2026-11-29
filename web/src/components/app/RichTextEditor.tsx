import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Divider from "@mui/material/Divider";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Popover from "@mui/material/Popover";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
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
import ImageIcon from "@mui/icons-material/Image";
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
import {
    deleteColumn,
    deleteRow,
    deleteTable,
    insertTable,
    insertTableColumn,
    insertTableRow,
    mergeTableCells,
    splitTableCell,
} from "@platejs/table";
import { TableCellHeaderPlugin, TableCellPlugin, TablePlugin, TableProvider, TableRowPlugin, useTableElement } from "@platejs/table/react";
import type { Value } from "platejs";
import { Plate, PlateContent, PlateElement, createPlatePlugin, useEditorRef, useEditorSelector, useElement, usePlateEditor, useSelected } from "platejs/react";
import { useEffect, useImperativeHandle, useState, type ReactNode, type Ref } from "react";
import remarkGfm from "remark-gfm";

import { ImageDialog } from "@/components/app/ImageDialog";
import { api, type StoredImage } from "@/lib/api";
import { FONTS, loadDefaultFonts, loadFont } from "@/lib/fonts";
import { toast } from "sonner";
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
    const images = useImageInserter(editor);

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
                    onChange={(event) => {
                        // Fetch the face as soon as it is chosen, so the menu and
                        // the text agree instead of silently falling back.
                        loadFont(FONTS.find((font) => font.value === event.target.value));
                        setMark("fontFamily", event.target.value);
                    }}
                    slotProps={{ select: { onOpen: () => FONTS.forEach(loadFont) } }}
                    aria-label="Font"
                    sx={{ ...selectSx, width: 156 }}
                >
                    {FONTS.map((font) => (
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
                <TablePicker
                    onPick={(rows, cols) => {
                        insertTable(editor, { rowCount: rows, colCount: cols });
                        editor.tf.focus();
                    }}
                />
                <ImageControl onInserted={(image) => images.insert(image)} />
            </Box>
        </Box>
    );
};


/* ------------------------------------------------------------------ *
 *  Images
 * ------------------------------------------------------------------ *
 *  Markdown has no image block of its own — `![alt](url)` is a paragraph that
 *  holds one inline node. Plate's bundled media package is not installed, so the
 *  node type is declared here and named exactly as @platejs/markdown names it,
 *  `img` (its KEYS.img), with the alt text in `caption` — the shape its
 *  deserializer produces. That is what makes `![alt](url)` round-trip without a
 *  bespoke rule; this section only adds the editing experience around it.
 *
 *  What it adds: the picture renders in the document (not as punctuation),
 *  clicking it selects it, and the alt text shows as a caption. The three ways to
 *  get one in — toolbar, drop, paste — all funnel through `insertImage`, so they
 *  behave identically.
 * ------------------------------------------------------------------ */

/** Minimal declaration of the editor's own `img` element. */
type ImageElementNode = { type?: string; url?: string; alt?: string; caption?: string; children?: { text: string }[] };

const imageUrlOf = (element: unknown) => {
    const value = element as { url?: string; src?: string } | undefined;
    return value?.url ?? value?.src ?? "";
};

const altOf = (element: unknown) => {
    const value = element as { alt?: string; caption?: { text?: string }[] | string } | undefined;
    if (typeof value?.caption === "string" && value.caption) return value.caption;
    if (Array.isArray(value?.caption)) return value.caption.map((child) => child.text ?? "").join("");
    return value?.alt ?? "";
};

/** Renders one image with its caption, sized to the column and never overflowing. */
const ImageElement = ({ children, ...props }: React.ComponentProps<typeof PlateElement>) => {
    const element = useElement() as unknown as ImageElementNode;
    const selected = useSelected();
    const editor = useEditorRef();
    const url = imageUrlOf(element);
    const alt = altOf(element);

    return (
        <PlateElement
            {...props}
            className={cx("my-4", selected ? "outline outline-2 outline-offset-4 outline-[#98a2b3]" : "")}
        >
            <Box
                component="img"
                src={url}
                alt={alt}
                contentEditable={false}
                onClick={() => {
                    const path = editor.api.findPath(element as never);
                    if (path) editor.tf.select(path);
                }}
                sx={{
                    display: "block",
                    maxWidth: "100%",
                    height: "auto",
                    mx: "auto",
                    border: "1px solid #e4e7ec",
                    bgcolor: "#f9fafb",
                    cursor: "pointer",
                }}
            />
            {alt ? (
                <Box
                    component="span"
                    contentEditable={false}
                    sx={{ display: "block", mt: 0.75, textAlign: "center", fontSize: 12.5, color: "#667085" }}
                >
                    {alt}
                </Box>
            ) : null}
            {/* A void node still has to carry its text child for Slate. */}
            <span style={{ display: "none" }}>{children}</span>
        </PlateElement>
    );
};

/** The `image` node and its Markdown mapping, as a plugin for the editor. */
const ImagePlugin = createPlatePlugin({
    key: "img",
    node: { isElement: true, isVoid: true, isInline: true },
}).withComponent(ImageElement);

/** The two transforms an image insert needs — all this helper asks of an editor. */
type ImageEditor = {
    tf: { insertNodes: (nodes: never, options?: { select?: boolean }) => void; focus: () => void };
};

/** Put an image at the caret (or on its own line, when there is no room). */
const insertImage = (instance: unknown, image: StoredImage) => {
    const editor = instance as ImageEditor;
    const node = {
        type: "img",
        url: image.url,
        alt: image.alt ?? "",
        // The alt text doubles as the caption under the picture.
        ...(image.alt ? { caption: [{ text: image.alt }] } : {}),
        children: [{ text: "" }],
    };
    editor.tf.insertNodes(node as never, { select: true });
    editor.tf.insertNodes({ type: "p", children: [{ text: "" }] } as never);
    editor.tf.focus();
};

/**
 * Toolbar control for images. It opens the dialog, which is where a file is
 * chosen or an address pasted — the same dialog the drop and paste handlers use.
 */
const ImageControl = ({ onInserted }: { onInserted: (image: StoredImage) => void }) => {
    const [open, setOpen] = useState(false);
    return (
        <>
            <ToolButton label="Insert image" onClick={() => setOpen(true)}>
                <ImageIcon fontSize="small" />
            </ToolButton>
            <ImageDialog
                open={open}
                onClose={() => setOpen(false)}
                onInsert={onInserted}
                onUpload={async (file) => {
                    // The dialog previews and captions; the bytes take the same road
                    // as a dropped file — one upload endpoint, one set of limits.
                    return (await api.uploadFile(file)).image;
                }}
            />
        </>
    );
};

/**
 * One upload at a time, in order, for a drop of several files: each insert lands
 * after the previous one instead of racing for the same caret.
 */
const useImageInserter = (editor: unknown) => {
    const [busy, setBusy] = useState(false);

    const insert = async (image: StoredImage) => {
        insertImage(editor, image);
    };


    const uploadFiles = async (files: File[]) => {
        const images = files.filter((file) => file.type.startsWith("image/"));
        if (!images.length) return false;
        setBusy(true);
        try {
            for (const file of images) {
                const { image } = await api.uploadFile(file);
                insertImage(editor, image);
            }
            return true;
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "The image could not be added.");
            return true;
        } finally {
            setBusy(false);
        }
    };

    return { busy, insert, uploadFiles };
};

/* ------------------------------------------------------------------ *
 *  Tables
 * ------------------------------------------------------------------ *
 *  Plate ships the table model but no markup, so a table would otherwise render
 *  as unstyled divs — no borders, no header row, nothing that looks like a
 *  document table. These components render a real <table> with a <tbody>, bordered
 *  cells and a header row, and a thin menu follows the caret for row/column edits.
 * ------------------------------------------------------------------ */

/**
 * PlateElement whose attributes land on the element named by `as` (table, tr,
 * td…). The bundled component only annotates a div, which is why a table used to
 * render as a stack of divs with no borders.
 */
type TableTag = "table" | "tr" | "td" | "th";

/** Props of PlateElement, with the HTML element it should render as. */
type ElementAsProps = Omit<React.ComponentProps<typeof PlateElement>, "as"> & { as: TableTag };

const PlateElementAs = (props: ElementAsProps) => {
    const Element = PlateElement as unknown as (input: ElementAsProps) => React.ReactElement;
    return <Element {...props} />;
};

const TableElement = (props: React.ComponentProps<typeof PlateElement>) => (
    <TableProvider>
        <TableRoot {...props} />
    </TableProvider>
);

const TableRoot = (props: React.ComponentProps<typeof PlateElement>) => {
    const { props: tableProps } = useTableElement();
    const { children, ...elementProps } = props;
    // Slate needs the table node to own its row nodes, but a document table needs the
    // browser's own table body: wrap the rows so <tr> never sits directly under <table>.
    const rows = Array.isArray(children) ? children : [children];
    return (
        <div className="my-5 w-full overflow-x-auto" {...tableProps}>
            <PlateElementAs {...elementProps} as="table" className="w-full border-collapse text-[15px]">
                <tbody>{rows}</tbody>
            </PlateElementAs>
        </div>
    );
};

const TableRowElement = (props: React.ComponentProps<typeof PlateElement>) => <PlateElementAs {...props} as="tr" />;

const TableCellElement = (props: React.ComponentProps<typeof PlateElement>) => {
    const element = useElement() as { type?: string; align?: string; colSpan?: number; rowSpan?: number };
    const selected = useSelected();
    const isHeader = element.type === "th";
    return (
        <PlateElementAs
            {...props}
            as={isHeader ? "th" : "td"}
            attributes={{
                ...(props.attributes as Record<string, unknown>),
                colSpan: element.colSpan ?? 1,
                rowSpan: element.rowSpan ?? 1,
                ...(element.align ? { style: { textAlign: element.align } } : {}),
            } as never}
            className={cx(
                "border border-[#e4e7ec] px-3 py-2 align-top [&_p]:my-0",
                isHeader ? "bg-[#f9fafb] font-semibold" : "",
                selected ? "bg-[#eceff2]" : "",
            )}
        />
    );
};

/**
 * Table picker: a grid of squares, like a word processor. Clicking one inserts a
 * table of that size, so nobody has to know any markup.
 */
const TablePicker = ({ onPick }: { onPick: (rows: number, cols: number) => void }) => {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const [hover, setHover] = useState({ rows: 0, cols: 0 });
    const size = 8;

    return (
        <>
            <ToolButton label="Insert table" active={Boolean(anchor)} onClick={() => undefined}>
                <span
                    onClick={(event) => {
                        setHover({ rows: 0, cols: 0 });
                        setAnchor(event.currentTarget as HTMLElement);
                    }}
                    style={{ display: "flex" }}
                >
                    <TableChartIcon fontSize="small" />
                </span>
            </ToolButton>
            <Popover
                open={Boolean(anchor)}
                anchorEl={anchor}
                onClose={() => setAnchor(null)}
                anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
            >
                <Box sx={{ p: 1.5 }}>
                    <Typography variant="caption" sx={{ color: "#667085", display: "block", mb: 1 }}>
                        {hover.rows ? `${hover.rows} × ${hover.cols}` : "Drag to choose a size"}
                    </Typography>
                    <Box
                        sx={{ display: "grid", gridTemplateColumns: `repeat(${size}, 18px)`, gap: "2px" }}
                        onMouseLeave={() => setHover({ rows: 0, cols: 0 })}
                    >
                        {Array.from({ length: size * size }).map((_, index) => {
                            const row = Math.floor(index / size) + 1;
                            const col = (index % size) + 1;
                            const on = row <= hover.rows && col <= hover.cols;
                            return (
                                <Box
                                    key={index}
                                    component="button"
                                    type="button"
                                    aria-label={`${row} by ${col}`}
                                    onMouseEnter={() => setHover({ rows: row, cols: col })}
                                    onClick={() => {
                                        onPick(row, col);
                                        setAnchor(null);
                                    }}
                                    sx={{
                                        width: 18,
                                        height: 18,
                                        p: 0,
                                        cursor: "pointer",
                                        border: "1px solid",
                                        borderColor: on ? "#1f2933" : "#d0d5dd",
                                        bgcolor: on ? "#1f2933" : "#fff",
                                    }}
                                />
                            );
                        })}
                    </Box>
                </Box>
            </Popover>
        </>
    );
};

/**
 * The table controls, shown while the caret is inside a table.
 *
 * A table is edited like a document table: add or remove a row or column, merge
 * the cells you have selected, split a merged cell, or delete the table. Adding a
 * row or a column also puts the caret in the new cell, so the next thing typed
 * lands where the person is looking.
 */
const TableMenu = () => {
    const editor = useEditorRef();
    const inTable = useEditorSelector(
        (editor) => Boolean(editor.api.above({ match: { type: editor.getType("table") } })),
        [],
    );
    const selection = useEditorSelector((editor) => {
        const cells = editor.api.above({ match: { type: editor.getType("td") || editor.getType("th") } });
        return Boolean(cells);
    }, []);
    if (!inTable) return null;

    const run = (action: () => void) => {
        action();
        editor.tf.focus();
    };

    return (
        <Box
            sx={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: 0.5,
                borderTop: "1px solid #e4e7ec",
                bgcolor: "#f9fafb",
                px: 1.5,
                py: 0.75,
            }}
        >
            <Typography variant="caption" sx={{ color: "#667085", mr: 1 }}>
                Table
            </Typography>
            <Button size="small" onClick={() => run(() => insertTableRow(editor))} sx={{ textTransform: "none" }}>
                Add row
            </Button>
            <Button size="small" onClick={() => run(() => insertTableColumn(editor))} sx={{ textTransform: "none" }}>
                Add column
            </Button>
            <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
            <Button size="small" onClick={() => run(() => deleteRow(editor))} sx={{ textTransform: "none", color: "#475467" }}>
                Remove row
            </Button>
            <Button size="small" onClick={() => run(() => deleteColumn(editor))} sx={{ textTransform: "none", color: "#475467" }}>
                Remove column
            </Button>
            <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
            <Button
                size="small"
                disabled={!selection}
                onClick={() => run(() => mergeTableCells(editor))}
                sx={{ textTransform: "none", color: "#475467" }}
            >
                Merge cells
            </Button>
            <Button size="small" onClick={() => run(() => splitTableCell(editor))} sx={{ textTransform: "none", color: "#475467" }}>
                Split cell
            </Button>
            <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
            <Button size="small" onClick={() => run(() => deleteTable(editor))} sx={{ textTransform: "none", color: "#b42318" }}>
                Delete table
            </Button>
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
    ImagePlugin,
    ListPlugin,
    LinkPlugin,
    CodeBlockPlugin,
    CodeLinePlugin,
    TextAlignPlugin,
    FontFamilyPlugin,
    FontSizePlugin,
    TablePlugin.configure({ render: { node: TableElement } }),
    TableRowPlugin.configure({ render: { node: TableRowElement } }),
    TableCellPlugin.configure({ render: { node: TableCellElement } }),
    TableCellHeaderPlugin.configure({ render: { node: TableCellElement } }),
    markdown,
];

/**
 * The writing surface.
 *
 * Documents are edited visually: no Markdown, no tags, no syntax. A toolbar
 * control switches to the Markdown source when someone actually wants it
 * (an imported table, a fenced block), and switching back re-renders it.
 *
 * The editor is only mounted once the document has been read, because Plate
 * builds its value when it is created: mounting it empty and filling the
 * `value` prop afterwards leaves a blank, unwritable document — which is why a
 * saved draft could not be edited again.
 */
const EditorSurface = ({
    id,
    value,
    onChange,
    placeholder,
    readOnly,
    handleRef,
}: {
    id?: string;
    value: string;
    onChange: (markdown: string) => void;
    placeholder: string;
    readOnly: boolean;
    handleRef?: Ref<RichTextHandle>;
}) => {
    const editor = usePlateEditor(
        {
            plugins,
            value: (editor) => editor.getApi(MarkdownPlugin).markdown.deserialize(value || "") as Value,
        },
        // One editor per document: `value` here is the text at mount, and later
        // edits come back through onChange, so it must not remount per keystroke.
        [],
    );

    useImperativeHandle(
        handleRef,
        () => ({
            getMarkdown: () => editor.getApi(MarkdownPlugin).markdown.serialize(),
            focus: () => editor.tf.focus(),
        }),
        [editor],
    );

    const images = useImageInserter(editor);
    const [dragging, setDragging] = useState(false);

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
                <div
                    className="relative"
                    onDragOver={(event) => {
                        if (readOnly || !event.dataTransfer.types.includes("Files")) return;
                        event.preventDefault();
                        setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(event) => {
                        if (readOnly) return;
                        const files = Array.from(event.dataTransfer.files ?? []);
                        if (!files.some((file) => file.type.startsWith("image/"))) return;
                        event.preventDefault();
                        setDragging(false);
                        void images.uploadFiles(files);
                    }}
                >
                    <PlateContent
                        id={id}
                        aria-label="Post content"
                        placeholder={placeholder}
                        onPaste={(event: React.ClipboardEvent) => {
                            if (readOnly) return;
                            const files = Array.from(event.clipboardData?.files ?? []);
                            if (!files.some((file) => file.type.startsWith("image/"))) return;
                            event.preventDefault();
                            void images.uploadFiles(files);
                        }}
                        className={cx(
                            "plate-content min-h-[480px] w-full px-6 py-5 text-[15px] leading-7 text-[#1f2933] outline-none",
                            "data-[placeholder]:before:text-[#98a3b3]",
                        )}
                    />
                    {dragging && !readOnly ? (
                        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-[#f9fafb]/90 text-sm font-semibold text-[#475467]">
                            Drop the image to upload it
                        </div>
                    ) : null}
                </div>
                {readOnly ? null : <TableMenu />}
            </div>
        </Plate>
    );
};

/** The Markdown source, for the rare edit the toolbar cannot express. */
const SourceView = ({ value, onChange }: { value: string; onChange: (markdown: string) => void }) => (
    <Box sx={{ border: "1px solid #e4e7ec", bgcolor: "#fff" }}>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", px: 1.5, py: 0.75, borderBottom: "1px solid #e4e7ec", bgcolor: "#f9fafb" }}>
            <Typography variant="caption" sx={{ color: "#667085" }}>
                Markdown source — edits appear in the visual editor when you switch back.
            </Typography>
        </Box>
        <Box
            component="textarea"
            aria-label="Post content in Markdown"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            spellCheck={false}
            sx={{
                display: "block",
                width: "100%",
                minHeight: 480,
                border: 0,
                outline: "none",
                resize: "vertical",
                p: 2.5,
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                fontSize: 13,
                lineHeight: 1.7,
                color: "#1f2933",
                bgcolor: "#fff",
            }}
        />
    </Box>
);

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
    const [wantsSource, setWantsSource] = useState(false);
    // The document the visual editor was created from. Changing it means a
    // different document, which needs a new editor (Plate builds its value once,
    // when it mounts), so `generation` remounts it.
    const [mounted, setMounted] = useState<string | null>(null);
    const [generation, setGeneration] = useState(0);

    useEffect(() => {
        loadDefaultFonts();
    }, []);

    // A document that arrives after mount (the usual path: the post is fetched,
    // then rendered) is adopted once; edits afterwards flow through onChange.
    useEffect(() => {
        if (mounted === null && !wantsSource) setMounted(value);
    }, [mounted, value, wantsSource]);

    if (readOnly) {
        return (
            <EditorSurface
                id={id}
                value={value}
                onChange={() => undefined}
                placeholder=""
                readOnly
                handleRef={ref}
            />
        );
    }

    return (
        <Box>
            <Box sx={{ display: "flex", justifyContent: "flex-end", mb: 0.75 }}>
                <Button
                    size="small"
                    onClick={() => {
                        // Coming back from the source view: adopt what was typed
                        // there by rebuilding the visual document.
                        if (wantsSource) {
                            setMounted(value);
                            setGeneration((current) => current + 1);
                        }
                        setWantsSource((current) => !current);
                    }}
                    sx={{ textTransform: "none", fontWeight: 600, color: "#475467" }}
                >
                    {wantsSource ? "Visual editor" : "Markdown"}
                </Button>
            </Box>
            {wantsSource ? (
                <SourceView value={value} onChange={onChange} />
            ) : mounted === null ? (
                <Box sx={{ border: "1px solid #e4e7ec", bgcolor: "#fff", minHeight: 480 }} />
            ) : (
                <EditorSurface
                    key={generation}
                    id={id}
                    value={mounted}
                    onChange={onChange}
                    placeholder={placeholder}
                    readOnly={false}
                    handleRef={ref}
                />
            )}
        </Box>
    );
};

/** Read-only renderer for stored Markdown, used where a post is previewed. */
export const RichTextViewer = ({ value }: { value: string }) => (
    <RichTextEditor value={value} onChange={() => undefined} readOnly placeholder="" />
);
