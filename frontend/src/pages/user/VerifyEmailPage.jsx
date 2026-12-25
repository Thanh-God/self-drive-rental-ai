import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import AuthPage from "../../components/common/AuthPage";
import { Field } from "../../components/common/PageKit";
import { useAuth } from "../../context/AuthContext";
import { homePathForRole, getErrorMessage } from "../../utils/roles";
import { fetchCurrentUser } from "../../api/auth";
import { COOLDOWN_SECONDS, resendSecondsLeft } from "../../utils/emailCooldown";

export default function VerifyEmailPage() {
  const { user, isAuthenticated, loading, verifyEmail, resendEmail } = useAuth();
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  // R3: null until the server says when the code was sent; the button stays off meanwhile.
  const [remaining, setRemaining] = useState(null);

  useEffect(() => {
    if (!isAuthenticated || user?.emailVerified) return undefined;
    let active = true;
    fetchCurrentUser()
      .then(profile => { if (active) setRemaining(resendSecondsLeft(profile?.emailCodeSentAt)); })
      .catch(() => { if (active) setRemaining(0); });
    return () => { active = false; };
  }, [isAuthenticated, user?.emailVerified]);

  useEffect(() => {
    if (remaining === null || remaining <= 0) return undefined;
    const timer = window.setInterval(() => setRemaining(value => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [remaining]);
  if (!loading && !isAuthenticated) return <Navigate to="/login" replace />;
  if (user?.role && user.role !== "USER") return <Navigate to={homePathForRole(user.role)} replace />;
  if (user?.emailVerified) return <Navigate to="/user/bookings" replace />;

  const verify = async event => {
    event.preventDefault(); setError(""); setMessage(""); setBusy(true);
    try { await verifyEmail(code); navigate("/user/bookings", { replace: true }); }
    catch (err) { setError(getErrorMessage(err, "Không thể xác thực mã.")); }
    finally { setBusy(false); }
  };
  const resend = async () => {
    setError(""); setMessage(""); setBusy(true);
    try { await resendEmail(); setRemaining(COOLDOWN_SECONDS); setMessage("Đã gửi mã mới. Mã cũ không còn hiệu lực."); }
    catch (err) { setError(getErrorMessage(err, "Không thể gửi lại mã.")); }
    finally { setBusy(false); }
  };
  return <AuthPage title="Xác thực email" description={<>Nhập mã 6 chữ số đã gửi tới {user?.email}. Chế độ dev-log chỉ dùng để thử nghiệm.</>}>
    <form onSubmit={verify}>
      {error ? <p role="alert" className="notice notice-error">{error}</p> : null}
      {message ? <p role="status" className="notice">{message}</p> : null}
      <Field label="Mã xác thực">
        <input required className="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, ""))} />
      </Field>
      <button className="btn" disabled={busy || code.length !== 6}>{busy ? "Đang xác thực..." : "Xác thực email"}</button>
      <button type="button" className="btn-secondary" disabled={busy || remaining === null || remaining > 0} onClick={resend}>{remaining > 0 ? `Gửi lại sau ${remaining}s` : "Gửi lại mã"}</button>
    </form>
  </AuthPage>;
}
