"use client";

export default function CampusError({ reset }: { reset: () => void }) {
  return <main className="page-shell error-screen">
    <h1>Campus couldn’t load this screen</h1>
    <p>Try again or return to food discovery.</p>
    <button className="primary" onClick={reset}>Try again</button>
    <a href="/">Return home</a>
  </main>;
}
