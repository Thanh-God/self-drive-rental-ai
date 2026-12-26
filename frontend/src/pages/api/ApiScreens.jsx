import OtherPenalties from '../../components/booking/OtherPenalties';
import ReturnSurcharges from '../../components/booking/ReturnSurcharges';
import { priceList } from '../../utils/surcharges';
import { ClaimDetails, ClaimActions, ClaimRequestFields, MyCompensationClaims } from "../../components/booking/CompensationClaim";
import { FineFields, FineDetails, FineActions, MyViolationNotices } from "../../components/booking/ViolationNotice";
import ReturnSettlement, { SettlementSummary } from '../../components/booking/ReturnSettlement';
import { NextDiscount, PriceCoverage, RentRows } from '../../components/booking/LongRental';
import ReturnPolicySummary from '../../components/booking/ReturnPolicySummary';
import ReturnReceipt, { ReturnAssessmentSummary } from '../../components/booking/ReturnReceipt';
import LicensePhotos, { ContractLicenseCopy } from "../../components/user/LicensePhotos";
import BookingDeposit from "../../components/user/BookingDeposit";
import NoShowForm from "../../components/booking/NoShowForm";
import { REPORT_CHANNELS, cancellationCauses, customerReportNeeded } from "../../utils/depositRules";
import RentalBalance, { rentalBalanceBlocksHandover } from "../../components/booking/RentalBalance";
import PaymentSchedule from "../../components/booking/PaymentSchedule";
import { rentFormula } from "../../utils/dayRates";
import { invoiceRows, invoiceSummary } from "../../utils/invoiceSummary";
import ContractDocument, { isNumberedContract } from "../../components/booking/ContractDocument";
import ContractAcceptance from "../../components/booking/ContractAcceptance";
import VehicleSwap from "../../components/booking/VehicleSwap";
import BookingExtension from "../../components/booking/BookingExtension";
import BookingReschedule, { totalLabel } from "../../components/booking/BookingReschedule";
import AppointmentTimes, { SlotField } from "../../components/booking/AppointmentTimes";
import { NO_APPOINTMENT, appointmentLabel, slotsFor } from "../../utils/appointment";
import { BookingConditionPanel, VehicleConditionPanel } from "../../components/booking/ConditionPhotos";
import TripRoutePanel from "../../components/ai/TripRoutePanel";
import TripPlanEntry from "../../components/booking/TripPlanEntry";
import Tabs from "../../components/common/Tabs";
import { contractAcceptance, handoverBlockedByContract } from "../../utils/contractAcceptance";
import HandoverReadingsFields from "../../components/booking/HandoverReadingsFields";
import { HANDOVER_CHECKLIST, fuelLabel, handoverBaseline, km as kmLabel, readingsComparison, readingsInput } from "../../utils/handoverReadings";
import { useFirstSight } from "../../hooks/useFirstSight";
import { onePerModel, priceRows } from "../../utils/homeVehicles";
import { quoteRemainderSentence } from "../../utils/paymentSchedule";
import { nearPickup } from "../../utils/pickupTiming";
import AdminBookingTable from "../../components/booking/AdminBookingTable";
import ScheduleWarnings from "../../components/booking/ScheduleWarnings";
import { bookingStatusLabels, bookingActionLabels, licenseStatusLabels, licenseSchemeLabels, incidentName, incidentStatusLabels } from "../../utils/uiLabels";
import { visibleBookings, workStatusLabels, vietnamDay, bookingSortLabels, adminDateFormat, adminBookingDate } from "../../utils/bookingQueue";
import { qrReconciliationStageLabel, qrReconciliationStages, qrReconciliationWarnings } from "../../utils/qrReconciliation";
import BookingIdentity from "../../components/booking/BookingIdentity";
import BookingProgress from "../../components/booking/BookingProgress";
import { TripRow, TripTicket, tripGroups } from "../../components/booking/CustomerTrip";
import TripIncident from "../../components/booking/TripIncident";
import { ChildSeatPicker, ChildSeatsReturned } from "../../components/booking/ChildSeats";
import { NO_SEATS, NOT_COUNTED, seatInput, seatRecord, seatsReturned } from "../../utils/childSeats";
import HandoverChecklist from "../../components/booking/HandoverChecklist";
import SecondDriver from "../../components/booking/SecondDriver";
import { LICENSE_CLASSES } from "../../utils/licenseClasses";
import { incidentPayloadKind } from "../../utils/incidentGuide";
import { WorkHead, WorkRow } from "../../components/booking/StaffWork";
import FavoritesLink, { FavoriteToggle } from "../../components/vehicle/FavoriteControls";
import VehicleGallery from "../../components/vehicle/VehicleGallery";
import BrandBar from "../../components/vehicle/BrandBar";
import HomeTripBar from "../../components/vehicle/HomeTripBar";
import TripStarter from "../../components/vehicle/TripStarter";
import TripSearchForm from "../../components/vehicle/TripSearchForm";
import CompareTray, { CompareToggle, CompareLink } from "../../components/vehicle/CompareControls";
import { searchParams, searchSuffix, tripSearch } from "../../utils/vehicleSearch";
import PasswordField from "../../components/common/PasswordField";
import { bookingReturnPath, licenseReadiness, profilePathWithReturn, safeReturnTo } from "../../utils/licenseReadiness";
import { passwordError, passwordHint } from "../../utils/passwordPolicy";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useRef,
} from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  Field,
  Missing,
  money,
  Notice,
  Page,
  dateTime,
  dateOnly,
  bookingDate,
  toUTC,
} from "../../components/common/PageKit";
import EmptyState from "../../components/common/EmptyState";
import LoadingSkeleton from "../../components/common/LoadingSkeleton";
import VehicleCard, {
  VehicleVisual,
} from "../../components/vehicle/VehicleCard";
import {
  quoteRequestIsCurrent,
  sameBookingInput,
} from "../../api/bookingInput";
import { getBookingActions } from "../../api/bookingActions";
import apiClient from "../../api/client";
import { CalendarDays, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, CircleX, LoaderCircle } from "lucide-react";
import { eventsForSelectedIncident } from "../../utils/incidentEvents";
import {
  applyBookingAction,
  createBooking,
  quoteBooking,
  saveLicense,
  updatePassword,
  updateProfile,
} from "../../api/rental";
import { getErrorMessage } from "../../utils/roles";
import { createRequestGeneration } from "../../utils/requestGeneration";
import { useAuth } from "../../context/AuthContext";
import { getStoredToken } from "../../utils/storage";
import { useApiData } from "../../hooks/useApiData";
import useNow from "../../hooks/useNow";
import { MaintenanceImpactPanel } from "../../components/vehicle/MaintenanceImpact";

function StaffQrReconciliationSummary({ booking }) {
  const summary = booking.qrReconciliation;
  const hasRequiredAmount = Number.isFinite(booking.deposit?.amount);
  const hasReceivedAmount = Number.isFinite(summary.receivedAmount);
  const warnings = qrReconciliationWarnings(summary);

  return (
    <div className="mt-2 space-y-1 text-sm" aria-label="Đối soát cọc QR">
      <p className="font-medium">Tình trạng cọc: {qrReconciliationStageLabel(summary)}</p>
      {hasRequiredAmount || hasReceivedAmount ? (
        <>
          {hasRequiredAmount ? <p>Cọc yêu cầu: {money(booking.deposit.amount)}</p> : null}
          {hasReceivedAmount ? <p>Tổng nhận (lịch sử): {money(summary.receivedAmount)}</p> : null}
        </>
      ) : null}
      {summary.reviewDueAt ? <p>Hạn đối soát: {dateTime(summary.reviewDueAt)}</p> : null}
      {warnings.length ? <p className="font-medium text-amber-700" role="status" aria-label="Cảnh báo đối soát">{warnings.join(' · ')}</p> : null}
    </div>
  );
}

function RequestState({ loading, error, onRetry, shape, rows = 3, children }) {
  if (loading) return <LoadingSkeleton rows={rows} shape={shape} />;
  if (error)
    return (
      <div>
        <Notice error>{error}</Notice>
        <button className="btn-secondary" onClick={onRetry}>
          Thử tải lại
        </button>
      </div>
    );
  return children;
}

export function normalizeVehicle(vehicle, catalog) {
  const brandNames = new Map(
    (catalog?.brands || []).map((item) => [item.id, item.name]),
  );
  const categoryNames = new Map(
    (catalog?.categories || []).map((item) => [item.id, item.name]),
  );
  return {
    ...vehicle,
    noLocalAsset: true,
    images: Array.isArray(vehicle.images) ? [...vehicle.images].sort((a, b) => a.sortOrder - b.sortOrder || String(a.id).localeCompare(String(b.id))) : [],
    price: vehicle.dailyPrice,
    brand:
      brandNames.get(vehicle.brandId) || vehicle.brandId || "Chưa phân loại",
    category:
      categoryNames.get(vehicle.categoryId) ||
      vehicle.categoryId ||
      "Chưa phân loại",
    transmission: vehicle.transmission === "AUTO" ? "Tự động" : "Số sàn",
    fuel: "Chưa cập nhật",
    amenities: Array.isArray(vehicle.amenities) ? vehicle.amenities : [],
  };
}

const operationalLabels = { ACTIVE: "Đang khai thác", MAINTENANCE: "Đang bảo trì" };

function localDateTime(value) {
  if (!value) return "";
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp)
    ? ""
    : new Date(timestamp + 7 * 3600000).toISOString().slice(0, 16);
}

