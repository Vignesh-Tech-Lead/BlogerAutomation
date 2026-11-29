import CssBaseline from "@mui/material/CssBaseline";
import { ThemeProvider } from "@mui/material/styles";
import { type ReactNode } from "react";

import { theme } from "@/theme/mui";

/**
 * MUI is the design system for the app: all interactive UI (buttons, fields,
 * dialogs, tables, navigation) comes from @mui/material. Tailwind remains only for
 * page layout utilities, so the two never fight over a component's appearance.
 */
export const MuiProvider = ({ children }: { children: ReactNode }) => (
    <ThemeProvider theme={theme}>
        <CssBaseline enableColorScheme={false} />
        {children}
    </ThemeProvider>
);
