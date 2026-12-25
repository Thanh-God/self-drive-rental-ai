import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import apiClient from "../../api/client";
import { getErrorMessage } from "../../utils/roles";
import { incidentName } from "../../utils/uiLabels";
import { dateTime } from "../common/PageKit";

const EVERY_MS = 60_000;
const places = ({ pickupName, returnName }) => pickupName === returnName ? `Nhận và trả tại ${pickupName}` : `Nhận tại ${pickupName}, trả tại ${returnName}`;

/**
 * Incidents customers reported and no one has called about yet, on every staff page (their branches) and admin page (all branches). Checked again each minute while the
 * tab is in view and when the reader comes back to it. A failed check keeps the reports already shown and says so.
 */
export default function IncidentAlerts({ area = "staff" }) {
  const [items, setItems] = useState([]);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const latest = useRef(0);
  const pending = useRef(false);

  const check = useCallback(() => {
    const turn = ++latest.current;
    return apiClient.get("/incidents/waiting").then(
      ({ data }) => { if (turn === latest.current) { setItems(Array.isArray(data) ? data : []); setStale(false); } },
      () => { if (turn === latest.current) setStale(true); },
    );
  }, []);

  useEffect(() => {
    const whenSeen = () => { if (!document.hidden) check(); };
    check();
    const timer = setInterval(whenSeen, EVERY_MS);
    document.addEventListener("visibilitychange", whenSeen);
    return () => { latest.current += 1; clearInterval(timer); document.removeEventListener("visibilitychange", whenSeen); };
  }, [check]);

  async function contacted(item) {
    if (pending.current) return;
    pending.current = true;
    setBusy(item.id);
    setError("");
    try {
      await apiClient.post(`/incidents/${encodeURIComponent(item.id)}/contacted`, { version: item.version });
    } catch (failure) {
      setError(getErrorMessage(failure, "Chưa ghi nhận được. Hãy thử lại."));
    }
    await check();
    pending.current = false;
    setBusy("");
  }

  return (
    <div aria-live="polite">
      {items.length ? (
        <section className="notice notice-error incident-alerts" aria-label="Khách báo sự cố">
          <h2>{items.length === 1 ? "Khách vừa báo sự cố" : `Khách báo ${items.length} sự cố`}</h2>
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                <div>
                  <p><strong>{incidentName(item)}: {item.vehicleName}</strong></p>
                  <p>{item.customerName}, báo lúc {dateTime(item.reportedAt)}. {places(item)}.</p>
                  <p className="incident-alerts-text">{item.description}</p>
                </div>
                <div className="incident-alerts-actions">
                  <Link className="btn-secondary" to={`/${area}/bookings/${encodeURIComponent(item.bookingId)}?tab=incidents`}>Mở đơn</Link>
                  <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => contacted(item)}>{busy === item.id ? "Đang ghi…" : "Đã liên hệ khách"}</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {error ? <p className="notice notice-error incident-alerts" role="alert">{error}</p> : null}
      {stale ? <p className="notice notice-warn incident-alerts">Chưa kiểm tra được báo sự cố mới. <button type="button" className="text-link" onClick={check}>Thử lại</button></p> : null}
    </div>
  );
}
