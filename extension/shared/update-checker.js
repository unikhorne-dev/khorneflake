// Leichtgewichtiger Self-Hosted Update-Checker fuer Khorneflake.
// Prueft manifest.json-Version gegen https://warera.unikhorne.dev/extension/latest.json.

export const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 Stunden

/**
 * Vergleicht zwei SemVer-Strings (z.B. "0.2.0" vs "0.3.0").
 * Rueckgabe: 1 wenn a > b, -1 wenn a < b, 0 wenn gleich.
 */
export function compareSemver(a, b) {
  const parse = (v) =>
    String(v || "0.0.0")
      .trim()
      .replace(/^v/i, "")
      .split("-")[0]
      .split(".")
      .map((n) => {
        const parsed = Number.parseInt(n, 10);
        return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
      });

  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function isNewerVersion(currentVersion, latestVersion) {
  if (!latestVersion) return false;
  return compareSemver(latestVersion, currentVersion) > 0;
}

export async function fetchLatestExtensionInfo(
  apiBaseUrl = "https://warera.unikhorne.dev",
  currentVersion = "0.0.0",
  fetchImpl = fetch,
  { firefox = false } = {}
) {
  const base = String(apiBaseUrl || "https://warera.unikhorne.dev").replace(/\/$/, "");
  const url = `${base}/api/extension/latest`;
  const res = await fetchImpl(url, {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store"
  });
  if (!res.ok) {
    throw new Error(`Update-Check HTTP ${res.status}`);
  }
  const json = await res.json();
  // Firefox gets a release only after Mozilla has signed it, so latest.json lists that version separately.
  const latestVersion = String((firefox && json?.firefox_version) || json?.version || "").trim();
  const downloadUrl =
    typeof json?.download_url === "string" && json.download_url.startsWith("https://")
      ? json.download_url
      : `${base}/extension`;

  return {
    currentVersion: String(currentVersion || "0.0.0"),
    latestVersion: latestVersion || String(currentVersion || "0.0.0"),
    updateAvailable: isNewerVersion(currentVersion, latestVersion),
    downloadUrl,
    notes: String(json?.notes || "").trim(),
    releasedAt: String(json?.released_at || "").trim(),
    checkedAt: Date.now()
  };
}
