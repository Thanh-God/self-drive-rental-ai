import { useState } from "react";
import AdminAreaContext from "../context/AdminAreaContext";
import { Outlet, useLocation } from "react-router-dom";
import {
  Building2,
  Car,
  ClipboardList,
  LayoutDashboard,
  MapPin,
  Menu,
  Star,
  Tags,
  Users,
  Wallet,
} from "lucide-react";
import IncidentAlerts from "../components/booking/IncidentAlerts";
import HolidayNotice from "../components/common/HolidayNotice";
import Sidebar from "../components/common/Sidebar";
import WorkspaceTopbar from "./WorkspaceTopbar";
import { DEMO_MODE } from "../demo/config";

const adminNav = [
  { to: "/admin", label: "Tổng quan", icon: LayoutDashboard, end: true },
  { to: "/admin/bookings", label: "Tra cứu đơn thuê", icon: ClipboardList },
  ...(!DEMO_MODE ? [{ to: "/admin/payments", label: "Cọc / Hoàn tiền", icon: Wallet }] : []),
  { to: "/admin/accounts", label: "Quản lý tài khoản", icon: Users },
  { to: "/admin/vehicles", label: "Quản lý xe", icon: Car },
  { to: "/admin/catalog", label: "Danh mục xe", icon: Tags },
  ...(!DEMO_MODE ? [{ to: "/admin/branches", label: "Chi nhánh / Tuyến", icon: Building2 }] : []),
  { to: "/admin/locations", label: "Điểm du lịch", icon: MapPin },
  { to: "/admin/reviews", label: "Kiểm duyệt đánh giá", icon: Star },
];

/** On a narrow screen the nine sections sit behind one button; choosing a section closes the list again. */
export default function AdminLayout() {
  const { pathname } = useLocation();
  const [openAt, setOpenAt] = useState(null);
  const open = openAt === pathname;
  const current = adminNav.find((item) => (item.end ? pathname === item.to : pathname.startsWith(item.to)));
  return (
    <AdminAreaContext.Provider value={true}><div className="admin-shell urban-shell workspace">
      <WorkspaceTopbar areaLabel="Quản trị" className="night" />
      <div className="admin-workspace">
        <button type="button" className="admin-menu-toggle night" aria-expanded={open} aria-controls="admin-nav" onClick={() => setOpenAt(open ? null : pathname)}>
          <Menu size={20} aria-hidden="true" />
          <span>{open ? "Đóng danh sách mục" : `Mục: ${current?.label || "Quản trị"}`}</span>
        </button>
        <Sidebar id="admin-nav" title="Quản trị hệ thống" items={adminNav} className={`night ${open ? "is-open" : ""}`.trim()} />
        <main className="admin-main" data-workspace-scroll>
          {DEMO_MODE ? null : <IncidentAlerts area="admin" />}
          {DEMO_MODE ? null : <HolidayNotice />}
          <Outlet />
        </main>
      </div>
    </div></AdminAreaContext.Provider>
  );
}
