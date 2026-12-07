"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="wrap" style={{ maxWidth: 520 }}>
      <div className="card">
        <h1>Something went wrong</h1>
        <p className="muted">The page hit an unexpected problem. Your exam answers are autosaved. Try again, and if it keeps happening tell your teacher.</p>
        <div className="row"><button onClick={reset}>Try again</button><a className="btn" href="/">Home</a></div>
      </div>
    </div>
  );
}
