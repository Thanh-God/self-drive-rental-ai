import { Outlet } from "react-router-dom";
import { Car, ClipboardList, Handshake, Inbox } from "lucide-react";
import Sidebar from "../components/common/Sidebar";
import IncidentAlerts from "../components/booking/IncidentAlerts";
import { DEMO_MODE } from "../demo/config";
import WorkspaceTopbar from "./WorkspaceTopbar";

const staffNav = [
  { to: "/staff/queue", label: "Hàng đợi đơn duyệt", icon: Inbox },
  { to: "/staff/handover", label: "Bàn giao xe", icon: Handshake },
  { to: "/staff/return", label: "Nhận trả xe", icon: ClipboardList },
  { to: "/staff/fleet", label: "Trạng thái đội xe", icon: Car },
];

export default function StaffLayout() {
  return (
    <div className="urban-shell workspace flex min-h-screen flex-col">
      <WorkspaceTopbar areaLabel="Nhân viên" className="night" />
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Màn hình rộng: thanh công việc đứng yên khi trang làm việc cuộn (giống khu Admin). */}
        <Sidebar title="Vận hành" items={staffNav} className="night lg:sticky lg:top-0 lg:h-screen lg:self-start lg:overflow-y-auto" />
        <main className="min-w-0 flex-1 p-4 lg:p-6">
          {DEMO_MODE ? null : <IncidentAlerts />}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
