import { useEffect, useState } from "react";
import { CarFront } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { getSavedItinerary } from "../../api/itineraries";
import { Page } from "../../components/common/PageKit";
import LoadingSkeleton from "../../components/common/LoadingSkeleton";
import EmptyState from "../../components/common/EmptyState";

function formatDateVn(isoDate) {
  if (!isoDate || typeof isoDate !== "string") return isoDate;
  const parts = isoDate.split("-");
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return isoDate;
}

export default function ApiItineraryDetailPage() {
  const { itineraryId } = useParams();
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const ctrl = new globalThis.AbortController();
    getSavedItinerary(itineraryId, ctrl.signal)
      .then((data) => {
        if (!active) return;
        setPlan(data);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.response?.data?.message || err.message || "Không thể tải chi tiết hành trình.");
        setLoading(false);
      });
    return () => {
      active = false;
      ctrl.abort();
    };
  }, [itineraryId]);

  return (
    <Page
      title={plan ? plan.title : "Chi tiết hành trình"}
      description={plan ? `Hành trình 1 ngày vào ngày ${formatDateVn(plan.tripDate)}` : ""}
      actions={
        <Link className="btn-secondary" to="/user/itineraries">
          Danh sách hành trình
        </Link>
      }
    >
      {loading ? (
        <div role="status"><p className="sr-only">Đang tải chi tiết hành trình...</p><LoadingSkeleton rows={4} /></div>
      ) : error ? (
        <div className="notice notice-error" role="alert">{error}</div>
      ) : plan ? (
        <div className="plan-saved">
          <dl>
            <div><dt>Khung giờ</dt><dd>{plan.criteria.startTime} đến {plan.criteria.endTime}</dd></div>
            <div><dt>Điểm tham quan</dt><dd>{plan.totals.locationCount} điểm</dd></div>
            <div><dt>Thời gian tham quan</dt><dd>{plan.totals.totalDwellMinutes} phút</dd></div>
            <div><dt>Thời gian lái xe</dt><dd>{plan.totals.totalTravelMinutes} phút</dd></div>
            <div><dt>Quãng đường</dt><dd>{(plan.totals.totalDistanceMeters / 1000).toFixed(1)} km</dd></div>
          </dl>
          <div className="panel">
            <ol className="plan-line">
              {plan.items.map((item) => (
                <li key={item.locationId}>
                  <span className="plan-mark">{item.sortOrder}</span>
                  <p className="plan-time">{item.arrival}–{item.departure}</p>
                  <h2>{item.locationName}</h2>
                  <p>{item.categoryName}, tham quan {item.dwellMinutes} phút</p>
                  {plan.criteria?.mustVisitIds?.includes(item.locationId) && (
                    <p data-testid="must-visit-tag">Điểm bạn chọn phải ghé</p>
                  )}
                  {item.waitMinutes > 0 && <p>Thời gian chờ mở cửa: {item.waitMinutes} phút</p>}
                  {item.hoursEvidenceUrl && (
                    <p>
                      Nguồn giờ mở cửa:{" "}
                      <a href={item.hoursEvidenceUrl} target="_blank" rel="noreferrer" className="break-all underline">{item.hoursEvidenceUrl}</a>
                    </p>
                  )}
                  {item.travelToNextMinutes !== null && (
                    <p className="plan-leg">
                      <CarFront size={18} aria-hidden="true" />
                      Chặng tiếp theo: {(item.distanceToNextMeters / 1000).toFixed(1)} km, khoảng {item.travelToNextMinutes} phút lái xe
                    </p>
                  )}
                </li>
              ))}
            </ol>
            <p className="mt-6 border-t pt-4 text-sm text-muted">
              Thời gian và quãng đường chỉ tính giữa các điểm tham quan liên tiếp, không gồm chặng đến điểm đầu tiên và chặng quay về sau điểm cuối cùng.
            </p>
          </div>
        </div>
      ) : (
        <EmptyState
          title="Không tìm thấy hành trình"
          description="Hành trình này có thể đã bị xóa hoặc bạn không có quyền truy cập."
        />
      )}
    </Page>
  );
}
