import { useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import AuthPage from "../../components/common/AuthPage";
import { Field } from "../../components/common/PageKit";
import PasswordField from "../../components/common/PasswordField";
import { useAuth } from "../../context/AuthContext";
import {
  destinationForRole,
  getErrorMessage,
} from "../../utils/roles";

export default function LoginPage() {
  const { login, isAuthenticated, user, loading } = useAuth();
  const location = useLocation();
  const from = location.state?.from;

  const [form, setForm] = useState({ email: "", password: "" });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [authenticatedUserId, setAuthenticatedUserId] = useState(null);

  if (!loading && isAuthenticated && user) {
    if (!authenticatedUserId || authenticatedUserId === user.id) {
      return (
        <Navigate
          to={destinationForRole(user.role, from)}
          replace
        />
      );
    }
  }

  const onChange = (event) => {
    setForm((prev) => ({ ...prev, [event.target.name]: event.target.value }));
  };

  const onSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const user = await login(form);
      setAuthenticatedUserId(user.id);
    } catch (err) {
      setError(getErrorMessage(err, "Email hoặc mật khẩu không đúng."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthPage title="Đăng nhập" description="Sử dụng tài khoản đã đăng ký trên hệ thống.">
      {location.state?.registered ? (
        <p role="status" className="notice mt-4">Đã đăng ký tài khoản. Vui lòng đăng nhập.</p>
      ) : null}
      {location.state?.passwordReset ? (
        <p role="status" className="notice mt-4">Đã đổi mật khẩu. Hãy đăng nhập bằng mật khẩu mới.</p>
      ) : null}
      <form onSubmit={onSubmit}>
        {error ? <p role="alert" className="notice notice-error">{error}</p> : null}
        <Field label="Email">
          <input name="email" type="email" autoComplete="email" required value={form.email} onChange={onChange} />
        </Field>
        <PasswordField label="Mật khẩu" name="password" required autoComplete="current-password" value={form.password} onChange={onChange} />
        <button type="submit" className="btn" disabled={submitting}>
          {submitting ? "Đang đăng nhập..." : "Đăng nhập"}
        </button>
      </form>
      <p><Link to="/forgot-password" className="text-link">Quên mật khẩu?</Link></p>
      <p>Chưa có tài khoản? <Link to="/register" className="text-link">Đăng ký</Link></p>
    </AuthPage>
  );
}
