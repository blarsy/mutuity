import ErrorPage from "./_error";

export default function ServerErrorPage() {
  return <ErrorPage statusCode={500} />;
}