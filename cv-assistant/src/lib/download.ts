import { apiErrorText } from "./api-error";

/** Reads a Content-Disposition filename, preferring the UTF-8 form when both are present. */
export function filenameFromDisposition(header: string | null) {
  if (!header) return "";
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (star) {
    try { return decodeURIComponent(star[1].trim()); } catch { /* keep looking for the plain name */ }
  }
  const plain = /filename="([^"]+)"|filename=([^;]+)/i.exec(header);
  return (plain?.[1] || plain?.[2] || "").trim();
}

/** Fetches a private file and turns a failed response into a sentence a person can act on. */
export async function fetchDownload(url: string, fallback: string) {
  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error("Could not reach the server. Check your connection and try again.");
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(apiErrorText(data?.error, fallback));
  }
  const blob = await response.blob();
  if (!blob.size) throw new Error(fallback);
  return { blob, filename: filenameFromDisposition(response.headers.get("content-disposition")) };
}

/** Saves a blob under the given name. The object URL is released after the click. */
export function saveBlob(blob: Blob, filename: string) {
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename || "download";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(href);
}

/** Opens a blob in a new tab so a failed PDF request stays on this page. */
export function openBlob(blob: Blob) {
  const href = URL.createObjectURL(blob);
  const opened = window.open(href, "_blank", "noopener");
  if (!opened) saveBlob(blob, "document.pdf");
  window.setTimeout(() => URL.revokeObjectURL(href), 60_000);
}
