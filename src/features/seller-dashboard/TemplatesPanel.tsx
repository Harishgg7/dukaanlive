"use client";

import { useId, useState, type FormEvent } from "react";

import type { MenuTemplate, ShopMenu } from "@/lib/contracts";
import { MAX_TEMPLATE_NAME } from "@/lib/validation";

import {
  applyMenuTemplateApi,
  deleteMenuTemplateApi,
  saveMenuTemplateApi,
  sellerResultMessage,
} from "./api";
import { applyTemplateToMenuFixture } from "./menuDraft";

export type TemplatesPanelProps = {
  menu: ShopMenu;
  templates: MenuTemplate[];
  isFixtureMode: boolean;
  hasDraftChanges: boolean;
  onTemplatesChange: (templates: MenuTemplate[]) => void;
  onMenuApplied: (menu: ShopMenu) => void;
};

export function TemplatesPanel({
  menu,
  templates,
  isFixtureMode,
  hasDraftChanges,
  onTemplatesChange,
  onMenuApplied,
}: TemplatesPanelProps) {
  const headingId = useId();
  const inputId = useId();
  const [name, setName] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_TEMPLATE_NAME) {
      setError(`Enter a template name (1–${MAX_TEMPLATE_NAME} characters).`);
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);

    if (isFixtureMode) {
      const nextTemplate: MenuTemplate = {
        id: crypto.randomUUID ? crypto.randomUUID() : `tpl-${Date.now()}`,
        name: trimmed,
        createdAt: new Date().toISOString(),
        itemsSnapshot: menu.items
          .filter((item) => !item.archived)
          .map((item) => ({
            itemId: item.id,
            name: item.name,
            pricePaise: item.pricePaise,
            stock: item.stock,
            soldOut: item.soldOut,
            category: item.category,
            dietary: item.dietary,
          })),
      };
      onTemplatesChange([nextTemplate, ...templates]);
      setName("");
      setNotice(`Saved "${trimmed}" preset (fixture mode).`);
      setSaving(false);
      return;
    }

    const result = await saveMenuTemplateApi(menu.slug, trimmed);
    if (result.kind === "ok") {
      onTemplatesChange(result.data.templates ?? [result.data.template, ...templates]);
      setName("");
      setNotice(`Saved "${result.data.template.name}" preset.`);
    } else {
      setError(sellerResultMessage(result));
    }
    setSaving(false);
  }

  async function handleApply(template: MenuTemplate) {
    if (hasDraftChanges || busyId || saving) return;
    setBusyId(template.id);
    setError(null);
    setNotice(null);

    if (isFixtureMode) {
      const nextMenu = applyTemplateToMenuFixture(menu, template);
      onMenuApplied(nextMenu);
      setNotice(`Applied "${template.name}" (Revision ${nextMenu.revision} · Fixture mode).`);
      setBusyId(null);
      return;
    }

    const result = await applyMenuTemplateApi(menu.slug, template.id);
    if (result.kind === "ok") {
      onMenuApplied(result.data);
      setNotice(`Applied "${template.name}" (Revision ${result.data.revision}).`);
    } else {
      setError(sellerResultMessage(result));
    }
    setBusyId(null);
  }

  async function handleDelete(template: MenuTemplate) {
    if (busyId || saving) return;
    setBusyId(template.id);
    setError(null);
    setNotice(null);

    if (isFixtureMode) {
      onTemplatesChange(templates.filter((t) => t.id !== template.id));
      setNotice(`Deleted "${template.name}".`);
      setBusyId(null);
      return;
    }

    const result = await deleteMenuTemplateApi(menu.slug, template.id);
    if (result.kind === "ok") {
      onTemplatesChange(
        result.data ?? templates.filter((t) => t.id !== template.id),
      );
      setNotice(`Deleted "${template.name}".`);
    } else {
      setError(sellerResultMessage(result));
    }
    setBusyId(null);
  }

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-5 shadow-[0_10px_28px_-18px_rgba(48,24,15,0.22)]"
    >
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C58B45]">
          Daily Presets
        </p>
        <h2
          id={headingId}
          className="mt-0.5 font-serif text-lg font-semibold tracking-tight text-[#30180F]"
        >
          Daily menu templates
        </h2>
        <p className="mt-0.5 text-xs text-[#68412D]">
          Save today&apos;s prices and stock as a named preset and reapply in one tap.
        </p>
      </div>

      <form
        onSubmit={(event) => void handleSave(event)}
        className="mt-3.5 flex flex-wrap gap-2"
      >
        <label htmlFor={inputId} className="sr-only">
          Template name
        </label>
        <input
          id={inputId}
          type="text"
          maxLength={MAX_TEMPLATE_NAME}
          value={name}
          disabled={saving || menu.items.length === 0}
          onChange={(event) => setName(event.target.value)}
          placeholder="e.g. Monday Tiffin"
          className="min-h-10 flex-1 rounded-xl border border-[#E8D5B9] bg-[#FFF6E9] px-3 text-xs font-medium text-[#30180F] focus:border-[#C58B45] focus:outline-none"
        />
        <button
          type="submit"
          disabled={saving || menu.items.length === 0 || !name.trim()}
          className="min-h-10 rounded-xl bg-[#30180F] px-4 text-xs font-semibold text-[#FFF6E9] hover:bg-[#68412D] disabled:opacity-45"
        >
          {saving ? "Saving…" : "Save preset"}
        </button>
      </form>

      {hasDraftChanges ? (
        <p className="mt-2 text-xs text-[#68412D]">
          Publish or discard your pending edits before applying a template.
        </p>
      ) : null}

      {notice ? (
        <p className="mt-2.5 rounded-xl border border-[#C58B45]/50 bg-[#C58B45]/15 px-3 py-2 text-xs font-medium text-[#30180F]">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="mt-2.5 rounded-xl border border-[#C47756]/50 bg-[#C47756]/14 px-3 py-2 text-xs font-medium text-[#30180F]"
        >
          {error}
        </p>
      ) : null}

      {templates.length > 0 ? (
        <ul className="mt-3.5 space-y-2">
          {templates.map((template) => {
            const isBusy = busyId === template.id;
            return (
              <li
                key={template.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-[#30180F]">
                    {template.name}
                  </p>
                  <p className="text-[11px] text-[#68412D]">
                    {template.itemsSnapshot.length}{" "}
                    {template.itemsSnapshot.length === 1 ? "dish" : "dishes"}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={hasDraftChanges || Boolean(busyId) || saving}
                    onClick={() => void handleApply(template)}
                    className="min-h-9 rounded-xl bg-[#C58B45] px-3 text-xs font-semibold text-[#30180F] hover:bg-[#C58B45]/80 disabled:opacity-45"
                  >
                    {isBusy ? "Applying…" : "Apply"}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busyId) || saving}
                    onClick={() => void handleDelete(template)}
                    aria-label={`Delete template ${template.name}`}
                    className="min-h-9 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-2.5 text-xs font-semibold text-[#C47756] hover:bg-[#C47756]/10 disabled:opacity-45"
                  >
                    Delete
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
