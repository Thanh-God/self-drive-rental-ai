import { useEffect, useState } from "react";
import { Map as MapIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { listSavedItineraries } from "../../api/itineraries";
import { Page } from "../../components/common/PageKit";
import LoadingSkeleton from "../../components/common/LoadingSkeleton";
import EmptyState from "../../components/common/EmptyState";

export default function ApiSavedItinerariesPage() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const ctrl = new globalThis.AbortController();
    listSavedItineraries(ctrl.signal)
      .then((data) => {
        if (!active) return;
        setItems(data);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.response?.data?.message || err.message || "Không thể tải danh sách hành trình.");
        setLoading(false);
      });
    return () => {
      active = false;
      ctrl.abort();
    };
  }, [attempt]);

  const retry = () => { setError(""); setLoading(true); setAttempt((value) => value + 1); };

  return (
    <Page
      title="Hành trình của tôi"
      description="Các kế hoạch chuyến đi đã được lưu vào tài khoản của bạn."
      actions={
        <Link className="btn" to="/ai/itinerary">
          Lập hành trình mới
        </Link>
      }
    >
      {loading ? (
        <div role="status"><p className="sr-only">Đang tải danh sách hành trình...</p><LoadingSkeleton rows={3} /></div>
      ) : error ? (
        <div className="space-y-3">
          <div className="notice notice-error" role="alert">{error}</div>
          <button type="button" className="btn-secondary" onClick={retry}>Thử tải lại</button>
        </div>
      ) : items.length > 0 ? (
        <ul className="plan-list">
          {items.map((item) => (
            <li key={item.id}>
              <p className="plan-list-date">{item.tripDate?.split("-").reverse().join("/")}</p>
              <div>
                <h2>{item.title}</h2>
                <p>
                  {item.locationCount} điểm, tham quan khoảng {item.totalDwellMinutes} phút, lái xe khoảng {item.totalTravelMinutes} phút,{" "}
                  {(item.totalDistanceMeters / 1000).toFixed(1)} km.
                </p>
              </div>
              <Link className="btn-secondary" to={`/user/itineraries/${item.id}`}>Xem chi tiết hành trình</Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          title="Chưa có hành trình nào được lưu"
          icon={MapIcon}
          description="Chọn ngày và khung giờ, hệ thống xếp lịch tham quan trong ngày để bạn lưu lại đây."
          action={
            <Link className="btn" to="/ai/itinerary">
              Lập kế hoạch ngay
            </Link>
          }
        />
      )}
    </Page>
  );
}
