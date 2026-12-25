import { useRef, useState } from "react";
import Modal from "../common/Modal";
import { Field, Notice, toUTC } from "../common/PageKit";
import apiClient from "../../api/client";
import { getErrorMessage } from "../../utils/roles";
import { DRIVABLE, INCIDENT_CHOICES, INCIDENT_STEPS, TOW_RULE, incidentDescription, incidentPayloadKind } from "../../utils/incidentGuide";

const vietnamInput = (at) => new Date(new Date(at).getTime() + 7 * 3600000).toISOString().slice(0, 16);

function Hotline({ hotline }) {
  if (!hotline?.number) return null;
  // A sample number belongs to nobody we know: it is shown, never made a call link.
  return <p className="trip-incident-hotline">Hotline chi nhánh: {hotline.sample ? <><strong>{hotline.number}</strong> (số minh họa)</> : <a href={`tel:${hotline.number}`}>{hotline.number}</a>}</p>;
}

/** INCIDENT-1: while the customer holds the car, one button leads from "what happened" to the steps, the hotline and the report. */
export default function TripIncident({ booking, hotline, handoverAt, onReported }) {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState("");
  const [openedAt, setOpenedAt] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const pending = useRef(false);
  const chosen = INCIDENT_CHOICES.find((item) => item.value === choice);

  function start() {
    setOpenedAt(vietnamInput(Date.now()));
    setChoice(""); setError(""); setSent(false); setOpen(true);
  }
  async function send(event) {
    event.preventDefault();
    if (pending.current) return;
    const form = new FormData(event.currentTarget);
    pending.current = true; setBusy(true); setError("");
    try {
      await apiClient.post("/incidents", {
        bookingId: booking.id,
        ...incidentPayloadKind(choice),
        occurredAt: toUTC(form.get("occurredAt")),
        description: incidentDescription({ place: form.get("place"), drivable: form.get("drivable"), what: form.get("what") }),
        blockVehicle: false,
      });
      setSent(true);
      onReported?.();
    } catch (failure) {
      setError(getErrorMessage(failure, "Chưa gửi được báo cáo. Bạn vẫn có thể gọi hotline."));
    } finally { pending.current = false; setBusy(false); }
  }

  return (
    <section className="trip-incident" aria-label="Khi xe gặp sự cố">
      <p>Va chạm, xe hỏng hoặc mất giấy tờ? Mở để xem việc cần làm ngay và số cần gọi.</p>
      <button type="button" className="btn" onClick={start}>Xe gặp sự cố</button>
      <Modal open={open} title={sent ? "Đã gửi báo cáo" : chosen?.label || "Chuyện gì đã xảy ra?"} onClose={() => setOpen(false)}>
        {sent ? (
          <div className="trip-incident-body">
            <Notice>Báo cáo đã lưu vào mục Hồ sơ sự cố của đơn. Chưa có kết luận trách nhiệm.</Notice>
            <p>Báo cáo không thay cho cuộc gọi. Nếu bạn cần giúp ngay, hãy gọi.</p>
            <Hotline hotline={hotline} />
            <button type="button" className="btn" onClick={() => setOpen(false)}>Đóng</button>
          </div>
        ) : !chosen ? (
          <div className="trip-incident-body">
            <div className="trip-incident-choices">
              {INCIDENT_CHOICES.map((item) => (
                <button type="button" key={item.value} onClick={() => setChoice(item.value)}><strong>{item.label}</strong><span>{item.hint}</span></button>
              ))}
            </div>
            <Hotline hotline={hotline} />
          </div>
        ) : (
          <div className="trip-incident-body">
            <ol className="trip-incident-steps">{INCIDENT_STEPS[choice].map((step) => <li key={step}>{step}</li>)}</ol>
            <div className="trip-incident-calls">
              {choice === "ACCIDENT" ? <a className="btn-secondary" href="tel:115">Gọi 115</a> : null}
              {choice !== "BREAKDOWN" ? <a className="btn-secondary" href="tel:113">Gọi 113</a> : null}
            </div>
            <Hotline hotline={hotline} />
            {TOW_RULE[choice] ? <p>{TOW_RULE[choice]}</p> : null}
            <form aria-label="Báo sự cố" className="grid gap-3" onSubmit={send}>
              <Field label="Thời điểm xảy ra">
                <input name="occurredAt" type="datetime-local" required min={handoverAt ? vietnamInput(handoverAt) : undefined} max={openedAt} defaultValue={openedAt} />
              </Field>
              <Field label="Nơi xảy ra"><input name="place" required maxLength={200} placeholder="Tên đường, km hoặc địa điểm gần nhất" /></Field>
              {choice === "LOSS" ? null : (
                <Field label="Xe còn chạy được không">
                  <select name="drivable" required defaultValue="">
                    <option value="">Chọn</option>
                    {DRIVABLE.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </Field>
              )}
              <Field label={choice === "LOSS" ? "Mất những gì, mất thế nào" : "Chuyện gì đã xảy ra"}><textarea name="what" required maxLength={1000} /></Field>
              {error ? <Notice error>{error}</Notice> : null}
              <div className="trip-incident-calls">
                <button className="btn" disabled={busy}>{busy ? "Đang gửi..." : "Gửi báo cáo"}</button>
                <button type="button" className="btn-secondary" disabled={busy} onClick={() => { setChoice(""); setError(""); }}>Chọn loại khác</button>
              </div>
            </form>
          </div>
        )}
      </Modal>
    </section>
  );
}
