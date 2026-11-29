import { createTheme } from "@mui/material/styles";

/**
 * BlogFlow theme — flat, letter-based, no gradients or decorative shadows.
 *
 * Colours are the palette the app already used (brand violet, grey scale, status
 * colours), so the MUI migration keeps the visual identity while changing the
 * component library.
 */
/**
 * Classic ink: one dark neutral carries every primary action, focus ring and
 * active marker. No violet, pink or orange accents anywhere in the UI.
 */
const brand = {
    main: "#1f2933",
    dark: "#131a20",
    light: "#eef0f2",
    contrastText: "#ffffff",
};

export const theme = createTheme({
    cssVariables: { cssVarPrefix: "bf" },
    palette: {
        mode: "light",
        primary: brand,
        secondary: { main: "#475467", contrastText: "#ffffff" },
        error: { main: "#d92d20" },
        warning: { main: "#7f1d1d" },
        success: { main: "#1f2933" },
        info: { main: "#1f2933" },
        background: { default: "#f4f5f7", paper: "#ffffff" },
        text: { primary: "#101828", secondary: "#475467", disabled: "#98a2b3" },
        divider: "#e4e7ec",
    },
    shape: { borderRadius: 8 },
    typography: {
        fontFamily: 'var(--font-inter, "Inter"), -apple-system, "Segoe UI", Roboto, Arial, sans-serif',
        button: { textTransform: "none", fontWeight: 600 },
        h1: { fontSize: "1.75rem", fontWeight: 600, letterSpacing: "-0.02em" },
        h2: { fontSize: "1.375rem", fontWeight: 600, letterSpacing: "-0.01em" },
        h3: { fontSize: "1.125rem", fontWeight: 600 },
        h4: { fontSize: "1rem", fontWeight: 600 },
        body2: { fontSize: "0.875rem" },
        caption: { fontSize: "0.75rem" },
    },
    components: {
        MuiCssBaseline: {
            styleOverrides: {
                body: { backgroundColor: "#f4f5f7" },
            },
        },
        MuiButton: {
            defaultProps: { disableElevation: true, disableRipple: false },
            styleOverrides: {
                root: { boxShadow: "none", borderRadius: 0 },
                sizeSmall: { minHeight: 34 },
                sizeMedium: { minHeight: 40 },
                sizeLarge: { minHeight: 44 },
            },
        },
        MuiPaper: {
            defaultProps: { elevation: 0 },
            styleOverrides: { root: { backgroundImage: "none", borderRadius: 0, boxShadow: "none" } },
        },
        MuiCard: {
            defaultProps: { elevation: 0, variant: "outlined" },
            styleOverrides: {
                root: { borderColor: "#e4e7ec", backgroundImage: "none", boxShadow: "none" },
            },
        },
        MuiAppBar: {
            defaultProps: { elevation: 0, color: "inherit" },
            styleOverrides: {
                root: { backgroundImage: "none", boxShadow: "none", borderBottom: "1px solid #e4e7ec" },
            },
        },
        MuiTextField: { defaultProps: { size: "small", fullWidth: true } },
        MuiOutlinedInput: { styleOverrides: { root: { backgroundColor: "#ffffff", borderRadius: 0 } } },
        MuiDialog: { styleOverrides: { paper: { border: "1px solid #e4e7ec", backgroundImage: "none" } } },
        MuiTableCell: { styleOverrides: { root: { borderColor: "#e4e7ec" }, head: { fontWeight: 600, color: "#475467" } } },
        MuiChip: { styleOverrides: { root: { borderRadius: 0, fontWeight: 500 } } },
        MuiTooltip: { defaultProps: { arrow: true } },
        MuiTab: { styleOverrides: { root: { textTransform: "none", fontWeight: 600, minHeight: 42 } } },
    },
});
