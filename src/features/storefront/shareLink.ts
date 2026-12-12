export type ShareOutcome = "shared" | "copied" | "dismissed" | "failed";

/**
 * Uses the native share sheet when the browser has one, otherwise copies the
 * menu link. Both paths are user initiated, so no clipboard prompt on load.
 */
export async function shareShopLink(input: {
  url: string;
  title: string;
}): Promise<ShareOutcome> {
  const nav = typeof navigator === "undefined" ? undefined : navigator;

  if (nav && typeof nav.share === "function") {
    try {
      await nav.share({ title: input.title, url: input.url });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return "dismissed";
      }
    }
  }

  if (nav?.clipboard && typeof nav.clipboard.writeText === "function") {
    try {
      await nav.clipboard.writeText(input.url);
      return "copied";
    } catch {
      // Fall through to the selection-based copy below.
    }
  }

  if (typeof document !== "undefined") {
    try {
      const field = document.createElement("textarea");
      field.value = input.url;
      field.setAttribute("readonly", "");
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.appendChild(field);
      field.select();
      const copied = document.execCommand("copy");
      field.remove();
      if (copied) return "copied";
    } catch {
      // Report the failure below.
    }
  }

  return "failed";
}
