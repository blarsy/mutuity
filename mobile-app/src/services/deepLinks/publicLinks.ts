export type PublicLinkDestination =
  | { kind: "account"; id: string }
  | { kind: "resource"; id: string }
  | { kind: "need"; id: string }
  | { kind: "campaign"; id: string };

const PUBLIC_HOSTS = new Set([
  "tope-la.com",
  "www.tope-la.com",
  "review.tope-la.com",
  "test.tope-la.com"
]);

function decodeId(value: string): string | null {
  try {
    const decoded = decodeURIComponent(value).trim();
    return /^[A-Za-z0-9_-]+$/.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

export function parsePublicLinkDestination(url: string): PublicLinkDestination | null {
  try {
    const parsed = new URL(url);

    if (parsed.protocol !== "https:") {
      return null;
    }

    if (!PUBLIC_HOSTS.has(parsed.hostname.toLowerCase())) {
      return null;
    }

    const pathname = parsed.pathname;
    const match = /^\/(?:app\/)?(accounts|resources|needs|campaigns)\/([^/]+)\/?$/.exec(pathname);
    if (!match) {
      return null;
    }

    const id = decodeId(match[2]!);
    if (!id) {
      return null;
    }

    const kind = match[1];
    if (kind === "accounts") return { kind: "account", id };
    if (kind === "resources") return { kind: "resource", id };
    if (kind === "needs") return { kind: "need", id };
    return { kind: "campaign", id };
  } catch {
    return null;
  }
}
