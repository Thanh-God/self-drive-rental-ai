/** Night page shared by sign-in, registration and email verification: a photo beside one short form. */
export default function AuthPage({ title, description, children }) {
  return (
    <div className="auth-page night">
      <div className="auth-photo">
        <img src="/media/vehicles/honda-city-catalog.jpg" alt="" />
        <small>Ảnh: Honda City của Thitichai R, <a className="text-link" href="/media/vehicles/licenses.html">CC BY-SA 4.0</a></small>
      </div>
      <div className="auth-form">
        <h1>{title}</h1>
        <p className="muted">{description}</p>
        {children}
      </div>
    </div>
  );
}
