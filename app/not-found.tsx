export default function NotFound() {
  return (
    <div className="wrap" style={{ maxWidth: 520 }}>
      <div className="card">
        <h1>Page not found</h1>
        <p className="muted">That address does not exist.</p>
        <a className="btn" href="/">Go to the home page</a>
      </div>
    </div>
  );
}
