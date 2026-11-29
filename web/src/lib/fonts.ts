/**
 * Fonts for the document editor.
 *
 * The toolbar offers the same families a document editor does. They are loaded
 * from Google Fonts on demand, so a post that uses Georgia in a selector shows
 * the real face in the editor instead of falling back to the browser default.
 * Only the families a user actually picks are fetched — the editor loads the
 * default set, and any other choice triggers its own stylesheet.
 */

export type FontChoice = {
    label: string;
    /** CSS font-family value stored on the node. */
    value: string;
    /** Google Fonts family name, when the font is available there. */
    google?: string;
    /** Weights to fetch; headings need the bold face. */
    weights?: string;
};

/** Document-editor set: serif for prose, sans for UI, mono for code. */
export const FONTS: FontChoice[] = [
    { label: "Default", value: "" },
    { label: "Inter", value: "'Inter', Helvetica, Arial, sans-serif", google: "Inter", weights: "400;500;600;700" },
    { label: "Roboto", value: "'Roboto', Helvetica, Arial, sans-serif", google: "Roboto", weights: "400;500;700" },
    { label: "Open Sans", value: "'Open Sans', Helvetica, Arial, sans-serif", google: "Open+Sans", weights: "400;600;700" },
    { label: "Lato", value: "'Lato', Helvetica, Arial, sans-serif", google: "Lato", weights: "400;700" },
    { label: "Source Sans 3", value: "'Source Sans 3', Helvetica, Arial, sans-serif", google: "Source+Sans+3", weights: "400;600;700" },
    { label: "Merriweather", value: "'Merriweather', Georgia, serif", google: "Merriweather", weights: "400;700" },
    { label: "Lora", value: "'Lora', Georgia, serif", google: "Lora", weights: "400;600;700" },
    { label: "Playfair Display", value: "'Playfair Display', Georgia, serif", google: "Playfair+Display", weights: "400;600;700" },
    { label: "Georgia", value: "Georgia, 'Times New Roman', serif" },
    { label: "Garamond", value: "Garamond, 'Times New Roman', serif" },
    { label: "Times New Roman", value: "'Times New Roman', Times, serif" },
    { label: "Arial", value: "Arial, Helvetica, sans-serif" },
    { label: "Helvetica", value: "Helvetica, Arial, sans-serif" },
    { label: "Verdana", value: "Verdana, Geneva, sans-serif" },
    { label: "Courier New", value: "'Courier New', Courier, monospace" },
    { label: "JetBrains Mono", value: "'JetBrains Mono', ui-monospace, monospace", google: "JetBrains+Mono", weights: "400;600" },
];

const loaded = new Set<string>();

/** Inject a Google Fonts stylesheet once per family. */
export function loadFont(font: FontChoice | undefined) {
    if (!font?.google || loaded.has(font.google)) return;
    loaded.add(font.google);
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = `https://fonts.googleapis.com/css2?family=${font.google}:wght@${font.weights ?? "400;700"}&display=swap`;
    document.head.appendChild(link);
}

/** Load the families the editor starts with, so the menu is not a lie. */
export const loadDefaultFonts = () => {
    ["Inter", "Merriweather", "JetBrains+Mono"].forEach((name) =>
        loadFont(FONTS.find((font) => font.google === name)),
    );
};
