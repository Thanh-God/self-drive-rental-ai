import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { requestPasswordCode, resetPassword } from "../../api/auth";
import AuthPage from "../../components/common/AuthPage";
import { Field } from "../../components/common/PageKit";
import PasswordField from "../../components/common/PasswordField";
import { useAuth } from "../../context/AuthContext";
import { COOLDOWN_SECONDS } from "../../utils/emailCooldown";
import { passwordError, passwordHint } from "../../utils/passwordPolicy";
import { getErrorMessage, homePathForRole } from "../../utils/roles";

export default function ForgotPasswordPage() {
  const { user, isAuthenticated, loading } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    if (remaining <= 0) return undefined;
    const timer = window.setTimeout(() => setRemaining(value => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [remaining]);

  if (!loading && isAuthenticated && user) return <Navigate to={homePathForRole(user.role)} replace />;

  const attempt = async (action, fallback) => {
    setError(""); setMessage(""); setBusy(true);
    try { await action(); } catch (err) { setError(getErrorMessage(err, fallback)); } finally { setBusy(false); }
  };
  const send = (address, notice) => attempt(async () => {
    await requestPasswordCode(address);
    setSentTo(address); setRemaining(COOLDOWN_SECONDS); setMessage(notice);
  }, "Không thể gửi mã. Vui lòng thử lại.");
  const save = event => {
    event.preventDefault();
    const invalid = passwordError(password);
    if (invalid) { setMessage(""); setError(invalid); return; }
    attempt(async () => {
      await resetPassword({ email: sentTo, code, password });
      navigate("/login", { replace: true, state: { passwordReset: true } });
    }, "Không thể đổi mật khẩu. Vui lòng thử lại.");
  };
  const notices = <>
    {error ? <p role="alert" className="notice notice-error">{error}</p> : null}
    {message ? <p role="status" className="notice">{message}</p> : null}
  </>;

  if (!sentTo) return <AuthPage title="Quên mật khẩu" description="Nhập email đã đăng ký thuê xe. KDrive gửi mã 6 số tới email đó để bạn đặt mật khẩu mới.">
    <form key="email" onSubmit={event => { event.preventDefault(); send(email.trim(), ""); }}>
      {notices}
      <Field label="Email">
        <input name="email" type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)} />
      </Field>
      <button className="btn" disabled={busy}>{busy ? "Đang gửi mã..." : "Gửi mã"}</button>
    </form>
    <p>Nhớ mật khẩu rồi? <Link to="/login" className="text-link">Đăng nhập</Link></p>
  </AuthPage>;

  return <AuthPage title="Đặt mật khẩu mới" description={<>Nếu {sentTo} thuộc một tài khoản khách, mã 6 số đã được gửi tới đó và có hiệu lực 10 phút. Không thấy thì xem cả thư rác.</>}>
    <form key="code" onSubmit={save}>
      {notices}
      <Field label="Mã trong email">
        <input required autoFocus className="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, ""))} />
      </Field>
      <PasswordField label="Mật khẩu mới" name="password" required minLength={8} maxLength={72} autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} />
      <p className="hint">{passwordHint}</p>
      <button className="btn" disabled={busy || code.length !== 6}>{busy ? "Đang lưu..." : "Đổi mật khẩu"}</button>
      <button type="button" className="btn-secondary" disabled={busy || remaining > 0} onClick={() => send(sentTo, "Đã yêu cầu mã mới. Chỉ mã trong email mới nhất dùng được.")}>{remaining > 0 ? `Gửi lại sau ${remaining}s` : "Gửi lại mã"}</button>
    </form>
    <p>Nhập nhầm email? <button type="button" className="text-link" onClick={() => { setSentTo(""); setCode(""); setPassword(""); setError(""); setMessage(""); }}>Nhập lại</button></p>
  </AuthPage>;
}
