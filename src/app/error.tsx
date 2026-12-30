'use client';

export default function ErrorPage() {
  return (
    <main className="app-message" role="alert">
      <h1>This page could not be shown</h1>
      <p>The document files could not be read. Nothing was changed. Details are in the window where the application runs.</p>
      <button type="button" className="app-button" onClick={() => window.location.reload()}>
        Try again
      </button>
      <a className="app-button" href="/">
        All documents
      </a>
    </main>
  );
}
