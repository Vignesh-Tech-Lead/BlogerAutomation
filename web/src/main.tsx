import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

import "@/styles/globals.css";
import { App, AppRoutes } from "@/App";
import { MuiProvider } from "@/theme/MuiProvider";

createRoot(document.getElementById("root")!).render(
    <StrictMode>
        <MuiProvider>
            <BrowserRouter>
                <App>
                    <AppRoutes />
                </App>
            </BrowserRouter>
        </MuiProvider>
    </StrictMode>,
);
