export default function NotFound() {
  return (
    <main className="app-message">
      <h1>This page does not exist</h1>
      <p>The document or version may have been deleted. Deleted documents can be restored from the list.</p>
      <a className="app-button" href="/">
        All documents
      </a>
    </main>
  );
}
