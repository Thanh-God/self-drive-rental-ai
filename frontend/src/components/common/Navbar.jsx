import { useEffect, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { ChevronDown, LogOut, Menu, X } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { homePathForRole } from "../../utils/roles";
import { DEMO_MODE } from "../../demo/config";

const publicLinks = [
  { to: "/vehicles", label: "Tìm xe" },
  { to: "/rental-guide", label: "Hướng dẫn thuê xe" },
  ...(DEMO_MODE ? [{ to: "/ai/recommend", label: "Gợi ý AI" }] : []),
];

const userMenuLinks = [
  { to: "/user/bookings", label: "Đơn thuê của tôi" },
  { to: "/user/itineraries", label: "Lịch trình đã lưu" },
  { to: "/user/profile", label: "Hồ sơ & GPLX" },
];

/**
 * Customer work in the top bar; personal pages (profile, licence) stay in the avatar menu. NV4: the itinerary planner
 * is not a menu item; it opens from a booking ("Gợi ý lộ trình cho chuyến thuê") with that trip's day and branch.
 */
const userNavLinks = [{ to: "/user/bookings", label: "Đơn thuê của tôi" }];

/** Pages that open with a full-width photo: the bar lies over it until the page scrolls. */
const opensWithPhoto = (path) => !DEMO_MODE && (path === "/" || /^\/vehicles\/(?!compare$|favorites$)[^/]+$/.test(path));

function useScrolled() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const read = () => setScrolled(window.scrollY > 24);
    read();
    window.addEventListener("scroll", read, { passive: true });
    return () => window.removeEventListener("scroll", read);
  }, []);
  return scrolled;
}

export default function Navbar() {
  const { user, isAuthenticated, logout, logoutWarning } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const scrolled = useScrolled();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const isUser = isAuthenticated && user?.role === "USER";
  const over = opensWithPhoto(pathname) && !scrolled && !mobileOpen;

  const handleLogout = async () => {
    setMenuOpen(false);
    setMobileOpen(false);
    const request = logout();
    navigate("/login", { replace: true });
    await request;
  };

  return (
    <header
      className={`site-header night ${over ? "is-over" : ""}`}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        setMenuOpen(false);
        setMobileOpen(false);
      }}
    >
      {logoutWarning ? <p role="alert" className="site-alert">{logoutWarning}</p> : null}
      {isUser && user.emailVerified === false ? (
        <p role="alert" className="site-alert">Email chưa được xác thực. Bạn chưa thể đặt xe, đặt cọc hoặc dùng AI. <Link className="text-link" to="/verify-email">Xác thực ngay</Link></p>
      ) : null}
      <div className="wrap">
        <Link to="/" className="site-logo">KDrive</Link>

        <nav className="site-nav" aria-label="Điều hướng chính">
          {[...publicLinks, ...(isUser ? userNavLinks : [])].map((link) => (
            <NavLink key={link.to} to={link.to}>{link.label}</NavLink>
          ))}
          {!isAuthenticated || !user ? (
            <>
              <NavLink to="/login">Đăng nhập</NavLink>
              <NavLink to="/register">Đăng ký</NavLink>
            </>
          ) : null}
        </nav>

        {isAuthenticated && user ? (
          <div className="site-account">
            <button type="button" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>
              <span>{user.fullName}</span>
              <ChevronDown size={18} aria-hidden="true" />
            </button>
            {menuOpen ? (
              <div className="site-menu day">
                <p>{user.email}</p>
                {user.role === "USER" ? (
                  userMenuLinks.map((link) => (
                    <Link key={link.to} to={link.to} onClick={() => setMenuOpen(false)}>{link.label}</Link>
                  ))
                ) : (
                  <Link to={homePathForRole(user.role)} onClick={() => setMenuOpen(false)}>Vào khu vực làm việc</Link>
                )}
                <button type="button" onClick={handleLogout}>
                  <LogOut size={18} aria-hidden="true" />
                  Đăng xuất
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        <button
          type="button"
          className="site-menu-toggle"
          onClick={() => setMobileOpen((open) => !open)}
          aria-label={mobileOpen ? "Đóng menu" : "Mở menu"}
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X size={26} aria-hidden="true" /> : <Menu size={26} aria-hidden="true" />}
        </button>
      </div>

      {mobileOpen ? (
        <div className="site-mobile">
          {publicLinks.map((link) => (
            <NavLink key={link.to} to={link.to} onClick={() => setMobileOpen(false)}>{link.label}</NavLink>
          ))}
          {isUser ? userMenuLinks.map((link) => (
            <Link key={link.to} to={link.to} onClick={() => setMobileOpen(false)}>{link.label}</Link>
          )) : null}
          {isAuthenticated && !isUser ? (
            <Link to={homePathForRole(user?.role)} onClick={() => setMobileOpen(false)}>Vào khu vực làm việc</Link>
          ) : null}
          {isAuthenticated ? (
            <button type="button" onClick={handleLogout}>Đăng xuất</button>
          ) : (
            <div className="site-mobile-auth">
              <Link to="/login" className="btn-secondary" onClick={() => setMobileOpen(false)}>Đăng nhập</Link>
              <Link to="/register" className="btn" onClick={() => setMobileOpen(false)}>Đăng ký</Link>
            </div>
          )}
        </div>
      ) : null}
    </header>
  );
}