function IncidentSection({ booking, records = [], area }) {
  const [reportKind, setReportKind] = useState("DAMAGE");
  const [blockedVehicle, setBlockedVehicle] = useState(null);
  const blockSeq = useRef(0);
  const request = useApiData(
    `/incidents?bookingId=${encodeURIComponent(booking.id)}`,
  );
  const [selectedId, setSelectedId] = useState("");
  const [eventHistory, setEventHistory] = useState({
    incidentId: null,
    events: [],
  });
  const [eventsLoading, setEventsLoading] = useState(false);
  const [eventsError, setEventsError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const reportPending = useRef(false);
  const actionPending = useRef(false);
  const loadEventsRequestId = useRef(0);
  const cases = Array.isArray(request.data) ? request.data : [];
  const selectedEvents = eventsForSelectedIncident(selectedId, eventHistory);
  const handoverRecord = records.find((record) => record.kind === "HANDOVER");
  const returnRecord = records.find((record) => record.kind === "RETURN");
  const custodyStart = localDateTime(handoverRecord?.occurred_at);
  const custodyEnd =
    localDateTime(returnRecord?.occurred_at) || toVietnamInput(0);
  const canReport = ["IN_PROGRESS", "RETURNED", "COMPLETED"].includes(
    booking.status,
  );

  async function report(event) {
    event.preventDefault();
    if (reportPending.current) return;
    reportPending.current = true;
    setFormError("");
    setNotice("");
    setBusy(true);
    const target = event.currentTarget;
    const form = new FormData(target);
    try {
      const blockVehicle = area !== "user" && form.get("blockVehicle") === "on";
      await apiClient.post("/incidents", {
        bookingId: booking.id,
        ...incidentPayloadKind(String(form.get("kind") || "")),
        occurredAt: toUTC(String(form.get("occurredAt") || "")),
        description: String(form.get("description") || ""),
        evidenceReference: String(form.get("evidenceReference") || "") || null,
        blockVehicle,
        ...(area !== "user" && form.get("kind") === "VIOLATION" ? { fine: {
          noticeNumber: form.get("noticeNumber"), issuingAuthority: form.get("issuingAuthority"),
          violationAct: form.get("violationAct"), fineAmount: form.get("fineAmount"), fineDueDate: form.get("fineDueDate"),
        }} : {}),
      });
      setNotice(
        "Đã lập hồ sơ sự cố. Chưa có kết luận trách nhiệm hoặc khấu trừ.",
      );
      // NV5: the car is locked at once; show the trips it can no longer serve.
      if (blockVehicle) setBlockedVehicle({ id: booking.vehicleId, key: `${booking.vehicleId}-${++blockSeq.current}` });
      request.reload();
      target.reset();
      setReportKind("DAMAGE");
    } catch (error) {
      setFormError(getErrorMessage(error, "Không thể lập hồ sơ sự cố."));
    } finally {
      reportPending.current = false;
      setBusy(false);
    }
  }

  async function updateIncident(event, incident, next) {
    event.preventDefault();
    if (actionPending.current) return;
    actionPending.current = true;
    setFormError("");
    setNotice("");
    setBusy(true);
    const form = new FormData(event.currentTarget);
    try {
      await apiClient.post(
        `/incidents/${encodeURIComponent(incident.id)}/actions`,
        {
          next,
          claimDueDate: form.get("claimDueDate") || null,
          version: incident.version,
          assessedDamage: Number(form.get("assessedDamage") || 0),
          thirdPartyCoverage: Number(form.get("thirdPartyCoverage") || 0),
          requestedAmount: Number(form.get("requestedAmount") || 0),
          ...(Number(form.get("workshopDays")) > 0 ? { workshopDays: Number(form.get("workshopDays")), workshopBasis: form.get("workshopBasis"), customerFault: form.get("customerFault") === "on" } : {}),
          responsibilityBasis: String(form.get("responsibilityBasis") || ""),
          note: String(form.get("note") || ""),
        },
      );
      setNotice(`Đã cập nhật hồ sơ sự cố: ${incidentStatusLabels[next] || "Đã cập nhật"}.`);
      request.reload();
      setSelectedId("");
    } catch (error) {
      setFormError(getErrorMessage(error, "Không thể cập nhật hồ sơ sự cố."));
    } finally {
      actionPending.current = false;
      setBusy(false);
    }
  }

  async function loadEvents(id) {
    setSelectedId(id);
    setEventsError("");
    const thisRequestId = ++loadEventsRequestId.current;
    setEventsLoading(true);
    try {
      const { data } = await apiClient.get(
        `/incidents/${encodeURIComponent(id)}/events`,
      );
      if (loadEventsRequestId.current !== thisRequestId) {
        return;
      }
      setEventHistory({
        incidentId: id,
        events: Array.isArray(data) ? data : [],
      });
    } catch (error) {
      if (loadEventsRequestId.current !== thisRequestId) {
        return;
      }
      setEventsError(getErrorMessage(error, "Không thể tải lịch sử hồ sơ."));
    } finally {
      if (loadEventsRequestId.current === thisRequestId) {
        setEventsLoading(false);
      }
    }
  }

  return (
    <section className="panel space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Hồ sơ sự cố</h2>
        <p className="mt-1 text-sm text-slate-600">
          Mọi khoản yêu cầu cần có căn cứ; không tự kết luận trách nhiệm hoặc
          khấu trừ tiền cọc.
        </p>
      </div>
      {notice ? <Notice>{notice}</Notice> : null}
      {blockedVehicle ? <MaintenanceImpactPanel key={blockedVehicle.key} vehicleId={blockedVehicle.id}
        vehicleName={booking.vehicleName || "xe của đơn"} onClose={() => setBlockedVehicle(null)} /> : null}
      {formError ? <Notice error>{formError}</Notice> : null}
      <RequestState
        loading={request.loading}
        error={request.error}
        onRetry={request.reload}
      >
        {cases.length ? (
          <div className="space-y-3">
            {cases.map((incident) => (
              <article
                className="rounded-xl border border-slate-200 p-4"
                key={incident.id}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-semibold">
                      {incidentName(incident)} · {incidentStatusLabels[incident.status] || "Chưa xác định"}
                    </h3>
                    <p className="mt-1 whitespace-pre-line text-sm text-slate-600">
                      {incident.description}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Xảy ra {area === "admin" ? adminDateFormat(incident.occurredAt, { withTime: true }) : dateTime(incident.occurredAt)} · Báo cáo{" "}
                      {area === "admin" ? adminDateFormat(incident.reportedAt, { withTime: true }) : dateTime(incident.reportedAt)}
                    </p>
                    {incident.evidenceReference ? (
                      <p className="mt-1 text-xs text-slate-500">
                        Tài liệu: {incident.evidenceReference}
                      </p>
                    ) : null}
                    {incident.status !== "OPEN" && !incident.claim?.dueDate ? (
                      <p className="mt-2 text-sm text-slate-600">
                        Thiệt hại {money(incident.assessedDamage)} · Bên khác
                        chi trả {money(incident.thirdPartyCoverage)} · Yêu cầu{" "}
                        {money(incident.requestedAmount)}
                      </p>
                    ) : null}
                  </div>
                  <button
                    className="btn-secondary"
                    onClick={() => loadEvents(incident.id)}
                  >
                    Lịch sử
                  </button>
                </div>
                <ClaimDetails incident={incident} />
                <ClaimActions incident={incident} area={area} onChange={request.reload} />
                {incident.fine ? <>
                  <FineDetails incident={incident} />
                  {area !== "user" ? <FineActions incident={incident} area={area} onChange={request.reload} /> : null}
                </> : null}
                {selectedId === incident.id ? (
                  <ol className="mt-3 space-y-2 border-t pt-3 text-sm">
                    {eventsLoading ? (
                      <li role="status">Đang tải lịch sử hồ sơ...</li>
                    ) : eventsError ? (
                      <li role="alert">
                        <p>{eventsError}</p>
                        <button
                          className="btn-secondary mt-2"
                          onClick={() => loadEvents(incident.id)}
                        >
                          Thử tải lại lịch sử
                        </button>
                      </li>
                    ) : selectedEvents.length ? (
                      selectedEvents.map((item, index) => (
                        <li key={`${item.occurred_at}-${index}`}>
                          <p>
                            {item.action === "CONTACTED" ? "Đã liên hệ khách" : incidentStatusLabels[item.action] || "Cập nhật hồ sơ"} · {area === "admin" ? adminDateFormat(item.occurred_at, { withTime: true }) : dateTime(item.occurred_at)}
                            {item.previous_status !== item.next_status
                              ? ` · ${incidentStatusLabels[item.previous_status] || "Mới"} → ${incidentStatusLabels[item.next_status] || "Cập nhật hồ sơ"}`
                              : ""}
                          </p>
                          <p>{item.note}</p>
                          {item.assessed_damage != null ||
                          item.third_party_coverage != null ||
                          item.requested_amount != null ? (
                            <p className="text-xs text-slate-600">
                              Thiệt hại {money(item.assessed_damage ?? 0)} ·
                              Bên khác chi trả{" "}
                              {money(item.third_party_coverage ?? 0)} · Yêu
                              cầu {money(item.requested_amount ?? 0)}
                            </p>
                          ) : null}
                          {item.responsibility_basis ? (
                            <p className="text-xs">
                              Căn cứ trách nhiệm: {item.responsibility_basis}
                            </p>
                          ) : null}
                        </li>
                      ))
                    ) : (
                      <li>Chưa có lịch sử hồ sơ.</li>
                    )}
                  </ol>
                ) : null}
                {(area !== "user" &&
                  (!incident.fine || incident.fine.paymentStatus === "COMPANY_PAID") &&
                  ["OPEN", "DISPUTED"].includes(incident.status) && !incident.claim?.paymentStatus) ||
                (area === "admin" && incident.status === "ASSESSED" && !incident.claim?.paymentStatus) ? (
                  <form
                    className="mt-4 grid gap-3 border-t pt-4 sm:grid-cols-2"
                    onSubmit={(event) =>
                      updateIncident(
                        event,
                        incident,
                        incident.status === "ASSESSED" ? "CLAIMED" : "ASSESSED",
                      )
                    }
                  >
                    {incident.status !== "ASSESSED" ? (
                      <>
                        <Field label="Thiệt hại xác minh (VND)">
                          <input
                            name="assessedDamage"
                            type="number"
                            min="0"
                            required
                          />
                        </Field>
                        <Field label="Bảo hiểm/bên khác chi trả (VND)">
                          <input
                            name="thirdPartyCoverage"
                            type="number"
                            min="0"
                            required
                          />
                        </Field>
                        <Field label="Khoản yêu cầu (VND)">
                          <input
                            name="requestedAmount"
                            type="number"
                            min="0"
                            required
                          />
                        </Field>
                        <Field label="Căn cứ trách nhiệm">
                          <input
                            name="responsibilityBasis"
                            required
                            maxLength={1500}
                          />
                        </Field>
                      </>
                    ) : null}
                    {incident.status === "ASSESSED" ? <ClaimRequestFields incident={incident} /> : null}
                    <Field label="Ghi chú hồ sơ">
                      <input name="note" required maxLength={1500} />
                    </Field>
                    <button className="btn" disabled={busy}>
                      {incident.status === "ASSESSED"
                        ? "Gửi yêu cầu (quản trị viên)"
                        : "Lưu đánh giá"}
                    </button>
                  </form>
                ) : null}
                {area === "user" && incident.status === "CLAIMED" && !incident.claim?.paymentStatus ? (
                  <form
                    className="mt-4 flex flex-wrap gap-3 border-t pt-4"
                    onSubmit={(event) =>
                      updateIncident(event, incident, "DISPUTED")
                    }
                  >
                    <Field label="Lý do phản hồi">
                      <input name="note" required maxLength={1500} />
                    </Field>
                    <button className="btn-secondary" disabled={busy}>
                      Gửi phản hồi
                    </button>
                  </form>
                ) : null}
                {area === "admin" && incident.status !== "CLOSED" && (incident.requestedAmount === 0 || incident.claim?.paymentStatus) ? (
                  <form
                    className="mt-4 flex flex-wrap gap-3 border-t pt-4"
                    onSubmit={(event) =>
                      updateIncident(event, incident, "CLOSED")
                    }
                  >
                    <Field label="Ghi chú đóng hồ sơ">
                      <input name="note" required maxLength={1500} />
                    </Field>
                    <button className="btn-secondary" disabled={busy}>
                      Đóng hồ sơ
                    </button>
                  </form>
                ) : null}
              </article>
            ))}
          </div>
        ) : (
          <EmptyState title="Chưa có hồ sơ sự cố" />
        )}
      </RequestState>
      {canReport ? (
        <form
          className="grid gap-3 border-t pt-4 sm:grid-cols-2"
          onSubmit={report}
        >
          <Field label="Loại sự cố">
            <select name="kind" value={reportKind} onChange={event => setReportKind(event.target.value)}>
              <option value="DAMAGE">Hư hỏng</option>
              <option value="ACCIDENT">Tai nạn</option>
              <option value="BREAKDOWN">Xe hỏng kỹ thuật</option>
              <option value="LOSS">Mất đồ, giấy tờ</option>
              <option value="VIOLATION">Vi phạm</option>
            </select>
          </Field>
          {area !== "user" && reportKind === "VIOLATION" ? <FineFields /> : null}
          <Field label="Thời điểm xảy ra">
            <input
              name="occurredAt"
              type="datetime-local"
              required
              min={custodyStart || undefined}
              max={custodyEnd}
              defaultValue={custodyEnd}
            />
          </Field>
          <p className="text-xs text-slate-500 sm:col-span-2">
            {custodyStart
              ? `Thời điểm phải thuộc thời gian giữ xe thực tế: từ ${area === "admin" ? adminDateFormat(handoverRecord.occurred_at, { withTime: true }) : dateTime(handoverRecord.occurred_at)} đến ${returnRecord ? (area === "admin" ? adminDateFormat(returnRecord.occurred_at, { withTime: true }) : dateTime(returnRecord.occurred_at)) : "hiện tại"}. Hệ thống vẫn kiểm tra lại theo biên bản.`
              : "Cần có biên bản giao xe thực tế để xác định thời gian sự cố hợp lệ."}
          </p>
          <Field label="Mô tả có căn cứ">
            <textarea name="description" required maxLength={1500} />
          </Field>
          <Field label="Mã/tài liệu tham chiếu (không tải tệp)">
            <input name="evidenceReference" maxLength={2000} />
          </Field>
          {area !== "user" ? (
            <label className="check-line">
              <input name="blockVehicle" type="checkbox" /> Đưa xe vào bảo trì
            </label>
          ) : null}
          <button className="btn" disabled={busy}>
            Lập hồ sơ sự cố
          </button>
        </form>
      ) : null}
    </section>
  );
}

const rentalSteps = [
  ["Gửi yêu cầu", "Chọn ngày, nơi nhận và nơi trả xe rồi xem báo giá."],
  ["Chờ duyệt", "Nhân viên chi nhánh kiểm tra lịch xe và giấy phép lái xe."],
  ["Đặt cọc 30%", "Cọc giữ chỗ tính trên tiền thuê, chuyển sau khi hồ sơ được duyệt."],
  ["Nhận xe", "Đối chiếu giấy tờ, trả phần tiền thuê còn lại rồi nhận chìa khóa."],
];

export function ApiHomePage() {
  const vehiclesRequest = useApiData("/vehicles");
  const catalogRequest = useApiData("/vehicles/catalog");
  const branchesRequest = useApiData("/branches");
  const [query, setQuery] = useState("");
  const strip = useRef(null);

  const vehicles = useMemo(
    () => (Array.isArray(vehiclesRequest.data) ? vehiclesRequest.data : []).map((vehicle) => normalizeVehicle(vehicle, catalogRequest.data)),
    [vehiclesRequest.data, catalogRequest.data],
  );
  const shown = useMemo(() => onePerModel(vehicles, 6), [vehicles]);
  const rows = useMemo(() => priceRows(vehicles, query), [vehicles, query]);

  const loading = vehiclesRequest.loading || catalogRequest.loading;
  const error = vehiclesRequest.error || catalogRequest.error;
  const lit = useFirstSight(strip, !loading && !error && shown.length > 0);
  const retry = () => {
    vehiclesRequest.reload();
    catalogRequest.reload();
  };
  const step = (direction) => strip.current?.scrollBy({ left: direction * strip.current.firstElementChild.offsetWidth, behavior: "smooth" });

  return (
    <div className="night">
      <section className="hero">
        <img src="/media/vehicles/mazda-cx-5-catalog.jpg" alt="Mazda CX-5 bật đèn lúc chạng vạng, phía sau là thành phố" fetchPriority="high" />
        <div className="wrap">
          <h1>Lên đèn, lên đường</h1>
          <p>Thuê xe tự lái theo ngày, nhận và trả tại chi nhánh KDrive bạn chọn.</p>
        </div>
      </section>
      <HomeTripBar request={branchesRequest} />

      <section className="films" aria-labelledby="home-films">
        <div className="films-head wrap">
          <h2 className="section-title" id="home-films">Xem kỹ từng chiếc</h2>
          <div className="films-tools">
            <Link className="btn-secondary" to="/vehicles">Xem toàn bộ xe</Link>
            {shown.length > 1 ? (
              <>
                <button type="button" className="films-step" aria-label="Xe trước" onClick={() => step(-1)}><ChevronLeft aria-hidden="true" /></button>
                <button type="button" className="films-step" aria-label="Xe sau" onClick={() => step(1)}><ChevronRight aria-hidden="true" /></button>
              </>
            ) : null}
          </div>
        </div>
        {!loading && !error && shown.length ? (
          <div className={lit ? "film-strip is-lit" : "film-strip"} ref={strip}>
            {shown.map((vehicle) => <VehicleCard key={vehicle.id} vehicle={vehicle} heading="h3" />)}
          </div>
        ) : (
          <div className="wrap mt-8">
            <RequestState loading={loading} error={error} onRetry={retry} shape="cards">
              <EmptyState
                title="Chưa có xe nào trong hệ thống"
                description="Hệ thống hiện chưa có danh sách xe khai thác."
                action={<button type="button" className="btn-secondary" onClick={retry}>Tải lại danh sách</button>}
              />
            </RequestState>
          </div>
        )}
      </section>

      {!loading && !error && vehicles.length ? (
        <>
          <BrandBar vehicles={vehiclesRequest.data} catalog={catalogRequest.data} />
          <section className="price-list wrap" aria-labelledby="home-prices">
            <div className="price-head">
              <h2 className="section-title" id="home-prices">Bảng giá theo ngày</h2>
              <Field label="Tìm theo tên xe hoặc hãng">
                <input type="search" placeholder="Ví dụ: Vios, Mazda" value={query} onChange={(event) => setQuery(event.target.value)} />
              </Field>
            </div>
            <div aria-live="polite">
              {rows.length ? rows.slice(0, 8).map((row) => (
                <Link key={row.key} className="price-row" to={row.count > 1 ? `/vehicles${searchSuffix(new URLSearchParams({ q: row.name }))}` : `/vehicles/${row.id}`}>
                  <b>{row.name}</b>
                  <span>{row.seats} chỗ</span>
                  <span>{row.transmission}</span>
                  <span>{row.count > 1 ? `${row.count} xe` : row.category}</span>
                  <strong>{money(row.price)}</strong>
                </Link>
              )) : (
                <EmptyState
                  title="Không tìm thấy xe phù hợp"
                  description="Thử tên khác hoặc xem danh mục xe đầy đủ."
                  action={<button type="button" className="btn-secondary" onClick={() => setQuery("")}>Xóa từ khóa tìm kiếm</button>}
                />
              )}
            </div>
            <div className="price-more"><Link className="btn" to="/vehicles">Xem thêm xe</Link></div>
          </section>
        </>
      ) : null}

      <section className="how day" aria-labelledby="home-how">
        <div className="wrap">
          <div>
            <h2 className="section-title" id="home-how">Bốn bước tới lúc cầm lái</h2>
            <Link className="text-link" to="/rental-guide">Đọc hướng dẫn thuê xe</Link>
          </div>
          <ol>{rentalSteps.map(([title, body]) => <li key={title}><h3>{title}</h3><p>{body}</p></li>)}</ol>
        </div>
      </section>
    </div>
  );
}

export function ApiVehicleListPage() {
  const compareEntry = useRef(null);
  const [params, setParams] = useSearchParams();
  const brand = params.get("brand") || "";
  const vehiclesRequest = useApiData("/vehicles");
  const catalogRequest = useApiData("/vehicles/catalog");
  const branchesRequest = useApiData("/branches");
  const trip = tripSearch(params);
  const tripRequest = useApiData(trip.path, trip.active && !trip.error);
  const update = changes => setParams(searchParams(params, changes));
  const query = params.get("q") || "";

  const category = params.get("category") || "";
  const seats = params.get("seats") || "";
  const transmission = params.get("transmission") || "";
  const sort = params.get("sort") || "", setSort = sort => update({ sort });
  const source = trip.active ? (tripRequest.data?.items || []).map(item => ({ ...item.vehicle, tripTotal: item.total, tripDays: item.rentalDays, tripRaised: Boolean(item.dayPrices?.surcharge) })) : vehiclesRequest.data;
  const vehicles = useMemo(() => {
    const rows = (
      Array.isArray(source) ? source : []
    )
      .map((vehicle) => ({ ...normalizeVehicle(vehicle, catalogRequest.data), tripTotal: vehicle.tripTotal, tripDays: vehicle.tripDays, tripRaised: vehicle.tripRaised }))
      .filter(
        (vehicle) =>
          (!query ||
            `${vehicle.name} ${vehicle.brand} ${vehicle.plate}`
              .toLocaleLowerCase("vi")
              .includes(query.toLocaleLowerCase("vi"))) &&
          (!brand || String(vehicle.brandId) === brand) &&
          (!category || vehicle.categoryId === category) &&
          (!seats || vehicle.seats >= Number(seats)) &&
          (!transmission || vehicle.transmission === transmission),
      );
    return rows.sort((a, b) =>
      sort === "price-asc"
        ? (a.tripTotal ?? a.price) - (b.tripTotal ?? b.price)
        : sort === "price-desc"
          ? (b.tripTotal ?? b.price) - (a.tripTotal ?? a.price)
          : a.name.localeCompare(b.name, "vi"),
    );
  }, [
    source,
    catalogRequest.data,
    brand,
    query,
    category,
    seats,
    transmission,
    sort,
  ]);
  const loading = (trip.active && !trip.error ? tripRequest.loading : vehiclesRequest.loading) || catalogRequest.loading;
  const error = trip.error || (trip.active ? tripRequest.error : vehiclesRequest.error) || catalogRequest.error;
  const retry = () => {
    vehiclesRequest.reload();
    catalogRequest.reload();
    tripRequest.reload();
  };
  return (
    <div className="night">
      <div className="list-head wrap">
        <h1 className="page-title">Danh sách xe</h1>
        <p>Chọn xe theo nhu cầu, hoặc nhập ngày và nơi nhận trả để chỉ thấy xe còn trống. Ảnh xe là ảnh minh họa.</p>
      </div>
      <BrandBar vehicles={vehiclesRequest.data} catalog={catalogRequest.data} loading={vehiclesRequest.loading || catalogRequest.loading} error={vehiclesRequest.error || catalogRequest.error} />
      <div className="wrap pb-24">
      <TripSearchForm key={["start","end","pickupBranchId","returnBranchId","budget"].map(key => params.get(key) || "").join("|")}
        params={params} catalog={catalogRequest.data}
        branches={(Array.isArray(branchesRequest.data) ? branchesRequest.data : []).filter(branch => branch.status === "ACTIVE")}
        loading={branchesRequest.loading} error={branchesRequest.error} onRetry={branchesRequest.reload}
        onSubmit={update} onUpdate={update} onClear={() => setParams({...brand ? {brand} : {},...params.get("compare") ? {compare:params.get("compare")} : {}})} />
      <div className="search-results-heading vehicle-list-toolbar">
        <p aria-live="polite">{loading ? "Đang tìm xe…" : error ? "Chưa thể hiển thị kết quả" : `${vehicles.length} xe phù hợp`}</p>
        <div className="vehicle-list-tools"><FavoritesLink compact /><CompareLink linkRef={compareEntry} />
        <div className="search-result-sort"><label htmlFor="vehicle-result-sort">Sắp xếp</label><select id="vehicle-result-sort" value={sort} onChange={event => setSort(event.target.value)}>
          <option value="">Tên xe</option><option value="price-asc">Giá thấp trước</option><option value="price-desc">Giá cao trước</option>
        </select></div></div>
      </div>
      <details className="favorites-privacy"><summary>Về lưu xe yêu thích</summary><p>Chỉ lưu trên trình duyệt này, tách riêng khách và từng tài khoản. Không đồng bộ thiết bị.</p></details>
      <CompareTray compact vehicles={vehicles} onRemove={() => compareEntry.current?.focus()} />
      <RequestState loading={loading} error={error} onRetry={retry} shape="cards" rows={6}>
        {vehicles.length ? (
          <div className="vehicle-grid">
            {vehicles.map((vehicle) => (
              <VehicleCard key={vehicle.id} vehicle={vehicle} search={searchSuffix(params)} compareControl={<><FavoriteToggle vehicleId={vehicle.id} name={vehicle.name} /><CompareToggle vehicleId={vehicle.id} name={vehicle.name} /></>} />
            ))}
          </div>
        ) : (
          <EmptyState
            title="Không tìm thấy xe"
            description="Thử đổi điều kiện tìm kiếm hoặc xóa bộ lọc."
          />
        )}
      </RequestState>
      </div>
    </div>
  );
}

export function ApiVehicleDetailPage() {
  const { vehicleId } = useParams();
  const [params] = useSearchParams();
  const { state } = useLocation();
  const branchesRequest = useApiData("/branches");
  const selectedTrip = tripSearch(params);
  const branchName = id => (Array.isArray(branchesRequest.data) ? branchesRequest.data : []).find(branch => branch.id === id)?.name || "Chưa xác định";
  const vehicleRequest = useApiData(
    `/vehicles/${encodeURIComponent(vehicleId)}`,
  );
  const catalogRequest = useApiData("/vehicles/catalog");
  const vehicleReviewsRequest = useApiData(
    `/vehicles/${encodeURIComponent(vehicleId)}/reviews`,
  );
  const vehicle = vehicleRequest.data
    ? normalizeVehicle(vehicleRequest.data, catalogRequest.data)
    : null;
  const loading = vehicleRequest.loading || catalogRequest.loading;
  const error = vehicleRequest.error || catalogRequest.error;
  const retry = () => {
    catalogRequest.reload();
    reloadAll(vehicleRequest, branchesRequest, vehicleReviewsRequest);
  };
  // Coming from a card, its photo and name stay on screen while the rest loads. The price waits for the server.
  const preview = state?.preview?.id === vehicleId ? state.preview : null;
  const stage = (car) => (
    <div className={preview ? "vehicle-stage is-continued" : "vehicle-stage"}>
      <VehicleGallery vehicle={car}>
        <div className="vehicle-stage-title">
          <div className="wrap">
            <h1>{car.name}</h1>
            <p>{car.price == null ? "Đang tải giá thuê" : <><strong>{money(car.price)}</strong> một ngày</>}</p>
          </div>
        </div>
      </VehicleGallery>
    </div>
  );
  if (loading && preview)
    return (
      <div className="night">
        {stage(preview)}
        <div className="wrap pb-24 pt-10"><LoadingSkeleton rows={3} /></div>
      </div>
    );
  if (loading || error || !vehicle) {
    return (
      <div className="night">
        <div className="wrap pb-24 pt-10">
          <h1 className="page-title mb-8">Chi tiết xe</h1>
          <RequestState loading={loading} error={error} onRetry={retry}>
            <Missing title="Không tìm thấy xe" back="/vehicles" />
          </RequestState>
        </div>
      </div>
    );
  }
  const currentBranch = branchesRequest.loading ? "Đang tải tên chi nhánh…" : branchesRequest.error ? "Chưa tải được tên chi nhánh" : branchName(vehicle.currentBranchId);
  return (
    <div className="night">
      {stage(vehicle)}

      <div className="vehicle-info wrap">
        <div>
          <p className="vehicle-lede">{vehicle.description || "Chưa có mô tả cho xe này."}</p>
          <dl className="vehicle-facts">
            <div><dt>Hãng xe</dt><dd>{vehicle.brand}</dd></div>
            <div><dt>Loại xe</dt><dd>{vehicle.category}</dd></div>
            <div><dt>Số chỗ, gồm người lái</dt><dd>{vehicle.seats}</dd></div>
            <div><dt>Hộp số</dt><dd>{vehicle.transmission}</dd></div>
            <div><dt>Chi nhánh hiện tại</dt><dd>{currentBranch}</dd></div>
            <div><dt>Tình trạng</dt><dd>{operationalLabels[vehicle.status] || "Tạm ngưng"}</dd></div>
          </dl>
          {branchesRequest.error ? <button type="button" className="btn-secondary mt-3" onClick={branchesRequest.reload}>Tải lại tên chi nhánh</button> : null}
          <section className="vehicle-extras">
            {vehicle.amenities.length ? (
              <>
                <h2>Tiện nghi ({vehicle.amenities.length})</h2>
                <ul>{vehicle.amenities.map((a) => <li key={a.id}>{a.name}</li>)}</ul>
              </>
            ) : <p className="muted">Chưa có thông tin tiện nghi được cung cấp; vui lòng xác nhận với chi nhánh.</p>}
          </section>
          <div className="vehicle-detail-tools">
            <Link className="btn-secondary" to={`/vehicles${searchSuffix(params)}`}>Về danh sách xe</Link>
            <FavoritesLink compact />
            <CompareLink />
          </div>
        </div>
        <TripStarter
          vehicle={vehicle}
          params={params}
          branches={(Array.isArray(branchesRequest.data) ? branchesRequest.data : []).filter((branch) => branch.status === "ACTIVE")}
        >
          {selectedTrip.error ? <Notice error>{selectedTrip.error}</Notice> : null}
          <div className="vehicle-card-actions"><FavoriteToggle vehicleId={vehicle.id} name={vehicle.name} /><CompareToggle vehicleId={vehicle.id} name={vehicle.name} /></div>
        </TripStarter>
      </div>

      <div className="vehicle-more day">
        <div className="wrap">
          <div className="panel"><PriceCoverage discounts={vehicle.longRentalDiscounts} rates={vehicle.dayRates} /></div>
          <VehicleConditionPanel vehicleId={vehicle.id} branchName={branchName} />
          <section className="panel">
            <h2 className="mb-4">Đánh giá của khách hàng</h2>
            <RequestState
              loading={vehicleReviewsRequest.loading}
              error={vehicleReviewsRequest.error}
              onRetry={vehicleReviewsRequest.reload}
            >
              {vehicleReviewsRequest.data?.length ? (
                vehicleReviewsRequest.data.map((review) => (
                  <article className="review" key={review.id}>
                    <p className="font-semibold">{review.rating}/5 sao</p>
                    <p className="mt-2">{review.content}</p>
                    <p className="muted mt-2 text-sm">{dateTime(review.created_at)}</p>
                  </article>
                ))
              ) : (
                <p className="muted">Xe chưa có đánh giá công khai.</p>
              )}
            </RequestState>
          </section>
        </div>
      </div>
    </div>
  );
}

function toVietnamInput(days) {
  return new Date(Date.now() + days * 86400000 + 7 * 3600000)
    .toISOString()
    .slice(0, 16);
}

export function ApiNewBookingPage() {
  const { user } = useAuth();
  const pendingEmailVerification = user?.role === "USER" && user.emailVerified === false;
  const [params] = useSearchParams();
  const vehicleId = params.get("vehicleId") || "";
  const vehicleRequest = useApiData(
    `/vehicles/${encodeURIComponent(vehicleId)}`,
    Boolean(vehicleId),
  );
  const branchesRequest = useApiData("/branches");
  const routesRequest = useApiData("/branch-routes");
  const licenseRequest = useApiData("/me/license");
  const [start, setStart] = useState(
    () => (params.get("start") || toVietnamInput(3)).slice(0,10),
  );
  const [end, setEnd] = useState(() => (params.get("end") || toVietnamInput(4)).slice(0,10));
  const [pickupChoice, setPickup] = useState(() => params.get("pickupBranchId"));
  // null follows pickup; an explicit empty value requires the customer to choose.
  const [dropoffChoice, setDropoff] = useState(() => params.get("returnBranchId"));
  const [pickupTime, setPickupTime] = useState("");
  const [returnTime, setReturnTime] = useState("");
  const [childSeats, setChildSeats] = useState(NO_SEATS);
  const [now] = useState(() => Date.now());
  const [quoteValue, setQuote] = useState(null);
  const [quoteInput, setQuoteInput] = useState(null);
  const [error, setError] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [returnPolicyAccepted, setReturnPolicyAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();
  const [quoteRequestGeneration] = useState(createRequestGeneration);
  const branches = (branchesRequest.data || []).filter(
    (branch) => branch.status === "ACTIVE",
  );
  const normalized = vehicleRequest.data
    ? normalizeVehicle(vehicleRequest.data, null)
    : null;
  const pickupSlots = slotsFor(start, now), pickupHour = pickupSlots.includes(pickupTime) ? pickupTime : "";
  const defaultPickup = vehicleRequest.data?.currentBranchId;
  const requestedPickup = pickupChoice ?? defaultPickup;
  const pickup = branches.some((branch) => branch.id === requestedPickup) ? requestedPickup : "";
  const routes = (routesRequest.data || []).filter(
    (route) => route.enabled && route.pickupBranchId === pickup &&
      branches.some((branch) => branch.id === route.returnBranchId),
  );
  const requestedDropoff = dropoffChoice ?? pickup;
  const dropoff = routes.some((route) => route.returnBranchId === requestedDropoff) ? requestedDropoff : "";
  const seatStock = branches.find((branch) => branch.id === pickup), oneWay = Boolean(dropoff) && dropoff !== pickup;
  const seats = seatInput(childSeats, seatStock, oneWay);
  useLayoutEffect(() => {
    quoteRequestGeneration.invalidate();
  }, [quoteRequestGeneration, vehicleId, pickup, dropoff, start, end, seats.childSeats, seats.boosterSeats]);

  function getCurrentInput() {
    return {
      vehicleId,
      pickupBranchId: pickup,
      returnBranchId: dropoff,
      pickupDate: start,
      returnDate: end,
      ...seats,
    };
  }

  const quote =
    !vehicleRequest.loading && !branchesRequest.loading && !routesRequest.loading &&
    !vehicleRequest.error && !branchesRequest.error && !routesRequest.error &&
    quoteInput && sameBookingInput(getCurrentInput(), quoteInput)
      ? quoteValue
      : null;

  function inputChanged(input) {
    return !sameBookingInput(input, quoteInput);
  }

  function updateQuoteField(field, setter, value) {
    quoteRequestGeneration.invalidate();
    setQuote(null);
    setQuoteInput(null);
    setAccepted(false);
    setReturnPolicyAccepted(false);
    setError("");
    setBusy(false);
    setter(value);
  }

  async function checkQuote(event) {
    event.preventDefault();
    if (!pickup || !dropoff) {
      setError("Hãy chọn chi nhánh nhận và tuyến trả xe đang mở.");
      return;
    }
    setError("");
    setAccepted(false);
    setReturnPolicyAccepted(false);
    setBusy(true);

    const input = getCurrentInput();
    const thisRequestId = quoteRequestGeneration.begin();
    setQuote(null);
    setQuoteInput(input);

    try {
      const result = await quoteBooking(input);
      if (
        !quoteRequestIsCurrent(
          quoteRequestGeneration,
          thisRequestId,
          input,
          getCurrentInput(),
        )
      ) return;
      setQuote(result);
    } catch (requestError) {
      if (
        quoteRequestIsCurrent(
          quoteRequestGeneration,
          thisRequestId,
          input,
          getCurrentInput(),
        )
      ) {
        setError(
          getErrorMessage(requestError, "Không thể kiểm tra giá và lịch xe."),
        );
      }
    } finally {
      if (quoteRequestGeneration.isCurrent(thisRequestId)) {
        setBusy(false);
      }
    }
  }

  async function submitBooking() {
    if (pendingEmailVerification) {
      setError("Bạn cần xác thực email trước khi gửi yêu cầu thuê.");
      return;
    }
    if (!returnTime || (pickupSlots.length > 0 && !pickupHour)) {
      setError("Hãy chọn giờ nhận và giờ trả xe.");
      return;
    }
    if (!quote || !accepted || busy || !readiness.canSubmit || (quote.returnPolicy && !returnPolicyAccepted)) return;
    if (inputChanged(getCurrentInput())) {
      setError("Thông tin đã thay đổi. Vui lòng kiểm tra lại báo giá.");
      setQuote(null);
      setQuoteInput(null);
      setAccepted(false);
      setReturnPolicyAccepted(false);
      return;
    }
    setError("");
    setBusy(true);
    setSubmitting(true);
    try {
      const currentInput = getCurrentInput();
      const booking = await createBooking({
        ...currentInput,
        expectedTotal: quote.total,
        pickupTime: pickupHour,
        returnTime,
        ...(quote.returnPolicy ? { returnPolicyVersion: quote.returnPolicy.version, returnPolicyAccepted, surcharges: quote.returnPolicy.terms?.surcharges } : {}),
      });
      navigate(`/user/bookings/${booking.id}`, {
        replace: true,
        state: { created: true },
      });
    } catch (requestError) {
      setQuote(null);
      setQuoteInput(null);
      setAccepted(false);
      setReturnPolicyAccepted(false);
      setError(getErrorMessage(requestError, "Không thể tạo yêu cầu thuê."));
    } finally {
      setBusy(false);
      setSubmitting(false);
    }
  }

  const loading =
    vehicleRequest.loading || branchesRequest.loading || routesRequest.loading;
  const loadError =
    vehicleRequest.error || branchesRequest.error || routesRequest.error;
  const reloading = loading || licenseRequest.loading;
  // Fetches the data again (e.g. staff just reviewed the licence) and keeps the trip on the form; the quote is checked again.
  function reloadPage() {
    quoteRequestGeneration.invalidate();
    setQuote(null);
    setQuoteInput(null);
    setAccepted(false);
    setReturnPolicyAccepted(false);
    setError("");
    setBusy(false);
    vehicleRequest.reload();
    branchesRequest.reload();
    routesRequest.reload();
    licenseRequest.reload();
  }
  const readiness = licenseReadiness({
    loading: licenseRequest.loading,
    error: licenseRequest.error,
    license: licenseRequest.data,
  });
  const ReadinessIcon = { success: CircleCheck, warning: CircleAlert, error: CircleX }[readiness.tone] || LoaderCircle;
  const profileLink = profilePathWithReturn(bookingReturnPath(params, {
    vehicleId, start, end, pickupBranchId: pickup, returnBranchId: dropoff,
  }));
  return (
    <Page
      title="Chuyến đi của bạn"
      description="Chọn thời gian và nơi nhận/trả, kiểm tra báo giá rồi gửi yêu cầu thuê."
      actions={
        <div className="flex flex-wrap gap-3">
          <button type="button" className="btn-secondary" onClick={reloadPage} disabled={reloading || submitting}>
            {reloading ? "Đang tải lại..." : "Tải lại trang"}
          </button>
          <Link className="btn-secondary" to={`/vehicles${searchSuffix(params)}`}>
            Quay lại danh sách xe
          </Link>
        </div>
      }
    >
      {pendingEmailVerification ? <Notice error>Hãy <Link className="underline" to="/verify-email">xác thực email</Link> trước khi gửi yêu cầu thuê hoặc vào luồng cọc.</Notice> : null}
      <RequestState
        loading={loading}
        error={loadError}
        onRetry={() => {
          vehicleRequest.reload();
          branchesRequest.reload();
          routesRequest.reload();
        }}
      >
        {!normalized ? (
          <Missing title="Không tìm thấy xe để đặt" />
        ) : (
          <div className="booking-layout">
            <aside className="booking-car" aria-label="Xe và chuyến đi">
              <VehicleVisual vehicle={normalized} />
              <div>
                <h2>{normalized.name}</h2>
                <p>{normalized.seats} chỗ, {normalized.transmission.toLocaleLowerCase("vi")}. {money(normalized.price)} một ngày.</p>
              </div>
              <dl>
                {[["Nhận xe", start, pickup, pickupHour], ["Trả xe", end, dropoff, returnTime]].map(([label, day, branchId, hour]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd><strong>{day ? dateOnly(day) : "Chưa chọn ngày"}</strong>{hour || NO_APPOINTMENT}<br />{branches.find((branch) => branch.id === branchId)?.name || "Chưa chọn chi nhánh"}</dd>
                  </div>
                ))}
                {quote ? <div><dt>Tổng báo giá</dt><dd><strong>{money(quote.total)}</strong>{quote.rentalDays} ngày thuê</dd></div> : null}
              </dl>
            </aside>
            <div className="space-y-6">
              <form className="panel space-y-5" aria-label="Chuyến đi thuê xe" onSubmit={checkQuote}>
                <h2 className="text-lg font-semibold"><span className="rental-step">1</span>Chuyến đi</h2>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Ngày nhận (giờ Việt Nam)">
                    <input
                      type="date"
                      required
                      disabled={submitting}
                      min={toVietnamInput(0).slice(0,10)}
                      value={start}
                      onChange={(event) => {
                        updateQuoteField("start", setStart, event.target.value);
                      }}
                    />
                  </Field>
                  <Field label="Ngày trả (giờ Việt Nam)">
                    <input
                      type="date"
                      required
                      disabled={submitting}
                      min={start}
                      value={end}
                      onChange={(event) => {
                        updateQuoteField("end", setEnd, event.target.value);
                      }}
                    />
                  </Field>
                  {/* Expected hours: they do not change the quote, so choosing them keeps it. */}
                  <SlotField label="Giờ nhận xe" value={pickupHour} slots={pickupSlots} onChange={setPickupTime} required={pickupSlots.length > 0} disabled={submitting} />
                  <SlotField label="Giờ trả xe" value={returnTime} onChange={setReturnTime} required disabled={submitting} />
                  <Field label="Chi nhánh nhận xe">
                    <select
                      required
                      disabled={submitting}
                      value={pickup}
                      onChange={(event) => {
                        const nextPickup = event.target.value;
                        const followsPickup = dropoffChoice === null || dropoffChoice === pickup;
                        const stillValid = (routesRequest.data || []).some((route) =>
                          route.enabled && route.pickupBranchId === nextPickup && route.returnBranchId === dropoff &&
                          branches.some((branch) => branch.id === dropoff));
                        setDropoff(followsPickup ? null : stillValid ? dropoffChoice : "");
                        updateQuoteField(
                          "pickup",
                          setPickup,
                          event.target.value,
                        );
                      }}
                    >
                      <option value="">Chọn chi nhánh nhận xe</option>
                      {branches.map((branch) => (
                        <option key={branch.id} value={branch.id}>
                          {branch.name}, {branch.address}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Chi nhánh trả xe">
                    <select
                      required
                      disabled={submitting}
                      value={dropoff}
                      onChange={(event) => {
                        updateQuoteField(
                          "dropoff",
                          setDropoff,
                          event.target.value,
                        );
                      }}
                    >
                      <option value="">Chọn chi nhánh trả xe</option>
                      {routes.map((route) => {
                        const branch = branches.find(
                          (item) => item.id === route.returnBranchId,
                        );
                        return branch ? (
                          <option key={route.id} value={route.returnBranchId}>
                            {branch.name}, phí tuyến {money(route.fee)}
                          </option>
                        ) : null;
                      })}
                    </select>
                  </Field>
                </div>
                <ChildSeatPicker stock={seatStock} oneWay={oneWay} value={{ seats: seats.childSeats || 0, boosters: seats.boosterSeats || 0 }} disabled={submitting}
                  onChange={(value) => updateQuoteField("childSeats", setChildSeats, value)} />
                <p className="text-sm text-muted">Giờ nhận và trả là giờ dự kiến để chi nhánh chuẩn bị, không làm thay đổi tiền thuê. Bạn đổi được trước ngày nhận xe.{pickupSlots.length ? "" : " Hôm nay đã hết khung giờ hẹn, hãy liên hệ chi nhánh trước khi đến."}</p>
                {pickup && !dropoff && routes.length ? (
                  <Notice>Chưa có điểm trả hợp lệ được chọn. Vui lòng chủ động chọn chi nhánh trả; hệ thống không tự chọn tuyến có phí.</Notice>
                ) : null}
                <section
                  className={`license-readiness license-readiness-${readiness.tone}`}
                  aria-label="Điều kiện GPLX"
                  role="status"
                  data-state={readiness.state}
                >
                  <ReadinessIcon size={24} aria-hidden="true" />
                  <div>
                  <p className="font-semibold">{readiness.title}</p>
                  {readiness.detail ? <p className="mt-1">{readiness.detail}</p> : null}
                  <p className="mt-1 text-muted">GPLX cần phù hợp với xe và còn hạn đến hết chuyến; báo giá kiểm tra điều này.</p>
                  {readiness.state === "ERROR" ? (
                    <button type="button" className="btn-secondary mt-2" onClick={licenseRequest.reload}>Tải lại hồ sơ GPLX</button>
                  ) : readiness.action ? (
                    <Link className="btn-secondary mt-2 inline-flex" to={profileLink}>{readiness.action}</Link>
                  ) : readiness.state !== "LOADING" ? (
                    <Link className="text-link inline-block py-2" to={profileLink}>Xem hồ sơ GPLX</Link>
                  ) : null}
                  </div>
                </section>
                {!routes.length ? (
                  <Notice error>
                    Không có tuyến trả xe đang mở từ chi nhánh nhận đã chọn.
                    Chọn chi nhánh khác hoặc liên hệ quản trị viên.
                  </Notice>
                ) : null}
                {error ? <Notice error>{error}</Notice> : null}
                {error.toLocaleLowerCase("vi").includes("gplx") ? (
                  <Link className="btn-secondary" to={profileLink}>
                    Cập nhật giấy phép lái xe
                  </Link>
                ) : null}
                <button className="btn" disabled={busy || !pickup || !dropoff}>
                  {busy ? "Đang kiểm tra..." : "Kiểm tra lịch & báo giá"}
                </button>
              </form>
              {quote ? (
                <section className="panel quote-in space-y-4" aria-label="Báo giá chuyến đi">
                  <h2 className="text-lg font-semibold"><span className="rental-step">2</span>Báo giá chuyến đi</h2>
                  <dl className="receipt">
                    <RentRows price={quote} />
                    <div><dt>Phí tuyến một chiều</dt><dd>{money(quote.oneWayFee)}</dd></div>
                    {quote.childSeats ? <div><dt>Ghế trẻ em: {quote.childSeats.label}</dt><dd>Miễn phí</dd></div> : null}
                    <div className="receipt-total"><dt>Tổng báo giá</dt><dd>{money(quote.total)}</dd></div>
                  </dl>
                  <NextDiscount discounts={quote.longRental?.discounts} days={quote.rentalDays} daily={quote.dailyPrice} raisedFor={quote.dayPrices ? null : undefined} />
                  {quote.deposit?.required ? (
                    <div className="space-y-3" aria-label="Cọc giữ chỗ dự kiến">
                      <dl className="receipt">
                        <div><dt>Cọc giữ chỗ dự kiến (đã gồm trong tổng)</dt><dd>{money(quote.deposit.amount)}</dd></div>
                        <div><dt>Còn lại sau khi đóng cọc</dt><dd>{money(Math.max(0, quote.total - quote.deposit.amount))}</dd></div>
                      </dl>
                      <p className="text-sm">Cọc được tính vào tiền thuê xe, không phải cọc bảo đảm hư hỏng. Chỉ đóng cọc sau khi nhân viên kiểm tra hồ sơ và mở yêu cầu thanh toán.</p>
                      {quote.deposit.method === "DEMO_QR_MANUAL" ? <p className="text-sm">Đặt cọc bằng chuyển khoản QR sau khi hồ sơ được duyệt.</p> : <p className="text-sm">Thanh toán cọc qua VNPAY Sandbox, chỉ để thử nghiệm.</p>}
                    </div>
                  ) : <p className="text-sm font-medium">Báo giá này không yêu cầu cọc giữ chỗ.</p>}
                  <p className="text-sm" data-testid="quote-remainder">{quoteRemainderSentence(quote, money)}</p>
                  <PriceCoverage discounts={quote.longRental?.discounts} rates={quote.dayPrices?.rates} oneWayFee={quote.oneWayFee || 0} heading="h3" />
                  <p className="booking-quote-warning">
                    <CircleAlert size={20} aria-hidden="true" />
                    <span>{quote.deposit?.required
                      ? "Báo giá không giữ chỗ và không xác nhận đã thanh toán. Giá, lịch xe và số cọc được kiểm tra lại khi gửi yêu cầu."
                      : "Báo giá không giữ chỗ và không xác nhận đã thanh toán. Giá và lịch xe được kiểm tra lại khi gửi yêu cầu."}
                    {" "}Yêu cầu chỉ được tạo nếu báo giá còn khớp.</span>
                  </p>
                  <ReturnPolicySummary policy={quote.returnPolicy} />
                  {quote.returnPolicy && <label className="check-line">
                    <input type="checkbox" checked={returnPolicyAccepted} onChange={event => setReturnPolicyAccepted(event.target.checked)} />
                    Tôi đã đọc chính sách trả xe{quote.returnPolicy.terms?.surcharges ? " và bảng phụ phí" : " sớm/muộn"}.
                  </label>}
                  <h2 className="rental-send-heading text-lg font-semibold"><span className="rental-step">3</span>Gửi yêu cầu</h2>
                  <label className="check-line">
                    <input
                      type="checkbox"
                      checked={accepted}
                      onChange={(event) => setAccepted(event.target.checked)}
                    />
                    Tôi xác nhận thời gian, chi nhánh và tổng báo giá.
                  </label>
                  <p className="text-sm text-muted">Xác nhận báo giá không phải ký hợp đồng. Hợp đồng được phát hành khi yêu cầu được xác nhận.</p>
                  {!readiness.canSubmit ? (
                    <p className="text-sm font-medium" role="note">
                      Chưa gửi được: {readiness.blockReason}{" "}
                      {readiness.action ? <Link className="underline" to={profileLink}>{readiness.action}</Link> : null}
                    </p>
                  ) : null}
                  <button
                    className="btn"
                    disabled={pendingEmailVerification || !accepted || busy || !readiness.canSubmit || Boolean(quote.returnPolicy && !returnPolicyAccepted)}
                    onClick={submitBooking}
                  >
                    {busy ? "Đang gửi..." : "Gửi yêu cầu thuê"}
                  </button>
                </section>
              ) : <p role="status" className="text-sm text-muted">Báo giá sẽ hiển thị sau khi kiểm tra lịch và tuyến nhận/trả.</p>}
            </div>
          </div>
        )}
      </RequestState>
    </Page>
  );
}

/** Orders whose customer can plan the trip route (tab "Lộ trình chuyến đi" of the booking detail page). */
const TRIP_ROUTE_STATUSES = ["PENDING", "CONFIRMED", "IN_PROGRESS"];

/** A page-wide retry: the main request, and whichever of the others failed with it. */
function reloadAll(main, ...others) {
  main.reload();
  others.forEach((other) => { if (other.error) other.reload(); });
}

export function ApiBookingListPage({ area = "user", mode = "all" }) {
  const request = useApiData("/bookings");
  const isUser = area === "user";
  // The list of bookings has no photos; the public car list does. Without it a drawing stands in.
  const carsRequest = useApiData("/vehicles", isUser);
  const [params] = useSearchParams();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState(
    mode === "handover" ? (params.get("group") === "delivered" ? "IN_PROGRESS" : "CONFIRMED") : mode === "return" ? "IN_PROGRESS" : "",
  );
  const [queue, setQueue] = useState("all");
  const [depositPhase,setDepositPhase]=useState("");
  const [qrStage, setQrStage] = useState("");
  const [returnDebt,setReturnDebt]=useState(false);
  const [scheduleWarning, setScheduleWarning] = useState('');
  const [queueDate, setQueueDate] = useState(() => vietnamDay(Date.now()));
  const [sort, setSort] = useState("createdAt_desc");
  const [page, setPage] = useState(1);
  const [copyFeedback, setCopyFeedback] = useState({});
  const [manualCopyId, setManualCopyId] = useState(null);
  const now = useNow();

  const isFilterActive = area === "admin";
  const rows = visibleBookings(request.data, {
    query,
    status,
    queue,
    date: queueDate,
    mode,
    now,
    sort: isFilterActive ? sort : isUser ? "createdAt_desc" : "visit_asc",
    depositPhase,
    qrStage,
    returnDebt,
    scheduleWarning: area === 'user' ? '' : scheduleWarning,
  });

  const pageSize = 20;
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const activePage = Math.min(Math.max(1, page), totalPages);

  const filterKey = `${query}|${status}|${queue}|${queueDate}|${sort}|${depositPhase}|${qrStage}|${returnDebt}|${scheduleWarning}`;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);

  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey);
    setPage(1);
  }

  const pagedRows = isFilterActive
    ? rows.slice((activePage - 1) * pageSize, activePage * pageSize)
    : rows;

  const cars = new Map((isUser && Array.isArray(carsRequest.data) ? carsRequest.data : []).map((car) => [car.id, normalizeVehicle(car)]));
  const noTripYet = isUser && !request.loading && !request.error && !(request.data || []).length;
  const statusLabels = workStatusLabels[mode] || bookingStatusLabels;
  const title =
    area === "user"
      ? "Đơn thuê của tôi"
      : area === "admin"
        ? "Tra cứu đơn thuê"
        : mode === "handover"
          ? "Bàn giao xe"
          : mode === "return"
            ? "Nhận trả xe"
            : "Hàng đợi xử lý";

  async function handleCopyId(id) {
    try {
      if (!navigator?.clipboard?.writeText) {
        throw new Error("Clipboard API not available");
      }
      await navigator.clipboard.writeText(id);
      setCopyFeedback((prev) => ({ ...prev, [id]: "Đã sao chép mã đầy đủ" }));
      setManualCopyId(null);
    } catch {
      setCopyFeedback((prev) => ({
        ...prev,
        [id]: "Không thể sao chép tự động, vui lòng chọn mã bên dưới",
      }));
      setManualCopyId(id);
    }
  }

  return (
    <Page
      title={title}
      actions={<button type="button" className="btn-secondary" disabled={request.loading} onClick={() => reloadAll(request, carsRequest)}>Tải lại danh sách</button>}
    >
      {noTripYet ? null : <>
      <div className={`urban-filter mb-6 grid gap-4 sm:grid-cols-2 ${isFilterActive ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
        <Field label={isUser ? "Tìm mã đơn hoặc xe" : "Tìm mã đơn, xe hoặc khách hàng"}>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </Field>

        {(area === 'admin' || mode === 'return') && <label className="check-line"><input type="checkbox" checked={returnDebt} onChange={e => { setReturnDebt(e.target.checked); if(e.target.checked){setStatus('');setQueue('all');setDepositPhase('');} }} />Đã trả — còn khoản vượt hạn</label>}
        <Field label="Trạng thái">
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="">{mode === "handover" ? "Tất cả đơn bàn giao" : mode === "return" ? "Tất cả đơn nhận trả" : "Tất cả"}</option>
            {Object.keys(statusLabels).map((value) => (
              <option key={value} value={value}>
                {statusLabels[value]}
              </option>
            ))}
          </select>
        </Field>
        {area !== 'user' ? <Field label="Cảnh báo lịch xe">
          <select value={scheduleWarning} onChange={event => setScheduleWarning(event.target.value)}>
            <option value="">Tất cả</option><option value="early">Cần theo dõi</option><option value="overdue">Xe quá hạn / chưa về</option><option value="missed">Quá ngày nhận, chưa giao</option><option value="extension">Chờ xử lý gia hạn</option>
          </select>
        </Field> : null}
        <div className="space-y-3">
        <Field label={isUser ? "Ngày tạo đơn" : "Hàng đợi"}>
          <select value={queue} onChange={event => setQueue(event.target.value)}>
            <option value="all">Tất cả</option><option value="today">Hôm nay</option><option value="date">Chọn ngày</option>
          </select>
        </Field>
        {queue === "date" ? (
          <Field label={isUser ? "Tạo trong ngày" : "Ngày trong hàng đợi"}>
            <input type="date" value={queueDate} onChange={event => setQueueDate(event.target.value)} />
          </Field>
        ) : null}
        </div>
        {area === 'staff' && mode === 'all' ? <Field label="Giai đoạn cọc"><select value={depositPhase} onChange={e=>setDepositPhase(e.target.value)}>
          <option value="">Tất cả giai đoạn</option><option value="profile">Chờ kiểm tra hồ sơ</option><option value="payment">Chờ đóng cọc</option><option value="review">Khách đã báo · Chờ đối soát</option>
        </select></Field> : null}
        {area === 'staff' && mode === 'all' ? <Field label="Tình trạng cọc"><select value={qrStage} onChange={e=>setQrStage(e.target.value)}>
          <option value="">Tất cả</option>
          {qrReconciliationStages.map(stage => <option key={stage} value={stage}>{qrReconciliationStageLabel({ stage })}</option>)}
        </select></Field> : null}
        {isFilterActive ? (
          <Field label="Sắp xếp">
            <select value={sort} onChange={(event) => setSort(event.target.value)}>
              {Object.keys(bookingSortLabels).map((val) => (
                <option key={val} value={val}>
                  {bookingSortLabels[val]}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
      </div>
      {queue === "date" && !queueDate ? <p className="mb-4 text-sm text-muted" role="status">{isUser ? "Chọn một ngày để xem đơn tạo trong ngày đó." : "Vui lòng chọn ngày để xem đơn trong hàng đợi."}</p> : null}
      <p className="mb-4 text-sm text-muted" aria-live="polite">
        {request.loading
          ? "Đang tải đơn…"
          : request.error
            ? "Chưa tải được danh sách"
            : isFilterActive
              ? `Hiển thị ${pagedRows.length}/${rows.length} đơn · Trang ${activePage}/${totalPages} · ${bookingSortLabels[sort] || "Mới tạo trước"}`
                : isUser ? `${rows.length} đơn, mới tạo trước` : `${rows.length} đơn phù hợp, xếp theo ngày và giờ hẹn`}
      </p>
      </>}
      <RequestState
        loading={request.loading}
        error={request.error}
        onRetry={() => reloadAll(request, carsRequest)}
        shape={isUser ? "trips" : undefined}
      >
        {isUser && rows.length ? tripGroups(rows).map(([name, trips]) => (
          <section className="trip-group" key={name}>
            <h2>{name}</h2>
            {trips.map((booking) => <TripRow key={booking.id} booking={booking} vehicle={cars.get(booking.vehicleId)} hasRoute={TRIP_ROUTE_STATUSES.includes(booking.status)} />)}
          </section>
        )) : rows.length ? (
          <div className={isFilterActive ? "space-y-4" : "work-list"}>
            {isFilterActive ? <AdminBookingTable bookings={pagedRows} onCopy={handleCopyId} copyFeedback={copyFeedback} manualCopyId={manualCopyId} /> : pagedRows.map((booking) => (
              <WorkRow key={booking.id} booking={booking} mode={mode}>
                {mode === "all" && booking.qrReconciliation ? <StaffQrReconciliationSummary booking={booking} /> : null}
              </WorkRow>
            ))}

            {isFilterActive && totalPages > 1 ? (
              <nav aria-label="Phân trang danh sách đơn" className="mt-6 flex items-center justify-between border-t border-slate-200 pt-4">
                <span className="text-sm text-slate-600">
                  Trang {activePage} / {totalPages} ({rows.length} đơn)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={activePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Trang trước
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={activePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Trang sau
                  </button>
                </div>
              </nav>
            ) : null}
          </div>
        ) : noTripYet ? (
          <EmptyState
            icon={CalendarDays}
            title="Bạn chưa có đơn thuê nào"
            description="Chọn xe, ngày nhận và ngày trả rồi gửi yêu cầu. Đơn của bạn sẽ hiện ở đây cùng việc cần làm tiếp theo."
            action={<Link className="btn" to="/vehicles">Tìm xe</Link>}
          />
        ) : (
          <EmptyState
            title="Không có đơn phù hợp"
            description={isUser ? "Thử đổi từ khóa, trạng thái hoặc ngày tạo đơn." : "Thử thay đổi từ khóa, trạng thái hoặc chọn hàng đợi Tất cả."}
          />
        )}
      </RequestState>
    </Page>
  );
}

export function BookingReviewSection({
  booking,
  area = "user",
  bookingReviewRequest,
  submitReview,
  rating,
  setRating,
  review,
  setReview,
  reviewBusy,
}) {
  if (area !== "user" || booking?.status !== "COMPLETED") return null;

  if (bookingReviewRequest.loading) {
    return (
      <section className="panel space-y-2">
        <p role="status">Đang tải đánh giá...</p>
        <LoadingSkeleton rows={2} />
      </section>
    );
  }

  if (bookingReviewRequest.error) {
    return (
      <section className="panel space-y-2">
        <Notice error>{bookingReviewRequest.error}</Notice>
        <button
          className="btn-secondary"
          onClick={bookingReviewRequest.reload}
          type="button"
        >
          Thử tải lại đánh giá
        </button>
      </section>
    );
  }

  if (bookingReviewRequest.data) {
    return (
      <section className="panel space-y-2">
        <h2 className="text-lg font-semibold">Đánh giá của bạn</h2>
        <p className="font-semibold">
          {bookingReviewRequest.data.rating}/5 sao
        </p>
        <p className="whitespace-pre-line text-sm leading-6 text-slate-700">
          {bookingReviewRequest.data.content}
        </p>
        <p className="text-xs text-slate-500">
          {dateTime(bookingReviewRequest.data.created_at)}
          {bookingReviewRequest.data.hidden ? " (đang ẩn bởi kiểm duyệt)" : ""}
        </p>
      </section>
    );
  }

  return (
    <form className="panel space-y-4" onSubmit={submitReview}>
      <h2 className="text-lg font-semibold">Đánh giá chuyến thuê</h2>
      <Field label="Mức hài lòng">
        <select
          value={rating}
          onChange={(event) => setRating(event.target.value)}
        >
          {[5, 4, 3, 2, 1].map((value) => (
            <option key={value} value={value}>
              {value} sao
            </option>
          ))}
        </select>
      </Field>
      <Field label="Nội dung">
        <textarea
          required
          maxLength={1000}
          rows={4}
          value={review}
          onChange={(event) => setReview(event.target.value)}
        />
      </Field>
      <button className="btn" disabled={reviewBusy}>
        {reviewBusy ? "Đang gửi..." : "Gửi đánh giá"}
      </button>
    </form>
  );
}

/** What was written down when the car was handed over and when it came back. */
function HandoverRecords({ records, area }) {
  if (!records?.length) return null;
  const when = (value) => (area === "admin" ? adminDateFormat(value, { withTime: true }) : dateTime(value));
  const comparison = readingsComparison(records);
  return (
    <section className="panel">
      <h2 className="mb-4 text-lg font-semibold">Biên bản giao nhận</h2>
      <div className="space-y-4">
        {records.map((record, index) => (
          <article className="border-t border-slate-100 pt-4" key={`${record.kind}-${index}`}>
            <h3 className="font-semibold">{record.kind === "HANDOVER" ? "Giao xe" : "Nhận trả xe"}</h3>
            <p className="mt-1 text-sm text-slate-500">{when(record.occurred_at)}</p>
            <p className="mt-2 text-sm leading-6">{record.condition_note}</p>
            {record.odometer_km !== null && record.odometer_km !== undefined ? (
              <p className="mt-1 text-sm" data-testid={`readings-${record.kind}`}>
                Nhiên liệu {fuelLabel(record.fuel_level)} · đồng hồ {kmLabel(record.odometer_km)}
                {record.kind === "RETURN" && comparison ? ` · ${comparison}` : ""}
              </p>
            ) : null}
            {record.license_points_checked ? <p className="mt-1 text-sm">Nhân viên đã xem GPLX còn điểm.</p> : null}
            {record.handover_checklist ? <ul className="mt-1 list-disc pl-5 text-sm" aria-label="Đã làm khi giao xe">{HANDOVER_CHECKLIST.filter(([code]) => record.handover_checklist.split(",").includes(code)).map(([code, label]) => <li key={code}>{label}</li>)}</ul> : null}
            {seatRecord(record, records) ? <p className="mt-1 text-sm">{seatRecord(record, records)}</p> : null}
            {record.maintenance ? <p className="mt-2 text-sm font-semibold">Đã chuyển tình trạng xe sang bảo trì.</p> : null}
          </article>
        ))}
      </div>
    </section>
  );
}

export function ApiBookingDetailPage({ area = "user" }) {
  const { bookingId } = useParams();
  const request = useApiData(`/bookings/${encodeURIComponent(bookingId)}`);
  const bookingReviewRequest = useApiData(
    `/bookings/${encodeURIComponent(bookingId)}/review`,
    area === "user",
  );
  const { user: currentUser } = useAuth();
  const isUser = area === "user";
  const carsRequest = useApiData("/vehicles", isUser);
  const isStaff = currentUser?.role === "STAFF";
  const branchAssignmentsRequest = useApiData("/me/branches", isStaff);
  // L8: a confirmed booking's contract tells whether the customer has accepted it (handover waits for it).
  const contractRequest = useApiData(
    `/bookings/${encodeURIComponent(bookingId)}/contract`,
    request.data?.booking?.status === "CONFIRMED",
  );
  const reloadPage = () => reloadAll(request, bookingReviewRequest, carsRequest, branchAssignmentsRequest, contractRequest);
  // RT-FIX-RECEIPT: the deposit card is unmounted while the order reloads (RequestState), so the page keeps
  // Staff's "deposit recorded" message; it is tied to the booking id it was recorded for.
  const [depositRecorded, setDepositRecorded] = useState({ bookingId: null, text: "" });
  // RT-TABS: the open tab lives here because RequestState unmounts the page body while the order reloads.
  // RT-ROUTE-BTN: "?tab=route" (the list's route button) opens that tab; Tabs falls back to the first tab
  // when the order has no route tab.
  const [detailSearch] = useSearchParams();
  // INCIDENT-2: "?tab=incidents" (the staff alert) also works when this booking is already open.
  const wantedTab = ["route", "incidents"].includes(detailSearch.get("tab")) ? detailSearch.get("tab") : undefined;
  const [detailTab, setDetailTab] = useState(wantedTab);
  const [seenTab, setSeenTab] = useState(wantedTab);
  if (wantedTab !== seenTab) {
    setSeenTab(wantedTab);
    if (wantedTab) setDetailTab(wantedTab);
  }
  const [next, setNext] = useState("");
  const [reason, setReason] = useState("");
  const [cancellationKind, setCancellationKind] = useState('');
  const [customerContacted, setCustomerContacted] = useState(false);
  const [customerReportedAt, setCustomerReportedAt] = useState("");
  const [reportChannel, setReportChannel] = useState("");
  const [condition, setCondition] = useState("");
  const [licenseChecked, setLicenseChecked] = useState(false);
  const [licensePointsChecked, setLicensePointsChecked] = useState(false);
  const [checklist, setChecklist] = useState([]);
  const [seatsBack, setSeatsBack] = useState(NOT_COUNTED);
  const [incidentReports, setIncidentReports] = useState(0); // reloads the case list after the trip's report button
  const [maintenance, setMaintenance] = useState(false);
  // NV5: a return flagged for maintenance locks the car at once; the trips it cannot serve are listed here.
  const [returnImpact, setReturnImpact] = useState(null);
  const returnImpactSeq = useRef(0);
  const showReturnImpact = () => setReturnImpact(`impact-${++returnImpactSeq.current}`);
  const [fuelLevel, setFuelLevel] = useState("");
  const [odometerKm, setOdometerKm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [rating, setRating] = useState("5");
  const [review, setReview] = useState("");
  const [reviewBusy, setReviewBusy] = useState(false);
  const detail = request.data || {};
  const booking = detail.booking;
  const license = detail.license;
  const acceptance = booking?.status === "CONFIRMED" && !contractRequest.loading && !contractRequest.error
    ? contractAcceptance(contractRequest.data)
    : null;
  const contractBlocksHandover = handoverBlockedByContract(acceptance);
  const assignedBranchIds = new Set(
    Array.isArray(branchAssignmentsRequest.data)
      ? branchAssignmentsRequest.data
      : [],
  );
  const now = useNow();
  const prevBookingId = useRef(booking?.id);

  useEffect(() => {
    if (!booking?.id) return;
    if (prevBookingId.current === booking?.id) return;
    prevBookingId.current = booking?.id;
    setNext("");
    setReason("");
    setCancellationKind('');
    setCustomerContacted(false);
    setCustomerReportedAt("");
    setReportChannel("");
    setCondition("");
    setLicenseChecked(false);
    setLicensePointsChecked(false);
    setChecklist([]);
    setSeatsBack(NOT_COUNTED);
    setMaintenance(false);
    setError("");
    setNotice("");
  }, [booking?.id]);

  const availableActions = getBookingActions(booking, {
    role: currentUser?.role,
    assignedBranchIds,
    assignmentsReady:
      !isStaff ||
      (!branchAssignmentsRequest.loading && !branchAssignmentsRequest.error),
    now,
  });
  const regularActions = availableActions.filter(action => !(action === 'RETURNED' && booking?.returnPolicy));

  async function submitAction(event) {
    event.preventDefault();
    setError("");
    const needsReadings = next === "IN_PROGRESS" || next === "RETURNED";
    const baseline = next === "RETURNED" ? handoverBaseline(detail.records) : null;
    const readings = needsReadings
      ? readingsInput({ fuel: fuelLevel, odometer: odometerKm, required: next === "IN_PROGRESS" || Boolean(baseline), baseline })
      : { ok: true, payload: { fuelLevel: null, odometerKm: null } };
    if (!readings.ok) { setError(readings.error); return; }
    const back = next === "RETURNED" ? seatsReturned(booking, seatsBack) : { error: "", payload: {} };
    if (back.error) { setError(back.error); return; }
    const staffCancel = next === 'CANCELLED' && area !== 'user';
    const reportCancel = staffCancel && cancellationKind === 'LATE_CUSTOMER' && customerReportNeeded(booking, now, currentUser?.role);
    setBusy(true);
    try {
      await applyBookingAction(booking.id, {
        next,
        version: booking.version,
        reason: reason || null,
        condition: condition || null,
        licenseChecked,
        licensePointsChecked,
        ...(next === "IN_PROGRESS" ? { handoverChecklist: checklist } : {}),
        maintenance,
        cancellationKind: staffCancel ? cancellationKind || null : null,
        customerContacted: staffCancel && cancellationKind === 'BUSINESS' ? customerContacted : false,
        ...(reportCancel ? { customerReportedAt: toUTC(customerReportedAt), reportChannel } : {}),
        ...(needsReadings && readings.payload.odometerKm !== null ? readings.payload : {}),
        ...back.payload,
      });
      setNotice(next === "IN_PROGRESS" ? "Đã bàn giao xe thành công — đơn chuyển sang Đang thuê." : "Đã cập nhật trạng thái đơn.");
      if (next === "RETURNED" && maintenance) showReturnImpact();
      setNext("");
      setReason("");
      setCancellationKind('');
      setCustomerContacted(false);
      setCustomerReportedAt("");
      setReportChannel("");
      setCondition("");
      setFuelLevel("");
      setOdometerKm("");
      request.reload();
    } catch (actionError) {
      setError(getErrorMessage(actionError, "Không thể cập nhật đơn."));
      if (actionError.response?.status === 409) request.reload();
    } finally {
      setBusy(false);
    }
  }

  async function submitReview(event) {
    event.preventDefault();
    if (reviewBusy) return;
    setError("");
    setNotice("");
    setReviewBusy(true);
    try {
      await apiClient.post("/reviews", {
        bookingId: booking.id,
        rating: Number(rating),
        content: review,
      });
      setNotice("Đã gửi đánh giá cho đơn hoàn tất.");
      setReview("");
      bookingReviewRequest.reload();
    } catch (reviewError) {
      setError(
        getErrorMessage(
          reviewError,
          "Chỉ gửi được một đánh giá từ 1 đến 5 sao cho đơn hoàn tất.",
        ),
      );
    } finally {
      setReviewBusy(false);
    }
  }

  // RT-TABS: actions, branch notices and the return receipt stay beside the tabs, never inside one.
  const actionColumn = booking ? (
    <div className="space-y-4">
      {returnImpact && isStaff ? <MaintenanceImpactPanel key={returnImpact} vehicleId={booking.vehicleId}
        vehicleName={booking.vehicleName || "xe của đơn"} onClose={() => setReturnImpact(null)} /> : null}
      {isStaff && branchAssignmentsRequest.loading ? (
        <p role="status" className="panel text-sm text-slate-600">
          Đang tải phân công chi nhánh...
        </p>
      ) : null}
      {isStaff && branchAssignmentsRequest.error ? (
        <section className="panel space-y-3">
          <Notice error>{branchAssignmentsRequest.error}</Notice>
          <button
            className="btn-secondary"
            onClick={branchAssignmentsRequest.reload}
          >
            Tải lại phân công
          </button>
        </section>
      ) : null}
      {isStaff &&
      !branchAssignmentsRequest.loading &&
      !branchAssignmentsRequest.error &&
      !assignedBranchIds.size ? (
        <Notice error>
          Tài khoản nhân viên chưa được phân công chi nhánh; không có
          thao tác vận hành khả dụng.
        </Notice>
      ) : null}
      {availableActions.includes('RETURNED') && booking.returnPolicy ? <ReturnReceipt key={`${booking.id}-${booking.version}`} booking={booking} records={detail.records || []} onSaved={request.reload} onMaintenance={showReturnImpact} /> : null}
      {regularActions.length ? (
        <form
          className="panel h-fit space-y-4"
          onSubmit={submitAction}
        >
        <h2 className="text-lg font-semibold">{area === "user" ? "Hủy đơn thuê" : "Thao tác được phép"}</h2>
        {area === "user" ? (
          <p className="text-sm text-slate-600">Chọn hủy đơn và nhập lý do. Đơn chỉ bị hủy sau khi bạn bấm xác nhận và hệ thống xử lý thành công.</p>
        ) : null}
        <Field label={area === "user" ? "Yêu cầu xử lý" : "Chuyển trạng thái"}>
          <select
            required
            value={next}
            onChange={(event) => setNext(event.target.value)}
          >
            <option value="">Chọn thao tác</option>
            {regularActions.map((action) => (
              <option key={action} value={action}>
                {bookingActionLabels[action] || bookingStatusLabels[action] || "Thao tác chưa xác định"}
              </option>
            ))}
          </select>
        </Field>
        {["REJECTED", "CANCELLED"].includes(next) ? (
          <Field label="Lý do">
            <textarea
              required
              maxLength={2000}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
        ) : null}
        {next === 'CANCELLED' && area !== 'user' ? <Field label={booking.deposit?.required ? "Nguyên nhân hủy và chính sách hoàn cọc" : "Nguyên nhân hủy"}>
          <select required value={cancellationKind} onChange={event => { setCancellationKind(event.target.value); setCustomerContacted(false); }}>
            <option value="">Chọn nguyên nhân</option>
            {cancellationCauses(booking).map(cause => <option key={cause.value} value={cause.value}>{cause.label}</option>)}
          </select>
        </Field> : null}
        {next === 'CANCELLED' && area !== 'user' && cancellationCauses(booking).find(cause => cause.value === cancellationKind)?.refund ? (
          <p className="text-sm text-muted" data-testid="cancel-refund-rule">{cancellationCauses(booking).find(cause => cause.value === cancellationKind).refund}</p>
        ) : null}
        {next === 'CANCELLED' && area !== 'user' && cancellationKind === 'LATE_CUSTOMER' && customerReportNeeded(booking, now, currentUser?.role) ? (
          <>
            <p className="text-sm text-muted" data-testid="customer-report-rule">Đã hết ngày nhận: ghi thời điểm và kênh khách báo hủy. Khách báo sau khi hết ngày nhận thì ghi nhận khách không đến nhận (no-show).</p>
            <Field label="Thời điểm khách báo hủy (giờ Việt Nam)">
              <input type="datetime-local" required value={customerReportedAt} onChange={event => setCustomerReportedAt(event.target.value)} />
            </Field>
            <Field label="Kênh khách báo hủy">
              <select required value={reportChannel} onChange={event => setReportChannel(event.target.value)}>
                <option value="">Chọn kênh</option>
                {REPORT_CHANNELS.map(channel => <option key={channel.value} value={channel.value}>{channel.label}</option>)}
              </select>
            </Field>
          </>
        ) : null}
        {next === 'CANCELLED' && area !== 'user' && cancellationKind === 'BUSINESS' ? (
          <label className="check-line">
            <input type="checkbox" required checked={customerContacted} onChange={event => setCustomerContacted(event.target.checked)} />
            <span>Đã liên hệ báo khách rằng chi nhánh không giao được xe và ghi rõ lý do bên trên.</span>
          </label>
        ) : null}
        {["IN_PROGRESS", "RETURNED"].includes(next) ? (
          <Field label="Tình trạng xe / ghi chú">
            <textarea
              required
              maxLength={2000}
              value={condition}
              onChange={(event) => setCondition(event.target.value)}
            />
          </Field>
        ) : null}
        {["IN_PROGRESS", "RETURNED"].includes(next) ? (
          <HandoverReadingsFields
            kind={next === "IN_PROGRESS" ? "HANDOVER" : "RETURN"}
            fuel={fuelLevel}
            odometer={odometerKm}
            onFuel={setFuelLevel}
            onOdometer={setOdometerKm}
            required={next === "IN_PROGRESS" || Boolean(handoverBaseline(detail.records))}
            rates={priceList(booking)}
            baseline={next === "RETURNED" ? handoverBaseline(detail.records) : null}
            disabled={busy}
          />
        ) : null}
        {next === "IN_PROGRESS" ? (<>
          <label className="check-line">
            <input
              type="checkbox"
              required
              checked={licenseChecked}
              onChange={(event) =>
                setLicenseChecked(event.target.checked)
              }
            />{" "}
            Đã kiểm tra GPLX và xe phù hợp đến hết chuyến.
          </label>
          <label className="check-line">
            <input
              type="checkbox"
              required
              checked={licensePointsChecked}
              onChange={(event) =>
                setLicensePointsChecked(event.target.checked)
              }
            />{" "}
            Đã xem GPLX của khách còn điểm (khách mở VNeTraffic hoặc VNeID).
          </label>
          <HandoverChecklist value={checklist} onChange={setChecklist} disabled={busy} childSeats={booking.childSeats?.label} secondDriver={booking.secondDriver?.fullName} />
        </>) : null}
        {next === "IN_PROGRESS" && contractBlocksHandover ? (
          <div data-testid="handover-contract-block">
            <Notice error>Chưa giao xe được: khách chưa bấm Đồng ý hợp đồng. Nhờ khách mở hợp đồng trong tài khoản của mình và bấm Đồng ý, rồi tải lại trạng thái.</Notice>
            <button type="button" className="btn-secondary mt-2" onClick={() => contractRequest.reload()}>Tải lại trạng thái hợp đồng</button>
          </div>
        ) : null}
        {next === "IN_PROGRESS" && rentalBalanceBlocksHandover(booking) ? (
          <Notice error>{`Chưa giao xe được: cần ghi nhận phần tiền thuê còn lại (${money(booking.rentalBalance.dueAmount)}) ở khối "Phần tiền thuê còn lại" (tab Thanh toán) trước.`}</Notice>
        ) : null}
        {next === "RETURNED" ? <ChildSeatsReturned booking={booking} value={seatsBack} onChange={setSeatsBack} disabled={busy} /> : null}
        {next === "RETURNED" ? (
          <label className="check-line">
            <input
              type="checkbox"
              checked={maintenance}
              onChange={(event) =>
                setMaintenance(event.target.checked)
              }
            />{" "}
            Xe cần bảo trì sau khi nhận.
          </label>
        ) : null}
        {error ? <Notice error>{error}</Notice> : null}
        <button className="btn" disabled={busy || !next || (next === "IN_PROGRESS" && (rentalBalanceBlocksHandover(booking) || contractBlocksHandover))}>
          {busy ? "Đang xử lý..." : next === "CANCELLED" ? "Xác nhận hủy đơn" : bookingActionLabels[next] || "Chọn thao tác"}
        </button>
        </form>
      ) : null}
      {currentUser?.role === "USER" &&
      ["PENDING", "CONFIRMED"].includes(booking.status) &&
      nearPickup(booking, now) ? (
        <Notice>
          Đã sát giờ nhận xe (dưới 24 giờ). Vui lòng liên hệ nhân viên để được hỗ trợ hủy.
        </Notice>
      ) : null}
    </div>
  ) : null;

  const car = isUser && booking && Array.isArray(carsRequest.data) ? carsRequest.data.find((item) => item.id === booking.vehicleId) : null;
  const waiting = booking?.status === "PENDING", confirmed = booking?.status === "CONFIRMED", photosDue = confirmed || booking?.status === "IN_PROGRESS";
  const conditionPanel = booking ? <BookingConditionPanel key={`condition-${booking.id}`} booking={booking} role={currentUser?.role} onChanged={request.reload} /> : null;
  const depositPanel = !booking ? null : booking.deposit?.required ? <BookingDeposit key={`deposit-${booking.id}`} booking={booking} role={currentUser?.role} assignedPickup={assignedBranchIds.has(booking.pickupBranchId)} reload={request.reload} now={now} recorded={depositRecorded} onRecorded={setDepositRecorded} /> : (
    <NoShowForm key={`no-show-${booking.id}-${booking.version}`} booking={booking} role={currentUser?.role} assignedPickup={assignedBranchIds.has(booking.pickupBranchId)} now={now} onDone={request.reload} standalone />
  );

  return (
    <Page
      title={!booking ? "Chi tiết đơn thuê" : isUser ? booking.vehicleName : `Đơn thuê ${booking.id.slice(0, 8)}`}
      description={isUser ? undefined : booking?.vehicleName}
      actions={
        <div className="flex flex-wrap gap-3"><button type="button" className="btn-secondary" onClick={reloadPage} disabled={request.loading}>Tải lại đơn</button>
        <Link className="btn-secondary" to={`/${area}/bookings`}>
          Quay lại danh sách
        </Link></div>
      }
    >
      <RequestState
        loading={request.loading}
        error={request.error}
        onRetry={reloadPage}
        shape={isUser ? "ticket" : undefined}
        rows={isUser ? 1 : 3}
      >
        {!booking ? (
          <Missing title="Không tìm thấy đơn" back={`/${area}/bookings`} />
        ) : (
          <>
            {isUser ? <TripTicket booking={booking} vehicle={car ? normalizeVehicle(car) : null} history={detail.history} now={now} /> : null}
            {isUser && booking.status === "IN_PROGRESS" ? <TripIncident booking={booking} hotline={detail.hotline} handoverAt={detail.records?.find((record) => record.kind === "HANDOVER")?.occurred_at} onReported={() => setIncidentReports((count) => count + 1)} /> : null}
            <BookingIdentity key={`identity-${booking.id}`} id={booking.id} />
            {notice ? <Notice>{notice}</Notice> : null}
            {isStaff && booking.status === "IN_PROGRESS" ? (
              <p className="mb-4"><Link className="btn-secondary" to="/staff/handover?group=delivered">Xem danh sách Đã bàn giao</Link></p>
            ) : null}
            {isUser ? null : <WorkHead booking={booking} role={area === "admin" ? "ADMIN" : "STAFF"} />}
            {!isUser && booking.status === "PENDING" && booking.expiresAt && !booking.deposit?.required ? (
              <p className="mb-5 text-sm text-amber-800">
                Yêu cầu giữ lịch đến {area === "admin" ? adminDateFormat(booking.expiresAt, { withTime: true }) : dateTime(booking.expiresAt)}.
              </p>
            ) : null}
            {error ? <Notice error>{error}</Notice> : null}
            <ScheduleWarnings booking={booking} area={area} />
            {area === "user" && contractBlocksHandover ? (
              <div data-testid="user-contract-reminder">
                <Notice>
                  Bạn cần đọc và bấm Đồng ý hợp đồng trước khi nhận xe.{" "}
                  <Link className="font-semibold underline" to={`/user/bookings/${booking.id}/contract`}>Mở hợp đồng</Link>
                </Notice>
              </div>
            ) : null}
            {isUser ? (
              <Tabs
                label="Phần của đơn thuê"
                value={detailTab}
                onChange={setDetailTab}
                tabs={[
                  {
                    id: "info",
                    label: "Thông tin đơn thuê",
                    content: (
                      <div className="booking-columns">
                        {/* What the customer must act on now comes first; records of finished steps follow. */}
                        <div className="booking-stack">
                          <VehicleSwap key={`swap-${booking.id}-${booking.version}`} booking={booking} role={currentUser?.role} assignedPickup={assignedBranchIds.has(booking.pickupBranchId)} onSaved={request.reload} />
                          {waiting ? depositPanel : null}
                          {confirmed ? conditionPanel : null}
                          <AppointmentTimes key={`appointment-${booking.id}-${booking.version}`} booking={booking} role={currentUser?.role} now={now} onSaved={request.reload} />
                          <SecondDriver key={`driver-${booking.id}-${booking.version}`} booking={booking} role={currentUser?.role} onSaved={request.reload} />
                          <BookingExtension key={`extension-${booking.id}-${booking.version}`} booking={booking} role={currentUser?.role} now={now} onSaved={request.reload} />
                          <BookingReschedule key={`reschedule-${booking.id}-${booking.version}`} booking={booking} role={currentUser?.role} now={now} onSaved={request.reload} />
                          <BookingReviewSection
                            booking={booking}
                            area={area}
                            bookingReviewRequest={bookingReviewRequest}
                            submitReview={submitReview}
                            rating={rating}
                            setRating={setRating}
                            review={review}
                            setReview={setReview}
                            reviewBusy={reviewBusy}
                          />
                          <ReturnAssessmentSummary assessment={booking.returnAssessment} settlement={booking.returnSettlement} />
                          <ReturnSurcharges key={`surcharges-${booking.id}-${booking.version}`} booking={booking} role={currentUser?.role} assignedReturn={assignedBranchIds.has(booking.returnBranchId)} onSaved={request.reload} />
                          <OtherPenalties key={`penalties-${booking.id}-${booking.version}`} booking={booking} role={currentUser?.role} assignedReturn={assignedBranchIds.has(booking.returnBranchId)} onSaved={request.reload} />
                          <ReturnSettlement key={`settlement-${booking.id}-${booking.version}`} booking={booking} role={currentUser?.role} assignedReturn={assignedBranchIds.has(booking.returnBranchId)} onSaved={request.reload} />
                          <RentalBalance key={`rental-balance-${booking.id}-${booking.version}`} booking={booking} role={currentUser?.role} assignedPickup={assignedBranchIds.has(booking.pickupBranchId)} onSaved={request.reload} />
                          {waiting ? null : depositPanel}
                          {confirmed ? null : conditionPanel}
                          <HandoverRecords records={detail.records} area={area} />
                          <IncidentSection key={`incidents-${incidentReports}`} booking={booking} records={detail.records || []} area={area} />
                        </div>
                        <div className="booking-stack">
                          <section className="panel">
                            <h2 className="mb-3 text-lg font-semibold">Thông tin thuê</h2>
                            <dl className="receipt">
                              <div><dt>Người thuê</dt><dd>{booking.customerName || "—"}</dd></div>
                              <RentRows price={booking} />
                              <div><dt>Phí tuyến</dt><dd>{money(booking.oneWayFee)}</dd></div>
                              <div className="receipt-total"><dt>{totalLabel(booking)}</dt><dd>{money(booking.total)}</dd></div>
                            </dl>
                            <p className="mt-3 text-sm text-muted">Tổng tiền không xác nhận đã thanh toán.</p>
                          </section>
                          <PaymentSchedule booking={booking} />
                          <BookingProgress booking={booking} history={detail.history} role={currentUser?.role} actions={availableActions} area={area} now={now} compact />
                          {booking.returnPolicy ? <div className="panel policy-panel"><ReturnPolicySummary policy={booking.returnPolicy} /></div> : null}
                          {actionColumn}
                        </div>
                      </div>
                    ),
                  },
                  {
                    id: "route",
                    label: "Lộ trình chuyến đi",
                    hidden: !(currentUser?.role === "USER" && TRIP_ROUTE_STATUSES.includes(booking.status)),
                    content: (
                      <div className="space-y-4">
                        <TripPlanEntry booking={booking} />
                        <TripRoutePanel key={`trip-${booking.id}`} bookingId={booking.id} />
                      </div>
                    ),
                  },
                ]}
              />
            ) : (
              <div className={`work-columns ${photosDue ? "photos-due" : ""}`}>
                <div className="booking-stack">
                {/* The six photos are due before a handover or a return; afterwards they are a record. */}
                {photosDue ? conditionPanel : null}
                <Tabs
                  className="min-w-0"
                  label="Phần của đơn thuê"
                  value={detailTab}
                  onChange={setDetailTab}
                  tabs={[
                    {
                      id: "overview",
                      label: "Tổng quan",
                      content: (
                        <div className="space-y-5">
                          <VehicleSwap key={`swap-${booking.id}-${booking.version}`} booking={booking} role={currentUser?.role} assignedPickup={assignedBranchIds.has(booking.pickupBranchId)} onSaved={request.reload} />
                          <BookingExtension key={`extension-${booking.id}-${booking.version}`} booking={booking} role={currentUser?.role} assignedReturn={assignedBranchIds.has(booking.returnBranchId)} now={now} onSaved={request.reload} />
                          <section className="panel">
                            <h2 className="mb-4 text-lg font-semibold">Thông tin thuê</h2>
                            <dl className="grid gap-4 text-sm sm:grid-cols-2">
                              {[
                                ["Khách hàng", booking.customerName],
                                ["Xe", booking.vehicleName],
                                [booking.policyVersion === 'calendar-2026-10-17' ? "Ngày nhận" : "Thời gian nhận", area === "admin" ? adminBookingDate(booking, booking.startAt) : bookingDate(booking, booking.startAt)],
                                [booking.policyVersion === 'calendar-2026-10-17' ? "Ngày trả" : "Thời gian trả", area === "admin" ? adminBookingDate(booking, booking.endAt) : bookingDate(booking, booking.endAt)],
                                ...(appointmentLabel(booking) ? [["Giờ hẹn nhận", appointmentLabel(booking)], ["Giờ hẹn trả", appointmentLabel(booking, "return")]] : []),
                                ["Chi nhánh nhận", booking.pickupName],
                                [
                                  "Chi nhánh trả",
                                  booking.actualReturnBranchId
                                    ? `${booking.returnName} · đã nhận`
                                    : booking.returnName,
                                ],
                                [
                                  "Giá thuê",
                                  `${rentFormula(booking, money)}${booking.longRental?.percent ? `, giảm ${booking.longRental.percent}%` : ""}`,
                                ],
                                ["Phí tuyến", money(booking.oneWayFee)],
                                [totalLabel(booking), money(booking.total)],
                              ].map(([label, value]) => (
                                <div key={label}>
                                  <dt className="text-slate-500">{label}</dt>
                                  <dd className="mt-1 font-semibold">{value || "—"}</dd>
                                </div>
                              ))}
                            </dl>
                            <p className="mt-4 text-xs text-slate-500">
                              Tổng tiền không xác nhận đã thanh toán.
                            </p>
                          </section>
                          <BookingProgress booking={booking} history={detail.history} role={currentUser?.role} actions={availableActions} area={area} now={now} />
                          <BookingReviewSection
                            booking={booking}
                            area={area}
                            bookingReviewRequest={bookingReviewRequest}
                            submitReview={submitReview}
                            rating={rating}
                            setRating={setRating}
                            review={review}
                            setReview={setReview}
                            reviewBusy={reviewBusy}
                          />
                        </div>
                      ),
                    },
                    {
                      id: "payment",
                      label: "Thanh toán",
                      content: (
                        <div className="booking-stack">
                          {booking.returnPolicy ? <div className="panel policy-panel"><ReturnPolicySummary policy={booking.returnPolicy} /></div> : null}
                          <ReturnAssessmentSummary assessment={booking.returnAssessment} settlement={booking.returnSettlement} />
                          <ReturnSurcharges key={`surcharges-${booking.id}-${booking.version}`} booking={booking} role={currentUser?.role} assignedReturn={assignedBranchIds.has(booking.returnBranchId)} onSaved={request.reload} />
                          <OtherPenalties key={`penalties-${booking.id}-${booking.version}`} booking={booking} role={currentUser?.role} assignedReturn={assignedBranchIds.has(booking.returnBranchId)} onSaved={request.reload} />
                          <ReturnSettlement key={`settlement-${booking.id}-${booking.version}`} booking={booking} role={currentUser?.role} assignedReturn={assignedBranchIds.has(booking.returnBranchId)} onSaved={request.reload} />
                          <PaymentSchedule booking={booking} />
                          <RentalBalance key={`rental-balance-${booking.id}-${booking.version}`} booking={booking} role={currentUser?.role} assignedPickup={assignedBranchIds.has(booking.pickupBranchId)} onSaved={request.reload} />
                          {depositPanel}
                        </div>
                      ),
                    },
                    {
                      id: "handover",
                      label: "Giao–nhận & GPLX",
                      hidden: !(detail.records?.length || (isStaff && license) || booking.secondDriver),
                      content: (
                        <div className="space-y-5">
                          {isStaff && license ? (
                            <section className="panel">
                              <h2 className="mb-4 text-lg font-semibold">
                                GPLX khách hàng
                              </h2>
                              <dl className="grid gap-3 text-sm">
                                <div>
                                  <dt className="text-slate-500">Số GPLX</dt>
                                  <dd className="mt-1 font-semibold">
                                    {license.licenseNumber}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="text-slate-500">Hệ / Hạng</dt>
                                  <dd className="mt-1 font-semibold">
                                    {licenseSchemeLabels[license.scheme] || "Chưa xác định"} / {license.licenseClass}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="text-slate-500">Hạn dùng</dt>
                                  <dd className="mt-1 font-semibold">
                                    {dateOnly(license.expiresOn)}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="text-slate-500">Chỉ số tự động</dt>
                                  <dd className="mt-1 font-semibold">
                                    {license.automaticOnly ? "Có" : "Không"}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="text-slate-500">Trạng thái xác minh</dt>
                                  <dd className="mt-1 font-semibold">
                                    {licenseStatusLabels[license.status] || "Chưa xác định"}
                                  </dd>
                                </div>
                              </dl>
                              <p className="mt-3 text-xs text-slate-600">
                                Nhân viên đối chiếu bản gốc trước khi giao xe. Checkbox
                                xác nhận bên dưới không thay thế việc kiểm tra thực tế.
                              </p>
                            </section>
                          ) : null}
                          {isStaff && license && assignedBranchIds.has(booking.pickupBranchId) && ["PENDING", "CONFIRMED"].includes(booking.status) ? (
                            <div className="panel"><LicensePhotos key={`${booking.id}-${license.version}`} license={license} bookingId={booking.id} onSaved={(text) => { setNotice(text); request.reload(); }} /></div>
                          ) : null}
                          <SecondDriver key={`driver-${booking.id}-${booking.version}`} booking={booking} role={currentUser?.role} assignedPickup={assignedBranchIds.has(booking.pickupBranchId)} onSaved={request.reload} />
                          <HandoverRecords records={detail.records} area={area} />
                        </div>
                      ),
                    },
                    {
                      id: "incidents",
                      label: "Sự cố",
                      content: (
                        <IncidentSection
                          booking={booking}
                          records={detail.records || []}
                          area={area}
                        />
                      ),
                    },
                  ]}
                />
                {photosDue ? null : conditionPanel}
                </div>
                {actionColumn}
              </div>
            )}
            </>
        )}
      </RequestState>
    </Page>
  );
}

export function ApiOperationPage({ kind }) {
  const { bookingId } = useParams();
  const area = "staff";
  return <ApiBookingDetailPage area={area} key={`${kind}-${bookingId}`} />;
}

export function ApiDocumentPage({ kind, area }) {
  const { bookingId } = useParams();
  const request = useApiData(
    `/bookings/${encodeURIComponent(bookingId)}/${kind}`,
  );
  // L8: the customer may accept only while the booking is confirmed.
  const ownBookingRequest = useApiData(
    `/bookings/${encodeURIComponent(bookingId)}`,
    kind === "contract" && area === "user",
  );
  const rawDocument = Array.isArray(request.data)
    ? request.data[0]
    : request.data;
  let snapshot = {};
  let documentError = "";
  if (typeof rawDocument?.snapshot === "string") {
    try {
      snapshot = JSON.parse(rawDocument.snapshot);
    } catch {
      documentError =
        "Hồ sơ được trả về nhưng không đọc được bản chụp dữ liệu.";
    }
  } else if (
    rawDocument?.snapshot &&
    typeof rawDocument.snapshot === "object"
  ) {
    snapshot = rawDocument.snapshot;
  }
  const doc = rawDocument
    ? {
        ...snapshot,
        ...rawDocument,
        items: (rawDocument.items || []).map((item) => ({
          ...item,
          unitPrice: item.unitPrice ?? item.unit_price,
        })),
      }
    : null;

  const contractLabels = {
    customer: "Khách hàng",
    vehicle: "Xe",
    pickup: "Chi nhánh nhận",
    return: "Chi nhánh trả",
    startAt: doc?.policyVersion === "calendar-2026-10-17" ? "Ngày nhận" : "Thời gian nhận",
    endAt: doc?.policyVersion === "calendar-2026-10-17" ? "Ngày trả" : "Thời gian trả",
    rentalTotal: "Tiền thuê xe",
    oneWayFee: "Phí tuyến một chiều",
    total: "Tổng tiền",
  };

  const invoiceLabels = {
    customer: "Khách hàng",
    vehicle: "Xe",
    pickup: "Chi nhánh nhận",
    return: "Chi nhánh trả",
    startAt: doc?.policyVersion === "calendar-2026-10-17" ? "Ngày nhận" : "Thời gian nhận",
    endAt: doc?.policyVersion === "calendar-2026-10-17" ? "Ngày trả" : "Thời gian trả",
    note: "Ghi chú",
  };

  const formatValue = (key, value) => {
    if (value == null) return "—";
    if (typeof value === "object") return JSON.stringify(value);
    if (["startAt", "endAt"].includes(key)) {
      return area === "admin" ? adminBookingDate(doc, value) : bookingDate(doc, value);
    }
    if (["rentalTotal", "oneWayFee", "total"].includes(key))
      return money(value);
    return String(value);
  };

  const labels = kind === "contract" ? contractLabels : invoiceLabels;

  return (
    <Page
      title={kind === "contract" ? "Hợp đồng thuê xe" : "Hóa đơn thuê xe"}
      actions={
        <div className="flex flex-wrap gap-3">
          {doc && kind === "contract" ? (
            <button type="button" className="btn" onClick={() => window.print()}>In hoặc lưu PDF</button>
          ) : null}
          <Link className="btn-secondary" to={`/${area}/bookings/${bookingId}`}>
            Chi tiết đơn
          </Link>
        </div>
      }
    >
      <RequestState
        loading={request.loading}
        error={request.error || documentError}
        onRetry={() => reloadAll(request, ownBookingRequest)}
      >
        {!doc ? (
          <EmptyState
            title="Hồ sơ chưa được phát hành"
            description={
              kind === "contract"
                ? "Hợp đồng chỉ được phát hành khi đơn đã xác nhận."
                : "Hóa đơn chỉ được phát hành khi đơn đã hoàn tất."
            }
          />
        ) : (
          kind === "contract" && isNumberedContract(doc) ? (
          <section className="panel print-sheet mx-auto max-w-3xl">
            {doc.revision > 1 ? (
              <Notice>Hợp đồng phát hành lại (bản {doc.revision}): {doc.revisionReason}</Notice>
            ) : null}
            <ContractDocument
              doc={doc}
              formatDate={formatValue}
              licenseCopy={!rawDocument.license_copy ? null : area === "admin"
                ? <p className="text-sm">Đã lưu bản sao hai mặt GPLX. Chỉ Bên thuê và nhân viên chi nhánh nhận mở được.</p>
                : <ContractLicenseCopy bookingId={bookingId} />}
            >
              <ReturnPolicySummary policy={doc.returnPolicy} />
            </ContractDocument>
            {contractAcceptance(rawDocument).required ? (
              <ContractAcceptance
                bookingId={bookingId}
                acceptance={contractAcceptance(rawDocument)}
                canAccept={area === "user" && ownBookingRequest.data?.booking?.status === "CONFIRMED"}
                onAccepted={request.reload}
              />
            ) : (
              <p className="mt-5 text-sm text-slate-500">
                Hợp đồng là bản ghi nhận thỏa thuận; chữ ký/duyệt thực hiện theo quy trình bên ngoài.
              </p>
            )}
          </section>
          ) : (
          <section className="panel print-sheet mx-auto max-w-3xl">
            <div className="mb-5 flex flex-wrap justify-between gap-3 border-b pb-4">
              <strong className="site-logo document-logo">KDrive</strong>
              <div className="text-right">
                <span className="font-semibold">{doc.id}</span>
                {kind === "invoice" && invoiceSummary(doc).issuedAt != null ? (
                  <p className="mt-1 text-sm text-slate-500">
                    Ngày phát hành: {dateTime(invoiceSummary(doc).issuedAt)}
                  </p>
                ) : null}
              </div>
            </div>
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              {Object.entries(labels).map(([key, label]) => {
                const value = doc[key];
                if (value == null) return null;
                return (
                  <div key={key}>
                    <dt className="text-slate-500">{label}</dt>
                    <dd className="mt-1 font-medium">{formatValue(key, value)}</dd>
                  </div>
                );
              })}
            </dl>
            <ReturnPolicySummary policy={doc.returnPolicy} />
            {kind === "invoice" && <SettlementSummary settlement={doc.returnSettlement} history={false} />}
            {kind === "contract" && doc.terms ? (
              <div className="mt-6 border-t pt-4">
                <h3 className="font-semibold mb-2">Điều khoản</h3>
                <p className="text-sm text-slate-700 whitespace-pre-line">
                  {doc.terms}
                </p>
              </div>
            ) : null}
            {kind === "invoice" && Array.isArray(doc.items) ? (
              <div className="mt-6 space-y-3 border-t pt-4">
                {invoiceRows(doc).map((item, index) => (
                  <div
                    className="flex justify-between gap-3 text-sm"
                    key={`${item.name}-${index}`}
                  >
                    <span>
                      {item.discount ? item.name : `${item.name} · ${item.quantity} × ${money(item.unitPrice)}`}
                    </span>
                    <strong>{item.discount ? "−" : ""}{money(item.amount)}</strong>
                  </div>
                ))}
                {invoiceSummary(doc).total != null ? (
                  <div className="flex justify-between gap-3 border-t pt-3 text-base" data-testid="invoice-total">
                    <span className="font-semibold">Tổng cộng</span>
                    <strong>{money(invoiceSummary(doc).total)}</strong>
                  </div>
                ) : null}
              </div>
            ) : null}
            <p className="mt-5 text-sm text-slate-500">
              {kind === "invoice"
                ? "Hóa đơn không phải bằng chứng thanh toán."
                : "Hợp đồng là bản ghi nhận thỏa thuận; chữ ký/duyệt thực hiện theo quy trình bên ngoài."}
            </p>
          </section>
          )
        )}
      </RequestState>
    </Page>
  );
}

export function ApiProfilePage() {
  const writeInFlight = useRef(false);
  const profileRequest = useApiData("/auth/me");
  const licenseRequest = useApiData("/me/license");
  const [profileParams] = useSearchParams();
  const returnTo = safeReturnTo(profileParams.get("returnTo"));
  // RT-TABS: kept outside RequestState so saving (which reloads) does not jump back to the first tab.
  const [profileTab, setProfileTab] = useState(() => (returnTo ? "license" : profileParams.get("tab") || "profile"));
  const navigate = useNavigate();
  const { logout, refreshUser, token } = useAuth();
  const [licenseScheme, setLicenseScheme] = useState("VN_2025");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [phoneChanged, setPhoneChanged] = useState(false);
  const profile = profileRequest.data || {};
  const license = licenseRequest.data;
  const schemeInitialized = useRef(false);

  useEffect(() => {
    if (schemeInitialized.current || !license?.scheme) return;
    schemeInitialized.current = true;
    setLicenseScheme(license.scheme);
  }, [license?.scheme]);
  const licenseClasses = LICENSE_CLASSES[licenseScheme];
  async function update(event) {
    event.preventDefault();
    if (writeInFlight.current) return;
    writeInFlight.current = true;
    setError("");
    setMessage("");
    setBusy(true);
    const profileForm = event.currentTarget;
    const form = new FormData(profileForm);
    try {
      const phone = String(form.get("phone") || "").trim().replace(/[\s-]/g, "");
      if (phone && !/^\+?[0-9]{7,15}$/.test(phone)) {
        setError("Số điện thoại cần 7–15 chữ số, có thể bắt đầu bằng +.");
        return;
      }
      // NV2: changing the phone needs the current password; a name edit alone does not.
      const currentPassword = String(form.get("currentPassword") || "");
      const changesPhone = phone !== (profile.phone || "");
      if (changesPhone && !currentPassword) {
        setError("Nhập mật khẩu hiện tại để đổi số điện thoại.");
        return;
      }
      const updatedProfile = await updateProfile({
        fullName: String(form.get("fullName") || ""),
        phone,
        ...(changesPhone ? { currentPassword } : {}),
        version: profile.version,
      });
      if (getStoredToken() !== token) return;
      refreshUser(updatedProfile);
      setPhoneChanged(false);
      setMessage("Đã cập nhật hồ sơ.");
      profileRequest.reload();
    } catch (requestError) {
      if (getStoredToken() !== token) return;
      setError(getErrorMessage(requestError, "Không thể cập nhật hồ sơ."));
      const passwordInput = profileForm.querySelector('[name="currentPassword"]');
      if (passwordInput) passwordInput.value = "";
    } finally {
      writeInFlight.current = false;
      setBusy(false);
    }
  }
  async function changePassword(event) {
    event.preventDefault();
    if (writeInFlight.current) return;
    setError("");
    setMessage("");
    const form = new FormData(event.currentTarget);
    const passwordForm = event.currentTarget;
    const next = String(form.get("next") || "");
    const invalid = passwordError(next);
    const validationErrors = [invalid, next !== String(form.get("confirmation") || "") ? "Mật khẩu nhập lại chưa khớp." : ""].filter(Boolean);
    if (validationErrors.length) {
      setError(validationErrors.join(" "));
      return;
    }
    writeInFlight.current = true;
    setBusy(true);
    try {
      await updatePassword({
        current: String(form.get("current") || ""),
        next,
      });
      if (getStoredToken() !== token) return;
      passwordForm.reset();
      await logout({ callApi: false });
      window.alert("Đổi mật khẩu thành công. Các phiên đăng nhập cũ đã được thu hồi. Vui lòng đăng nhập lại.");
      navigate("/login", { replace: true });
    } catch (requestError) {
      if (getStoredToken() !== token) return;
      setError(getErrorMessage(requestError, "Không thể đổi mật khẩu."));
    } finally {
      writeInFlight.current = false;
      setBusy(false);
    }
  }
  async function updateLicense(event) {
    event.preventDefault();
    if (writeInFlight.current) return;
    writeInFlight.current = true;
    setError("");
    setMessage("");
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await saveLicense({
        id: license?.id || null,
        licenseNumber: String(form.get("licenseNumber") || ""),
        scheme: String(form.get("scheme") || ""),
        licenseClass: String(form.get("licenseClass") || ""),
        expiresOn: String(form.get("expiresOn") || ""),
        automaticOnly: form.get("automaticOnly") === "on",
        status: license?.status || "PENDING",
        version: license?.version || 0,
      });
      if (getStoredToken() !== token) return;
      setMessage(
        "Đã lưu thông tin GPLX. Hãy tải đủ hai mặt ảnh để nhân viên kiểm tra trước; khi sửa thông tin, kết quả kiểm tra được đặt lại.",
      );
      licenseRequest.reload();
    } catch (requestError) {
      if (getStoredToken() !== token) return;
      setError(getErrorMessage(requestError, "Không thể lưu GPLX."));
    } finally {
      writeInFlight.current = false;
      setBusy(false);
    }
  }
  const loading = profileRequest.loading || licenseRequest.loading;
  const loadError = profileRequest.error || licenseRequest.error;
  return (
    <Page
      title="Thông tin cá nhân"
      description="Quản lý hồ sơ và bằng lái phục vụ xác minh trước khi giao xe."
    >
      <div className="profile-notices">
        <MyViolationNotices />
        <MyCompensationClaims />
      </div>
      <RequestState
        loading={loading}
        error={loadError}
        onRetry={() => {
          profileRequest.reload();
          licenseRequest.reload();
        }}
      >
        {returnTo ? (
          <section className="panel mb-5 space-y-2 text-sm" aria-label="Quay lại đặt xe" role="status">
            <p className="font-semibold">
              {license?.photos?.front && license?.photos?.back
                ? "Hồ sơ GPLX đã đủ ảnh hai mặt."
                : "Bạn đang đặt xe dở. Khai báo GPLX và tải đủ hai mặt ảnh bên dưới."}
            </p>
            <p>Quay lại để kiểm tra lại báo giá và xác nhận trước khi gửi yêu cầu; xe, ngày và chi nhánh đã chọn được giữ nguyên.</p>
            <Link className="btn mt-1 inline-flex" to={returnTo}>Quay lại báo giá</Link>
          </section>
        ) : null}
        {message ? <Notice>{message}</Notice> : null}
        {error ? <Notice error>{error}</Notice> : null}
        <Tabs
          label="Phần của hồ sơ"
          value={profileTab}
          onChange={setProfileTab}
          tabs={[
            {
              id: "profile",
              label: "Hồ sơ",
              content: (
                <form className="profile-form" onSubmit={update}>
                  <div>
                    <h2>Hồ sơ</h2>
                    <p>Tên và số điện thoại chi nhánh dùng để liên hệ với bạn.</p>
                  </div>
                  <div className="panel space-y-5">
                  <Field label="Họ và tên">
                    <input
                      name="fullName"
                      required
                      maxLength={100}
                      defaultValue={profile.fullName || ""}
                    />
                  </Field>
                  <div className="text-sm">
                    <p className="font-medium text-slate-700">Email</p>
                    <p className="mt-1 break-words text-base" data-testid="profile-email">{profile.email || ""}</p>
                    <p className="mt-1 text-slate-600">Email dùng để đăng nhập, không thay đổi được.</p>
                  </div>
                  <Field label="Số điện thoại" hint="7–15 chữ số, có thể bắt đầu bằng +; chỉ kiểm tra định dạng, chưa xác minh sở hữu.">
                    <input
                      name="phone"
                      type="tel"
                      autoComplete="tel"
                      pattern="[+0-9 -]*"
                      maxLength={20}
                      defaultValue={profile.phone || ""}
                      onChange={(event) => setPhoneChanged(event.target.value.trim().replace(/[\s-]/g, "") !== (profile.phone || ""))}
                    />
                  </Field>
                  {phoneChanged ? (
                    <PasswordField label="Mật khẩu hiện tại (để đổi số điện thoại)" name="currentPassword" required maxLength={72} autoComplete="current-password" />
                  ) : null}
                  <button className="btn" disabled={busy}>
                    Lưu hồ sơ
                  </button>
                  </div>
                </form>
              ),
            },
            {
              id: "license",
              label: "GPLX",
              content: (
                <div className="space-y-8">
                <form
                  className="profile-form"
                  onSubmit={updateLicense}
                >
                  <div>
                  <h2>
                    Thông tin giấy phép lái xe
                  </h2>
                  <p>
                    Khai báo thông tin và tải hai mặt GPLX bên dưới trước khi gửi yêu cầu thuê. Nhân viên vẫn đối chiếu bản gốc khi giao xe.
                  </p>
                  </div>
                  <div className="panel space-y-5">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Số giấy phép">
                      <input
                        name="licenseNumber"
                        required
                        maxLength={40}
                        defaultValue={license?.licenseNumber || ""}
                      />
                    </Field>
                    <Field label="Hạng bằng">
                      <select
                        key={licenseScheme}
                        name="licenseClass"
                        required
                        defaultValue={
                          licenseClasses.includes(license?.licenseClass)
                            ? license.licenseClass
                            : licenseClasses[0]
                        }
                      >
                        {licenseClasses.map((licenseClass) => (
                          <option key={licenseClass} value={licenseClass}>
                            {licenseClass}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Hệ giấy phép">
                      <select
                        name="scheme"
                        required
                        value={licenseScheme}
                        onChange={(event) => setLicenseScheme(event.target.value)}
                      >
                        <option value="VN_PRE_2025">Việt Nam trước 2025</option>
                        <option value="VN_2025">Việt Nam 2025</option>
                      </select>
                    </Field>
                    <Field label="Ngày hết hạn">
                      <input
                        name="expiresOn"
                        type="date"
                        required
                        defaultValue={license?.expiresOn || ""}
                      />
                    </Field>
                  </div>
                  <label className="check-line">
                    <input
                      name="automaticOnly"
                      type="checkbox"
                      defaultChecked={license?.automaticOnly || false}
                    />{" "}
                    Chỉ được điều khiển xe số tự động
                  </label>
                  {license ? (
                    <p className="text-sm text-slate-600">
                      Đối chiếu bản gốc tại chi nhánh: {licenseStatusLabels[license.status] || "Chưa xác định"}.
                      {" "}Kết quả kiểm tra ảnh GPLX nằm ở mục ảnh bên dưới.
                    </p>
                  ) : null}
                  <button className="btn" disabled={busy}>
                    Lưu thông tin GPLX
                  </button>
                  </div>
                </form>
                <div className="profile-photos"><LicensePhotos key={license?.version ?? "new"} license={license} onSaved={(text) => { setMessage(text); licenseRequest.reload(); }} /></div>
                </div>
              ),
            },
            {
              id: "security",
              label: "Đổi mật khẩu",
              content: (
                <form className="profile-form" onSubmit={changePassword}>
                  <div>
                  <h2>Đổi mật khẩu</h2>
                  <p>
                    Đổi thành công sẽ đăng xuất thiết bị này và thu hồi các phiên trên thiết bị khác. Bạn cần đăng nhập lại.
                  </p>
                  </div>
                  <div className="panel space-y-5">
                  <PasswordField label="Mật khẩu hiện tại" name="current" required maxLength={72} autoComplete="current-password" />
                  <PasswordField label="Mật khẩu mới" name="next" required minLength={8} maxLength={72} autoComplete="new-password" />
                  <p className="text-sm text-slate-600">{passwordHint}</p>
                  <PasswordField label="Nhập lại mật khẩu mới" name="confirmation" required autoComplete="new-password" />
                  <button className="btn" disabled={busy}>
                    Đổi mật khẩu
                  </button>
                  </div>
                </form>
              ),
            },
          ]}
        />
      </RequestState>
    </Page>
  );
}
