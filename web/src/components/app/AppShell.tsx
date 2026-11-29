import AppBar from "@mui/material/AppBar";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Toolbar from "@mui/material/Toolbar";
import Typography from "@mui/material/Typography";
import AddIcon from "@mui/icons-material/Add";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import LogoutIcon from "@mui/icons-material/Logout";
import MenuIcon from "@mui/icons-material/Menu";
import PersonIcon from "@mui/icons-material/Person";
import SearchIcon from "@mui/icons-material/Search";
import SettingsIcon from "@mui/icons-material/Settings";
import { useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";

import { BrandWordmark } from "@/components/app/Brand";
import { useAuth } from "@/lib/auth";
import { NewPostModal } from "@/pages/app/NewPostModal";

const NAV = [
    { to: "/dashboard", label: "Dashboard" },
    { to: "/blogs", label: "Blogs" },
    { to: "/my-blogs", label: "My Blogs" },
    { to: "/linked-applications", label: "Linked Applications" },
    { to: "/settings", label: "Settings" },
];

const initialsOf = (name: string) =>
    name
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase())
        .join("");

export const AppShell = () => {
    const { user, logout } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
    const [mobileOpen, setMobileOpen] = useState(false);
    const [newPostOpen, setNewPostOpen] = useState(false);
    const [search, setSearch] = useState("");

    const active = NAV.find((item) => location.pathname.startsWith(item.to));

    const runSearch = () => {
        navigate(`/blogs?search=${encodeURIComponent(search.trim())}`);
    };

    return (
        <Box sx={{ minHeight: "100dvh", display: "flex", flexDirection: "column", bgcolor: "background.default" }}>
            {/* ---- Header: wordmark + actions only ---- */}
            <AppBar position="sticky" sx={{ bgcolor: "background.paper", color: "text.primary" }}>
                <Container maxWidth="xl" disableGutters>
                    <Toolbar sx={{ gap: 2, minHeight: { xs: 56, sm: 64 } }}>
                        <Box
                            component="button"
                            type="button"
                            onClick={() => navigate("/dashboard")}
                            sx={{ bgcolor: "transparent", border: 0, cursor: "pointer", p: 0, display: "flex", alignItems: "center" }}
                        >
                            <BrandWordmark className="text-[19px] sm:text-[21px]" />
                        </Box>

                        <Box sx={{ ml: "auto", display: "flex", alignItems: "center", gap: 1 }}>
                            <TextField
                                placeholder="Search posts"
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                                onKeyDown={(event) => {
                                    if (event.key === "Enter") runSearch();
                                }}
                                sx={{ display: { xs: "none", md: "block" }, width: { md: 200, lg: 250 } }}
                                slotProps={{
                                    input: {
                                        startAdornment: (
                                            <InputAdornment position="start">
                                                <SearchIcon fontSize="small" />
                                            </InputAdornment>
                                        ),
                                    },
                                }}
                            />

                            <Button
                                variant="contained"
                                size="small"
                                startIcon={<AddIcon />}
                                onClick={() => setNewPostOpen(true)}
                                sx={{ display: { xs: "none", sm: "inline-flex" } }}
                            >
                                New post
                            </Button>

                            <IconButton
                                onClick={(event) => setMenuAnchor(event.currentTarget)}
                                size="small"
                                aria-label="Account menu"
                                sx={{ gap: 0.5, borderRadius: 2, border: "1px solid", borderColor: "divider", px: 0.5, pr: 1 }}
                            >
                                <Avatar sx={{ width: 30, height: 30, bgcolor: "primary.main", fontSize: 13, fontWeight: 600 }}>
                                    {initialsOf(user?.name || "BF")}
                                </Avatar>
                                <ExpandMoreIcon fontSize="small" sx={{ color: "text.disabled" }} />
                            </IconButton>

                            <Menu
                                anchorEl={menuAnchor}
                                open={Boolean(menuAnchor)}
                                onClose={() => setMenuAnchor(null)}
                                anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
                                transformOrigin={{ vertical: "top", horizontal: "right" }}
                                slotProps={{ paper: { sx: { width: 240, mt: 1 } } }}
                            >
                                <Box sx={{ px: 2, py: 1 }}>
                                    <Typography variant="subtitle2" noWrap>
                                        {user?.name}
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary" noWrap sx={{ display: "block" }}>
                                        {user?.email}
                                    </Typography>
                                </Box>
                                <Divider />
                                <MenuItem
                                    onClick={() => {
                                        setMenuAnchor(null);
                                        navigate("/settings?tab=account");
                                    }}
                                >
                                    <ListItemIcon>
                                        <PersonIcon fontSize="small" />
                                    </ListItemIcon>
                                    <ListItemText>Account settings</ListItemText>
                                </MenuItem>
                                <MenuItem
                                    onClick={() => {
                                        setMenuAnchor(null);
                                        navigate("/settings?tab=password");
                                    }}
                                >
                                    <ListItemIcon>
                                        <SettingsIcon fontSize="small" />
                                    </ListItemIcon>
                                    <ListItemText>Password policy</ListItemText>
                                </MenuItem>
                                <Divider />
                                <MenuItem
                                    onClick={async () => {
                                        setMenuAnchor(null);
                                        await logout();
                                        navigate("/login", { replace: true });
                                    }}
                                    sx={{ color: "error.main" }}
                                >
                                    <ListItemIcon>
                                        <LogoutIcon fontSize="small" color="error" />
                                    </ListItemIcon>
                                    <ListItemText>Sign out</ListItemText>
                                </MenuItem>
                            </Menu>
                        </Box>
                    </Toolbar>
                </Container>
            </AppBar>

            {/* ---- Plan bar: its own band below the header ---- */}
            <Box
                sx={{
                    position: "sticky",
                    top: { xs: 56, sm: 64 },
                    zIndex: (t) => t.zIndex.appBar - 1,
                    bgcolor: "background.paper",
                    borderBottom: "1px solid",
                    borderColor: "divider",
                }}
            >
                <Container maxWidth="xl" disableGutters>
                    <Box sx={{ display: { xs: "none", lg: "flex" }, gap: 0.5, px: 3 }}>
                        {NAV.map((item) => {
                            const isActive = location.pathname.startsWith(item.to);
                            return (
                                <Button
                                    key={item.to}
                                    component={NavLink}
                                    to={item.to}
                                    disableRipple
                                    sx={{
                                        px: 1.5,
                                        py: 1.25,
                                        minHeight: 42,
                                        borderRadius: 0,
                                        color: isActive ? "text.primary" : "text.secondary",
                                        borderBottom: "2px solid",
                                        borderColor: isActive ? "primary.main" : "transparent",
                                        fontSize: 13,
                                        letterSpacing: "0.04em",
                                        textTransform: "uppercase",
                                        "&:hover": { borderBottomColor: isActive ? "primary.main" : "divider" },
                                    }}
                                >
                                    {item.label}
                                </Button>
                            );
                        })}
                    </Box>

                    <Box sx={{ display: { xs: "flex", lg: "none" }, alignItems: "center", justifyContent: "space-between", px: 2, py: 1 }}>
                        <Typography variant="overline" sx={{ fontWeight: 600, letterSpacing: "0.08em" }}>
                            {active?.label ?? "Workspace"}
                        </Typography>
                        <IconButton size="small" onClick={() => setMobileOpen((open) => !open)} aria-label="Open menu">
                            <MenuIcon fontSize="small" />
                        </IconButton>
                    </Box>

                    {mobileOpen ? (
                        <Box sx={{ display: { xs: "block", lg: "none" }, borderTop: "1px solid", borderColor: "divider", px: 2, pb: 2 }}>
                            {NAV.map((item) => (
                                <Button
                                    key={item.to}
                                    component={NavLink}
                                    to={item.to}
                                    fullWidth
                                    onClick={() => setMobileOpen(false)}
                                    sx={{
                                        justifyContent: "flex-start",
                                        color: location.pathname.startsWith(item.to) ? "text.primary" : "text.secondary",
                                        bgcolor: location.pathname.startsWith(item.to) ? "action.hover" : "transparent",
                                        mb: 0.5,
                                    }}
                                >
                                    {item.label}
                                </Button>
                            ))}
                            <Button variant="contained" fullWidth startIcon={<AddIcon />} sx={{ mt: 1 }} onClick={() => setNewPostOpen(true)}>
                                New post
                            </Button>
                        </Box>
                    ) : null}
                </Container>
            </Box>

            <Container maxWidth="xl" component="main" sx={{ flex: 1, py: { xs: 3, lg: 4 } }}>
                <Outlet />
            </Container>

            <Box component="footer" sx={{ borderTop: "1px solid", borderColor: "divider", bgcolor: "background.paper" }}>
                <Container maxWidth="xl" sx={{ py: 2, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <Typography variant="caption" color="text.secondary">
                        © {new Date().getFullYear()} BlogFlow
                    </Typography>
                    <BrandWordmark className="text-[11px]" />
                </Container>
            </Box>

            <NewPostModal isOpen={newPostOpen} onClose={() => setNewPostOpen(false)} />
        </Box>
    );
};
