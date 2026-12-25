import { useRef, useState } from "react";
import AuthPage from "../../components/common/AuthPage";
import { Field } from "../../components/common/PageKit";
import PasswordField from "../../components/common/PasswordField";
import { passwordError, passwordHint } from "../../utils/passwordPolicy";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { getErrorMessage, homePathForRole } from "../../utils/roles";

export default function RegisterPage() {
  const { register, isAuthenticated, user, loading } = useAuth();
  const navigate = useNavigate();

  const [form, setForm] = useState({ fullName: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);

  if (!loading && isAuthenticated && user) {
    if (user.role === "USER" && !user.emailVerified) return <Navigate to="/verify-email" replace />;
    return <Navigate to={homePathForRole(user.role)} replace />;
  }

  const onChange = (event) => {
    setForm((prev) => ({ ...prev, [event.target.name]: event.target.value }));
  };

  const onSubmit = async (event) => {
    event.preventDefault();
    if (inFlight.current) return;
    const invalid = passwordError(form.password);
    if (invalid) {
      setError(invalid);
      return;
    }
    inFlight.current = true;
    setError("");
    setSubmitting(true);
    try {
      const result = await register(form);
      if (result.token && result.user?.role === "USER") {
        navigate("/verify-email", { replace: true });
      } else {
        navigate("/login", { replace: true, state: { registered: true } });
      }
    } catch (err) {
      setError(
        getErrorMessage(err, "Không thể đăng ký. Vui lòng kiểm tra thông tin."),
      );
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };

  return (
    <AuthPage title="Đăng ký tài khoản" description="Tạo tài khoản để đặt xe và theo dõi đơn thuê.">
      <form onSubmit={onSubmit}>
        {error ? <p role="alert" className="notice notice-error">{error}</p> : null}
        <Field label="Họ và tên">
          <input name="fullName" autoComplete="name" required value={form.fullName} onChange={onChange} />
        </Field>
        <Field label="Email">
          <input name="email" autoComplete="email" type="email" required value={form.email} onChange={onChange} />
        </Field>
        <PasswordField label="Mật khẩu" name="password" required minLength={8} maxLength={72} autoComplete="new-password" value={form.password} onChange={onChange} />
        <p className="hint">{passwordHint}</p>
        <button type="submit" className="btn" disabled={submitting}>
          {submitting ? "Đang tạo tài khoản..." : "Đăng ký"}
        </button>
      </form>
      <p>Đã có tài khoản? <Link to="/login" className="text-link">Đăng nhập</Link></p>
    </AuthPage>
  );
}
