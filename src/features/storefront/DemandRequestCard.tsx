"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";

export function DemandRequestCard({
  shopSlug,
  initialQuery = "",
}: {
  shopSlug: string;
  initialQuery?: string;
}): ReactElement {
  const [itemName, setItemName] = useState(initialQuery);
  const [buyerNote, setBuyerNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const editedRef = useRef(false);

  useEffect(() => {
    if (!editedRef.current && initialQuery) {
      setItemName(initialQuery);
    }
  }, [initialQuery]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setSuccess(null);

    const trimmed = itemName.trim();
    if (!trimmed) {
      setError("Enter the item name you are looking for.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch(
        `/api/shops/${encodeURIComponent(shopSlug)}/demand`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            itemName: trimmed,
            buyerNote: buyerNote.trim(),
          }),
        },
      );
      if (!response.ok) {
        setError("Could not send your request right now. Please try again.");
      } else {
        setSuccess(`Requested “${trimmed}” — the shop owner will see this!`);
        setItemName("");
        setBuyerNote("");
        editedRef.current = false;
      }
    } catch {
      setError("Network error while sending request. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-label="Request an unavailable item"
      className="mt-6 rounded-card border border-line bg-card p-5"
    >
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brand-strong">
        Can&apos;t find something?
      </p>
      <h3 className="mt-0.5 font-serif text-lg font-semibold text-ink">
        Request a dish or item
      </h3>
      <p className="mt-1 text-xs text-ink-muted">
        Let the shop know what you&apos;d like stocked next.
      </p>

      <form onSubmit={(e) => void handleSubmit(e)} className="mt-3 space-y-2.5">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            maxLength={80}
            value={itemName}
            disabled={submitting}
            onChange={(e) => {
              editedRef.current = true;
              setItemName(e.target.value);
            }}
            placeholder="e.g. Ragi Dosa or Cold Coffee"
            aria-label="Requested item name"
            className="min-h-10 flex-1 rounded-control border border-line bg-cream/60 px-3 text-sm text-ink placeholder:text-ink-muted/70 focus:border-brand focus:outline-none"
          />
          <input
            type="text"
            maxLength={200}
            value={buyerNote}
            disabled={submitting}
            onChange={(e) => setBuyerNote(e.target.value)}
            placeholder="Note (optional)"
            aria-label="Optional request note"
            className="min-h-10 flex-1 rounded-control border border-line bg-cream/60 px-3 text-sm text-ink placeholder:text-ink-muted/70 focus:border-brand focus:outline-none"
          />
          <button
            type="submit"
            disabled={submitting}
            className="min-h-10 shrink-0 rounded-control bg-brand px-4 text-xs font-semibold text-cream transition hover:bg-brand-strong disabled:opacity-50"
          >
            {submitting ? "Sending…" : "Request item"}
          </button>
        </div>

        {error ? (
          <p role="alert" className="text-xs font-medium text-danger">
            {error}
          </p>
        ) : null}
        {success ? (
          <p role="status" className="text-xs font-medium text-success">
            {success}
          </p>
        ) : null}
      </form>
    </section>
  );
}
