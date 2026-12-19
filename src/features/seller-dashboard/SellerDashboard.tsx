"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { signOutAction } from "@/app/seller/sign-in/actions";
import type {
  AiCoachSnapshot,
  BiSettings,
  BiSettingsUpdate,
  DemandRequestStatus,
  LoyaltyReward,
  MenuProposal,
  MenuTemplate,
  PaymentStatus,
  SellerIntelligencePayload,
  SellerOrder,
  SellerShop,
  ShopExpense,
  ShopExpenseInput,
  ShopMenu,
  ShopSettings,
  ShopSettingsUpdate,
  SupplierPriceEntry,
  SupplierRecord,
} from "@/lib/contracts";
import {
  getFixtureMenuTemplates,
  getFixtureSellerShop,
  getFixtureShopSettings,
} from "@/lib/fixtures";
import {
  buildRuleBasedCoachSuggestion,
  computeSellerIntelligence,
} from "@/lib/intelligence";
import type {
  LoyaltyRewardInput,
  SupplierInput,
  SupplierPriceInput,
} from "@/lib/validation";

import {
  fetchSellerShop,
  patchSellerOrder,
  patchShopSettings,
  publishMenuProposal,
  sellerResultMessage,
  updateShopCatalog,
} from "./api";
import {
  createLoyaltyRewardApi,
  createShopExpenseApi,
  createSupplierApi,
  deleteShopExpenseApi,
  fetchSellerIntelligence,
  generateAiCoachApi,
  patchBiSettingsApi,
  patchDemandStatusApi,
  recordSupplierPriceApi,
  toggleLoyaltyRewardApi,
} from "./biApi";
import { CostsSuppliersPanel } from "./CostsSuppliersPanel";
import {
  createLoadGate,
  intelligenceTriggerKey,
  shouldLoadIntelligence,
} from "./dashboardLoad";
import { CustomersGrowthPanel } from "./CustomersGrowthPanel";
import { InsightsPanel } from "./InsightsPanel";
import {
  applyCatalogUpdateToMenuFixture,
  applyOrderPatchToFixture,
  applyProposalToDrafts,
  applyProposalToMenuFixture,
  createInitialDrafts,
  createItemDraft,
  evaluateDrafts,
  formatRupeesInput,
  reconcileDrafts,
} from "./menuDraft";
import { MenuReviewPanel } from "./MenuReviewPanel";
import { OrdersPanel } from "./OrdersPanel";
import { ShopSettingsPanel } from "./ShopSettingsPanel";
import { playNewOrderChime } from "./soundAlert";
import { StorefrontShareCard } from "./StorefrontShareCard";
import { useSellerOrderPoller } from "./useOrderPoller";
import type {
  ConflictAlert,
  DashboardMode,
  DashboardTab,
  MenuDraftMap,
  MenuItemDraft,
} from "./types";

const SOUND_ALERT_STORAGE_KEY = "dukaanlive:seller-sound-alert";

function buildFixtureSellerShop(): SellerShop {
  const base = getFixtureSellerShop();
  const settings = base.settings ?? getFixtureShopSettings();
  const templates = base.templates ?? getFixtureMenuTemplates();
  return {
    menu: {
      ...base.menu,
      isOpen: base.menu.isOpen ?? settings.isOpen,
      pausedReason: base.menu.pausedReason ?? settings.pausedReason,
      orderHours: base.menu.orderHours ?? settings.orderHours,
    },
    orders: base.orders,
    settings,
    templates,
  };
}

export function SellerDashboard() {
  const [mode, setMode] = useState<DashboardMode>("loading");
  const [shop, setShop] = useState<SellerShop | null>(null);
  const [drafts, setDrafts] = useState<MenuDraftMap>({});
  const [orderIds, setOrderIds] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<DashboardTab>("menu");
  const [loadError, setLoadError] = useState<string | null>(null);

  const [refreshing, setRefreshing] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const [proposalNotice, setProposalNotice] = useState<string | null>(null);
  const [publishSuccess, setPublishSuccess] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ConflictAlert | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  const [soundAlertsEnabled, setSoundAlertsEnabled] = useState(false);

  const [busyOrderIds, setBusyOrderIds] = useState<
    Record<string, "confirm" | "reject" | "ready_for_pickup" | "complete" | "payment" | undefined>
  >({});
  const [orderErrors, setOrderErrors] = useState<
    Record<string, string | undefined>
  >({});

  const [intelligence, setIntelligence] =
    useState<SellerIntelligencePayload | null>(null);
  const [biLoading, setBiLoading] = useState(false);
  const [biError, setBiError] = useState<string | null>(null);
  const [biBusy, setBiBusy] = useState(false);
  const [generatingCoach, setGeneratingCoach] = useState(false);

  // Fixture-mode local BI state (never used in live mode)
  const [fixtureBiSettings, setFixtureBiSettings] = useState<BiSettings>({
    minProfitMarginBps: 1500,
    retentionInactiveDays: 14,
    loyaltyEnabled: true,
    loyaltyPointsPer100Inr: 5,
    loyaltyPointValuePaise: 100,
  });
  const [fixtureExpenses, setFixtureExpenses] = useState<ShopExpense[]>([]);
  const [fixtureSuppliers, setFixtureSuppliers] = useState<SupplierRecord[]>([]);
  const [fixtureSupplierPrices, setFixtureSupplierPrices] = useState<
    SupplierPriceEntry[]
  >([]);
  const [fixtureRewards, setFixtureRewards] = useState<LoyaltyReward[]>([]);
  const [fixtureCoach, setFixtureCoach] = useState<AiCoachSnapshot | null>(null);

  const shopRef = useRef(shop);
  shopRef.current = shop;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const orderIdsRef = useRef(orderIds);
  orderIdsRef.current = orderIds;
  const prevPendingCountRef = useRef<number | null>(null);

  // Fixture-only BI inputs, read through a ref so the loaders stay
  // identity-stable. Reading them from the closure would rebuild the loaders on
  // every fixture edit, re-run the mount effect and fetch the shop again.
  const fixtureStateRef = useRef({
    biSettings: fixtureBiSettings,
    expenses: fixtureExpenses,
    suppliers: fixtureSuppliers,
    supplierPrices: fixtureSupplierPrices,
    rewards: fixtureRewards,
    coach: fixtureCoach,
  });
  fixtureStateRef.current = {
    biSettings: fixtureBiSettings,
    expenses: fixtureExpenses,
    suppliers: fixtureSuppliers,
    supplierPrices: fixtureSupplierPrices,
    rewards: fixtureRewards,
    coach: fixtureCoach,
  };

  // False after unmount, so no late response writes to a dead component.
  const mountedRef = useRef(true);
  // Discards a seller-dashboard response that a newer load has superseded.
  const loadGateRef = useRef(createLoadGate());
  // Discards an intelligence response that a newer request superseded.
  const intelligenceSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadGateRef.current.invalidate();
      intelligenceSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SOUND_ALERT_STORAGE_KEY);
      if (saved === "on") {
        setSoundAlertsEnabled(true);
      }
    } catch {
      // Ignore storage failures.
    }
  }, []);

  /**
   * Stable on purpose: no dependency array entries, because everything it needs
   * is read from a ref at call time. `[]` deps are what break the feedback loop
   * (load -> setShop -> new callback -> effect -> load -> ...).
   */
  const loadIntelligence = useCallback(async () => {
    const currentShop = shopRef.current;
    const currentMode = modeRef.current;
    if (!currentShop) return;

    if (currentMode === "fixture") {
      const fixture = fixtureStateRef.current;
      setBiError(null);
      const computed = computeSellerIntelligence({
        items: currentShop.menu.items,
        orders: currentShop.orders,
        expenses: fixture.expenses,
        demandRequests: [],
        suppliers: fixture.suppliers,
        supplierPrices: fixture.supplierPrices,
        loyalty: {
          settings: {
            loyaltyEnabled: fixture.biSettings.loyaltyEnabled,
            loyaltyPointsPer100Inr: fixture.biSettings.loyaltyPointsPer100Inr,
            loyaltyPointValuePaise: fixture.biSettings.loyaltyPointValuePaise,
          },
          totalPointsOutstanding: 0,
          accounts: [],
          rewards: fixture.rewards,
          transactions: [],
        },
        biSettings: fixture.biSettings,
        coach: fixture.coach,
        isSampleData: true,
      });
      setIntelligence(computed);
      return;
    }

    if (currentMode !== "live") return;

    const requestSeq = intelligenceSeqRef.current + 1;
    intelligenceSeqRef.current = requestSeq;

    setBiLoading(true);
    setBiError(null);
    const result = await fetchSellerIntelligence(currentShop.menu.slug);

    // Superseded by a newer intelligence request, or unmounted: drop it.
    if (!mountedRef.current || intelligenceSeqRef.current !== requestSeq) return;

    if (result.kind === "ok") {
      setIntelligence(result.data);
    } else if (result.kind === "unauthenticated") {
      setMode("unauthenticated");
    } else {
      setBiError(sellerResultMessage(result));
    }
    setBiLoading(false);
  }, []);

  const refreshFixtureInPlace = useCallback(() => {
    setLoadError(null);
    setConflict(null);
    setOrderErrors({});
    setPublishError(null);
    setBiError(null);
    void loadIntelligence();
  }, [loadIntelligence]);

  /**
   * Stable for the same reason as `loadIntelligence`. Drafts, orders and the
   * current mode come from refs, so a refresh keeps unsaved edits exactly as the
   * seller left them and a mount effect can never re-trigger itself.
   */
  const loadShop = useCallback(
    async (options?: {
      isRefresh?: boolean;
      silent?: boolean;
      preserveDrafts?: boolean;
    }) => {
      const isRefresh = options?.isRefresh ?? false;
      const silent = options?.silent ?? false;
      const preserveDrafts = options?.preserveDrafts ?? false;

      if (isRefresh && modeRef.current === "fixture") {
        if (!silent) {
          refreshFixtureInPlace();
        }
        return;
      }

      if (isRefresh && !silent) {
        setRefreshing(true);
      } else if (!isRefresh) {
        setMode("loading");
      }

      if (!silent) {
        setLoadError(null);
      }

      const requestSeq = loadGateRef.current.begin();

      const result = await fetchSellerShop();

      // A newer load started while this one was in flight, or the dashboard is
      // gone: drop the stale response so an older snapshot can never overwrite
      // a newer one.
      if (!mountedRef.current || !loadGateRef.current.isCurrent(requestSeq)) {
        return;
      }

      if (result.kind === "ok") {
        setMode("live");
        const previous = shopRef.current;
        const nextMenu = result.data.menu;
        if (previous && (preserveDrafts || !isRefresh || silent)) {
          const reconciled = reconcileDrafts(
            previous.menu,
            nextMenu,
            draftsRef.current,
            orderIdsRef.current,
          );
          setDrafts(reconciled.drafts);
          setOrderIds(reconciled.orderIds);
        } else {
          setDrafts(createInitialDrafts(nextMenu));
          setOrderIds(nextMenu.items.map((item) => item.id));
        }
        setShop((prev) =>
          prev && preserveDrafts ? { ...prev, menu: nextMenu } : result.data,
        );
        if (isRefresh && !silent) {
          setConflict(null);
          setOrderErrors({});
          setPublishError(null);
        }
      } else if (result.kind === "unauthenticated") {
        setMode("unauthenticated");
      } else if (result.kind === "no_shop") {
        setMode("no_shop");
      } else if (result.kind === "fixture_fallback") {
        const fixture = buildFixtureSellerShop();
        setMode("fixture");
        setShop(fixture);
        setDrafts(createInitialDrafts(fixture.menu));
        setOrderIds(fixture.menu.items.map((item) => item.id));
        if (isRefresh && !silent) {
          setConflict(null);
          setOrderErrors({});
          setPublishError(null);
          setProposalNotice(null);
          setPublishSuccess(null);
        }
      } else if (!silent) {
        setLoadError(result.message);
        if (!isRefresh) {
          setMode("error");
        }
      }

      if (isRefresh && !silent) {
        setRefreshing(false);
      }
    },
    [refreshFixtureInPlace],
  );

  // Mount-only: `loadShop` is stable, so this can never re-fire on its own.
  useEffect(() => {
    void loadShop();
  }, [loadShop]);

  const intelligenceKey = intelligenceTriggerKey({
    shopSlug: shop?.menu.slug ?? null,
    mode,
    activeTab,
  });

  useEffect(() => {
    if (
      !shouldLoadIntelligence({
        shopSlug: shopRef.current?.menu.slug ?? null,
        mode,
        activeTab,
      })
    ) {
      return;
    }
    void loadIntelligence();
  }, [
    intelligenceKey,
    mode,
    activeTab,
    loadIntelligence,
    // Fixture mode recomputes locally when its own inputs change.
    fixtureExpenses,
    fixtureSuppliers,
    fixtureSupplierPrices,
    fixtureRewards,
    fixtureBiSettings,
    fixtureCoach,
  ]);


  const handlePolledOrders = useCallback((orders: SellerOrder[]) => {
    // Orders only: the menu and every unsaved draft stay exactly as they are.
    setShop((previous) => (previous ? { ...previous, orders } : previous));
  }, []);

  const handlePolledAuthFailure = useCallback(() => {
    setMode("unauthenticated");
  }, []);

  const handleOrdersRefreshError = useCallback((message: string) => {
    setLoadError(message);
  }, []);

  /**
   * Background order polling.
   *
   * Active only on the Orders tab of a live dashboard. The poller refreshes on
   * entry and on visibility return, pauses while the browser tab is hidden,
   * never overlaps a request, and discards anything overtaken by a
   * confirm/reject/payment mutation or by unmount.
   */
  const { refreshOrders, beginOrderMutation } = useSellerOrderPoller({
    ordersTabActive: activeTab === "orders" && mode === "live",
    onOrders: handlePolledOrders,
    onUnauthenticated: handlePolledAuthFailure,
    onManualError: handleOrdersRefreshError,
  });

  const refreshOrdersManually = useCallback(async () => {
    if (modeRef.current === "fixture") {
      refreshFixtureInPlace();
      return;
    }
    setRefreshing(true);
    setLoadError(null);
    try {
      await refreshOrders({ manual: true });
    } finally {
      setRefreshing(false);
    }
  }, [refreshOrders, refreshFixtureInPlace]);

  const evaluation = useMemo(() => {
    if (!shop) {
      return {
        proposal: null,
        catalogUpdate: null,
        hasMetadataChanges: false,
        orderChanged: false,
        fieldErrors: {},
        hasErrors: false,
        changedItems: [],
        tooManyChanges: false,
      };
    }
    return evaluateDrafts(shop.menu, drafts, orderIds);
  }, [shop, drafts, orderIds]);

  const pendingOrderCount = useMemo(() => {
    if (!shop) return 0;
    return shop.orders.filter((order) => order.status === "pending").length;
  }, [shop]);

  useEffect(() => {
    if (!shop) return;
    if (prevPendingCountRef.current === null) {
      prevPendingCountRef.current = pendingOrderCount;
      return;
    }
    if (pendingOrderCount > prevPendingCountRef.current && soundAlertsEnabled) {
      playNewOrderChime();
    }
    prevPendingCountRef.current = pendingOrderCount;
  }, [shop, pendingOrderCount, soundAlertsEnabled]);

  const activeDishCount = useMemo(() => {
    if (!shop) return 0;
    return shop.menu.items.filter(
      (item) => !item.archived && !item.soldOut && item.stock > 0,
    ).length;
  }, [shop]);

  const activeTotalDishCount = useMemo(() => {
    if (!shop) return 0;
    return shop.menu.items.filter((item) => !item.archived).length;
  }, [shop]);

  const effectiveSettings: ShopSettings = useMemo(() => {
    if (!shop) {
      return {
        name: "",
        phone: "",
        upiId: null,
        isOpen: true,
        pausedReason: "",
        orderHours: "",
      };
    }
    if (shop.settings) return shop.settings;
    return {
      name: shop.menu.name,
      phone: "+919876543210",
      upiId: null,
      isOpen: shop.menu.isOpen ?? true,
      pausedReason: shop.menu.pausedReason ?? "",
      orderHours: shop.menu.orderHours ?? "",
    };
  }, [shop]);

  const isShopOpen = shop?.settings?.isOpen ?? shop?.menu.isOpen ?? true;

  function handleToggleSoundAlerts() {
    const next = !soundAlertsEnabled;
    setSoundAlertsEnabled(next);
    try {
      window.localStorage.setItem(SOUND_ALERT_STORAGE_KEY, next ? "on" : "off");
    } catch {
      // Ignore storage errors.
    }
    if (next) {
      playNewOrderChime();
    }
  }

  function handleEnterFixturePreview() {
    const fixture = buildFixtureSellerShop();
    setMode("fixture");
    setShop(fixture);
    setDrafts(createInitialDrafts(fixture.menu));
    setOrderIds(fixture.menu.items.map((item) => item.id));
    setLoadError(null);
    setConflict(null);
    setBiError(null);
  }

  function handleProposal(proposal: MenuProposal) {
    if (!shop) return;
    setPublishSuccess(null);
    setPublishError(null);

    const applied = applyProposalToDrafts(shop.menu, drafts, proposal);
    if (!applied.ok) {
      setProposalNotice(null);
      if (applied.error === "stale_revision") {
        setConflict({
          title: "Menu changed since this draft was created",
          message: `The draft targeted revision ${proposal.revision}, but the published menu is at revision ${shop.menu.revision}. Refresh the menu before making changes.`,
          source: "menu",
        });
      } else {
        setPublishError(
          "The proposed change referenced an unknown menu item. Refresh the menu and try again.",
        );
      }
      return;
    }

    setConflict(null);
    setDrafts(applied.drafts);
    setProposalNotice(
      `Loaded ${applied.appliedCount} proposed ${
        applied.appliedCount === 1 ? "change" : "changes"
      } into review. Edit if needed, then press Publish.`,
    );
  }

  function handleUpdateItemDraft(itemId: string, patch: Partial<MenuItemDraft>) {
    if (!shop) return;
    setPublishSuccess(null);
    setPublishError(null);
    setDrafts((previous) => {
      const item = shop.menu.items.find((entry) => entry.id === itemId);
      const current = previous[itemId] ?? (item ? createItemDraft(item) : undefined);
      if (!current) return previous;
      return {
        ...previous,
        [itemId]: { ...current, ...patch },
      };
    });
  }

  function handleReorderItems(nextOrderIds: string[]) {
    setPublishSuccess(null);
    setPublishError(null);
    setOrderIds(nextOrderIds);
  }

  function handleResetItemDraft(itemId: string) {
    if (!shop) return;
    const item = shop.menu.items.find((entry) => entry.id === itemId);
    if (!item) return;
    setPublishError(null);
    setDrafts((previous) => ({
      ...previous,
      [itemId]: createItemDraft(item),
    }));
  }

  function handleDiscardAllDrafts() {
    if (!shop) return;
    setDrafts(createInitialDrafts(shop.menu));
    setOrderIds(shop.menu.items.map((item) => item.id));
    setProposalNotice(null);
    setPublishError(null);
    setPublishSuccess(null);
    setConflict(null);
  }

  /**
   * A new product or applied template bumps the menu revision, so replace the
   * menu and rebuild every draft from it.
   */
  function handleProductAdded(menu: ShopMenu) {
    setShop((previous) => (previous ? { ...previous, menu } : previous));
    setDrafts(createInitialDrafts(menu));
    setOrderIds(menu.items.map((item) => item.id));
    setProposalNotice(null);
    setPublishError(null);
    setPublishSuccess(null);
    setConflict(null);
  }

  function handleTemplatesChange(templates: MenuTemplate[]) {
    setShop((previous) => (previous ? { ...previous, templates } : previous));
  }

  async function handleGenerateCoach() {
    if (!shop) return;
    setGeneratingCoach(true);
    setBiError(null);
    if (mode === "fixture") {
      const base = computeSellerIntelligence({
        items: shop.menu.items,
        orders: shop.orders,
        expenses: fixtureExpenses,
        demandRequests: [],
        suppliers: fixtureSuppliers,
        supplierPrices: fixtureSupplierPrices,
        loyalty: {
          settings: {
            loyaltyEnabled: fixtureBiSettings.loyaltyEnabled,
            loyaltyPointsPer100Inr: fixtureBiSettings.loyaltyPointsPer100Inr,
            loyaltyPointValuePaise: fixtureBiSettings.loyaltyPointValuePaise,
          },
          totalPointsOutstanding: 0,
          accounts: [],
          rewards: fixtureRewards,
          transactions: [],
        },
        biSettings: fixtureBiSettings,
        coach: null,
        isSampleData: true,
      });
      setFixtureCoach({
        id: "fixture-coach",
        source: "rule_based",
        createdAt: new Date().toISOString(),
        aiUnavailableReason: "fixture_mode",
        payload: buildRuleBasedCoachSuggestion(base),
      });
      setGeneratingCoach(false);
      return;
    }

    const res = await generateAiCoachApi(shop.menu.slug);
    if (res.kind === "ok") {
      setIntelligence((prev) =>
        prev ? { ...prev, coach: res.data.snapshot } : prev,
      );
    } else if (res.kind === "unauthenticated") {
      setMode("unauthenticated");
    } else {
      setBiError(sellerResultMessage(res));
    }
    setGeneratingCoach(false);
  }

  async function handleUpdateBiSettings(patch: BiSettingsUpdate) {
    if (!shop) return;
    setBiBusy(true);
    setBiError(null);
    if (mode === "fixture") {
      setFixtureBiSettings((prev) => ({ ...prev, ...patch }));
      setBiBusy(false);
      return;
    }
    const res = await patchBiSettingsApi(shop.menu.slug, patch);
    if (res.kind === "ok") {
      await loadIntelligence();
    } else if (res.kind === "unauthenticated") {
      setMode("unauthenticated");
    } else {
      setBiError(sellerResultMessage(res));
    }
    setBiBusy(false);
  }

  function handleApplyDiscountDraft(itemId: string, newPricePaise: number) {
    handleUpdateItemDraft(itemId, {
      priceInput: formatRupeesInput(newPricePaise),
      hasProposalPrice: true,
    });
    setProposalNotice(
      "Loaded margin-safe discount price into your Menu draft. Review and press Publish to apply.",
    );
  }

  async function handleCreateExpense(input: ShopExpenseInput): Promise<boolean> {
    if (!shop) return false;
    setBiBusy(true);
    setBiError(null);
    if (mode === "fixture") {
      setFixtureExpenses((prev) => [
        {
          id: `exp-${Date.now()}`,
          title: input.title,
          category: input.category,
          amountPaise: input.amountPaise,
          incurredOn: input.incurredOn,
          notes: input.notes ?? "",
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      setBiBusy(false);
      return true;
    }
    const res = await createShopExpenseApi(shop.menu.slug, input);
    setBiBusy(false);
    if (res.kind === "ok") {
      await loadIntelligence();
      return true;
    }
    if (res.kind === "unauthenticated") {
      setMode("unauthenticated");
      return false;
    }
    setBiError(sellerResultMessage(res));
    return false;
  }

  async function handleDeleteExpense(expenseId: string) {
    if (!shop) return;
    setBiBusy(true);
    setBiError(null);
    if (mode === "fixture") {
      setFixtureExpenses((prev) => prev.filter((e) => e.id !== expenseId));
      setBiBusy(false);
      return;
    }
    const res = await deleteShopExpenseApi(shop.menu.slug, expenseId);
    setBiBusy(false);
    if (res.kind === "ok") {
      await loadIntelligence();
    } else if (res.kind === "unauthenticated") {
      setMode("unauthenticated");
    } else {
      setBiError(sellerResultMessage(res));
    }
  }

  async function handleCreateSupplier(input: SupplierInput): Promise<boolean> {
    if (!shop) return false;
    setBiBusy(true);
    setBiError(null);
    if (mode === "fixture") {
      setFixtureSuppliers((prev) => [
        ...prev,
        {
          id: `sup-${Date.now()}`,
          name: input.name,
          phone: input.phone,
          notes: input.notes,
          createdAt: new Date().toISOString(),
        },
      ]);
      setBiBusy(false);
      return true;
    }
    const res = await createSupplierApi(shop.menu.slug, input);
    setBiBusy(false);
    if (res.kind === "ok") {
      await loadIntelligence();
      return true;
    }
    if (res.kind === "unauthenticated") {
      setMode("unauthenticated");
      return false;
    }
    setBiError(sellerResultMessage(res));
    return false;
  }

  async function handleRecordSupplierPrice(
    input: SupplierPriceInput,
  ): Promise<boolean> {
    if (!shop) return false;
    setBiBusy(true);
    setBiError(null);
    if (mode === "fixture") {
      const supName =
        fixtureSuppliers.find((s) => s.id === input.supplierId)?.name ??
        "Supplier";
      setFixtureSupplierPrices((prev) => [
        {
          id: `sp-${Date.now()}`,
          supplierId: input.supplierId,
          supplierName: supName,
          itemId: input.itemId,
          productName: input.productName,
          normalizedProduct: input.productName.trim().toLowerCase(),
          unitPricePaise: input.unitPricePaise,
          unitLabel: input.unitLabel,
          notes: input.notes,
          recordedAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      setBiBusy(false);
      return true;
    }
    const res = await recordSupplierPriceApi(shop.menu.slug, input);
    setBiBusy(false);
    if (res.kind === "ok") {
      await loadIntelligence();
      return true;
    }
    if (res.kind === "unauthenticated") {
      setMode("unauthenticated");
      return false;
    }
    setBiError(sellerResultMessage(res));
    return false;
  }

  async function handleCreateLoyaltyReward(
    input: LoyaltyRewardInput,
  ): Promise<boolean> {
    if (!shop) return false;
    setBiBusy(true);
    setBiError(null);
    if (mode === "fixture") {
      setFixtureRewards((prev) => [
        ...prev,
        {
          id: `rew-${Date.now()}`,
          ...input,
          active: true,
          createdAt: new Date().toISOString(),
        },
      ]);
      setBiBusy(false);
      return true;
    }
    const res = await createLoyaltyRewardApi(shop.menu.slug, input);
    setBiBusy(false);
    if (res.kind === "ok") {
      await loadIntelligence();
      return true;
    }
    if (res.kind === "unauthenticated") {
      setMode("unauthenticated");
      return false;
    }
    setBiError(sellerResultMessage(res));
    return false;
  }

  async function handleToggleLoyaltyReward(rewardId: string, active: boolean) {
    if (!shop) return;
    setBiBusy(true);
    setBiError(null);
    if (mode === "fixture") {
      setFixtureRewards((prev) =>
        prev.map((r) => (r.id === rewardId ? { ...r, active } : r)),
      );
      setBiBusy(false);
      return;
    }
    const res = await toggleLoyaltyRewardApi(shop.menu.slug, rewardId, active);
    setBiBusy(false);
    if (res.kind === "ok") {
      await loadIntelligence();
    } else if (res.kind === "unauthenticated") {
      setMode("unauthenticated");
    } else {
      setBiError(sellerResultMessage(res));
    }
  }

  async function handleUpdateDemandStatus(
    normalizedName: string,
    status: DemandRequestStatus,
  ) {
    if (!shop || mode === "fixture") return;
    setBiBusy(true);
    setBiError(null);
    const res = await patchDemandStatusApi(
      shop.menu.slug,
      normalizedName,
      status,
    );
    setBiBusy(false);
    if (res.kind === "ok") {
      await loadIntelligence();
    } else if (res.kind === "unauthenticated") {
      setMode("unauthenticated");
    } else {
      setBiError(sellerResultMessage(res));
    }
  }

  async function handleSaveSettings(patch: ShopSettingsUpdate): Promise<boolean> {
    if (!shop) return false;

    setSavingSettings(true);
    setSettingsError(null);

    if (mode === "fixture") {
      const nextSettings: ShopSettings = {
        ...effectiveSettings,
        ...patch,
      };
      setShop((previous) =>
        previous
          ? {
              ...previous,
              settings: nextSettings,
              menu: {
                ...previous.menu,
                name: nextSettings.name,
                isOpen: nextSettings.isOpen,
                pausedReason: nextSettings.pausedReason,
                orderHours: nextSettings.orderHours,
                revision: previous.menu.revision + 1,
              },
            }
          : previous,
      );
      setSavingSettings(false);
      return true;
    }

    const result = await patchShopSettings(shop.menu.slug, patch);

    if (result.kind === "ok") {
      const { settings, menu } = result.data;
      const previous = shopRef.current;
      if (previous && menu) {
        const reconciled = reconcileDrafts(
          previous.menu,
          menu,
          draftsRef.current,
          orderIdsRef.current,
        );
        setDrafts(reconciled.drafts);
        setOrderIds(reconciled.orderIds);
      }
      setShop((prev) => {
        if (!prev) return prev;
        const nextMenu = menu
          ? menu
          : {
              ...prev.menu,
              name: settings.name,
              isOpen: settings.isOpen,
              pausedReason: settings.pausedReason,
              orderHours: settings.orderHours,
            };
        return {
          ...prev,
          settings,
          menu: nextMenu,
        };
      });
      if (!menu) {
        void loadShop({ isRefresh: true, silent: true });
      }
      setSavingSettings(false);
      return true;
    }

    if (result.kind === "unauthenticated") {
      setMode("unauthenticated");
    } else if (result.kind === "no_shop") {
      setMode("no_shop");
    } else {
      setSettingsError(sellerResultMessage(result));
    }

    setSavingSettings(false);
    return false;
  }

  async function handlePublish() {
    if (!shop || (!evaluation.proposal && !evaluation.catalogUpdate)) return;

    setPublishing(true);
    setPublishError(null);
    setPublishSuccess(null);
    setConflict(null);

    if (mode === "fixture") {
      const outcome =
        evaluation.hasMetadataChanges && evaluation.catalogUpdate
          ? applyCatalogUpdateToMenuFixture(shop.menu, evaluation.catalogUpdate)
          : evaluation.proposal
            ? applyProposalToMenuFixture(shop.menu, evaluation.proposal)
            : null;

      if (!outcome || !outcome.ok) {
        setConflict({
          title: "Stale menu conflict",
          message:
            "The menu changed before your edits could be published. Refresh to load the latest menu.",
          source: "menu",
        });
      } else {
        setShop((previous) =>
          previous ? { ...previous, menu: outcome.menu } : previous,
        );
        setDrafts(createInitialDrafts(outcome.menu));
        setOrderIds(outcome.menu.items.map((item) => item.id));
        setProposalNotice(null);
        setPublishSuccess(
          `Published menu updates (Revision ${outcome.menu.revision} · Fixture mode).`,
        );
      }
      setPublishing(false);
      return;
    }

    const result =
      evaluation.hasMetadataChanges && evaluation.catalogUpdate
        ? await updateShopCatalog(shop.menu.slug, evaluation.catalogUpdate)
        : evaluation.proposal
          ? await publishMenuProposal(shop.menu.slug, evaluation.proposal)
          : null;

    if (!result) {
      setPublishing(false);
      return;
    }

    if (result.kind === "ok") {
      setShop((previous) =>
        previous ? { ...previous, menu: result.data } : previous,
      );
      setDrafts(createInitialDrafts(result.data));
      setOrderIds(result.data.items.map((item) => item.id));
      setProposalNotice(null);
      setPublishSuccess(
        `Menu published successfully (Revision ${result.data.revision}).`,
      );
    } else if (result.kind === "unauthenticated") {
      setMode("unauthenticated");
    } else if (result.kind === "conflict") {
      setConflict({
        title: "Stale menu conflict",
        message: result.message,
        source: "menu",
      });
    } else if (result.kind === "fixture_fallback") {
      setPublishError(
        "The live publish endpoint is not configured yet. Refresh to switch to fixture mode.",
      );
    } else if (result.kind === "no_shop") {
      setMode("no_shop");
    } else {
      setPublishError(result.message);
    }

    setPublishing(false);
  }

  function replaceOrderInState(updatedOrder: SellerOrder) {
    setShop((previous) => {
      if (!previous) return previous;
      return {
        ...previous,
        orders: previous.orders.map((order) =>
          order.orderId === updatedOrder.orderId ? updatedOrder : order,
        ),
      };
    });
  }

  async function handleOrderAction(
    orderId: string,
    action: "confirm" | "reject" | "ready_for_pickup" | "complete",
  ) {
    if (!shop) return;

    setBusyOrderIds((previous) => ({ ...previous, [orderId]: action }));
    setOrderErrors((previous) => ({ ...previous, [orderId]: undefined }));
    setConflict(null);

    // Pause background polling for the whole mutation and drop anything that
    // was already in flight, so a pre-mutation snapshot cannot revert it.
    const endMutation = beginOrderMutation();

    try {
      if (mode === "fixture") {
        const outcome = applyOrderPatchToFixture(shop, orderId, { action });
        if (!outcome.ok) {
          const message =
            outcome.code === "insufficient_stock"
              ? "Not enough stock left to confirm this order. Refresh or update stock on the Menu tab."
              : outcome.code === "invalid_state"
                ? "This order status cannot be changed anymore. Refresh orders to see the latest state."
                : "Order could not be found.";
          setOrderErrors((previous) => ({ ...previous, [orderId]: message }));
          setConflict({
            title:
              outcome.code === "insufficient_stock"
                ? "Stock conflict"
                : "Order conflict",
            message,
            source: "order",
            orderId,
          });
        } else {
          setShop(outcome.shop);
          if (action === "confirm") {
            const reconciled = reconcileDrafts(
              shop.menu,
              outcome.shop.menu,
              draftsRef.current,
              orderIdsRef.current,
            );
            setDrafts(reconciled.drafts);
            setOrderIds(reconciled.orderIds);
          }
        }
        return;
      }

      const result = await patchSellerOrder(shop.menu.slug, orderId, { action });

      if (result.kind === "ok") {
        replaceOrderInState(result.data);
        // Confirming an order decrements stock and bumps menu revision on the
        // server. This silent sync keeps the seller's unsaved drafts intact.
        if (action === "confirm") {
          void loadShop({
            isRefresh: true,
            silent: true,
            preserveDrafts: true,
          });
        }
      } else if (result.kind === "unauthenticated") {
        setMode("unauthenticated");
      } else if (result.kind === "conflict") {
        setOrderErrors((previous) => ({ ...previous, [orderId]: result.message }));
        setConflict({
          title:
            result.code === "insufficient_stock"
              ? "Stock conflict"
              : "Order state conflict",
          message: result.message,
          source: "order",
          orderId,
        });
      } else if (result.kind === "fixture_fallback") {
        setOrderErrors((previous) => ({
          ...previous,
          [orderId]:
            "Live order endpoint is not configured yet. Refresh to use fixture mode.",
        }));
      } else if (result.kind === "no_shop") {
        setMode("no_shop");
      } else {
        setOrderErrors((previous) => ({ ...previous, [orderId]: result.message }));
      }
    } finally {
      setBusyOrderIds((previous) => ({ ...previous, [orderId]: undefined }));
      endMutation();
    }
  }

  async function handlePaymentChange(
    orderId: string,
    paymentStatus: PaymentStatus,
  ) {
    if (!shop) return;

    setBusyOrderIds((previous) => ({ ...previous, [orderId]: "payment" }));
    setOrderErrors((previous) => ({ ...previous, [orderId]: undefined }));

    const endMutation = beginOrderMutation();

    try {
      if (mode === "fixture") {
        const outcome = applyOrderPatchToFixture(shop, orderId, { paymentStatus });
        if (!outcome.ok) {
          setOrderErrors((previous) => ({
            ...previous,
            [orderId]: "Could not update payment status in fixture mode.",
          }));
        } else {
          setShop(outcome.shop);
        }
        return;
      }

      const result = await patchSellerOrder(shop.menu.slug, orderId, {
        paymentStatus,
      });

      if (result.kind === "ok") {
        replaceOrderInState(result.data);
      } else if (result.kind === "unauthenticated") {
        setMode("unauthenticated");
      } else if (result.kind === "conflict") {
        setOrderErrors((previous) => ({ ...previous, [orderId]: result.message }));
        setConflict({
          title: "Order conflict",
          message: result.message,
          source: "order",
          orderId,
        });
      } else if (result.kind === "fixture_fallback") {
        setOrderErrors((previous) => ({
          ...previous,
          [orderId]:
            "Live order endpoint is not configured yet. Refresh to use fixture mode.",
        }));
      } else if (result.kind === "no_shop") {
        setMode("no_shop");
      } else {
        setOrderErrors((previous) => ({ ...previous, [orderId]: result.message }));
      }
    } finally {
      setBusyOrderIds((previous) => ({ ...previous, [orderId]: undefined }));
      endMutation();
    }
  }

  if (mode === "loading") {
    return (
      <main className="mx-auto w-full max-w-xl px-4 py-6 sm:px-6">
        <div
          className="space-y-4 rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-6 shadow-[0_14px_38px_-18px_rgba(48,24,15,0.22)]"
          aria-busy="true"
        >
          <div className="h-3.5 w-32 animate-pulse rounded-full bg-[#E8D5B9]" />
          <div className="h-8 w-52 animate-pulse rounded-xl bg-[#E8D5B9]/70" />
          <div className="grid grid-cols-2 gap-2.5 pt-2">
            <div className="h-12 animate-pulse rounded-2xl bg-[#E8D5B9]/60" />
            <div className="h-12 animate-pulse rounded-2xl bg-[#E8D5B9]/60" />
          </div>
          <div className="h-36 animate-pulse rounded-2xl bg-[#FFF6E9]" />
        </div>
      </main>
    );
  }

  if (mode === "unauthenticated") {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-md items-center px-4 py-10">
        <section className="w-full rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-7 shadow-[0_18px_48px_-20px_rgba(48,24,15,0.24)]">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C58B45]">
            DukaanLive · Seller Console
          </p>
          <h1 className="mt-2.5 font-serif text-2xl font-semibold tracking-tight text-[#30180F]">
            Sign in required
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#68412D]">
            Sign in with your shop owner account to review daily menu updates
            and manage incoming neighbour orders.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/seller/sign-in"
              className="inline-flex min-h-12 items-center justify-center rounded-2xl bg-[#30180F] px-6 py-3 text-sm font-semibold text-[#FFF6E9] no-underline shadow-sm transition-colors hover:bg-[#68412D]"
            >
              Go to seller sign in
            </Link>
          </div>
        </section>
      </main>
    );
  }

  if (mode === "no_shop") {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-md items-center px-4 py-10">
        <section className="w-full rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-7 shadow-[0_18px_48px_-20px_rgba(48,24,15,0.24)]">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C58B45]">
            DukaanLive · Seller Console
          </p>
          <h1 className="mt-2.5 font-serif text-2xl font-semibold tracking-tight text-[#30180F]">
            Set up your shop
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#68412D]">
            This account is signed in but does not have a shop yet. Add your
            business name, shop link and WhatsApp number to start selling.
          </p>
          <Link
            href="/seller/setup"
            className="mt-6 inline-flex min-h-12 items-center justify-center rounded-2xl bg-[#30180F] px-6 py-3 text-sm font-semibold text-[#FFF6E9] no-underline shadow-sm transition-colors hover:bg-[#68412D]"
          >
            Set up my shop
          </Link>
        </section>
      </main>
    );
  }

  if (mode === "error" || !shop) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-md items-center px-4 py-10">
        <section className="w-full rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-7 shadow-[0_18px_48px_-20px_rgba(48,24,15,0.24)]">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C58B45]">
            DukaanLive · Seller Console
          </p>
          <h1 className="mt-2.5 font-serif text-2xl font-semibold tracking-tight text-[#30180F]">
            Could not load dashboard
          </h1>
          <p
            role="alert"
            className="mt-3 rounded-2xl border border-[#C47756]/40 bg-[#C47756]/12 px-4 py-3 text-sm font-medium text-[#30180F]"
          >
            {loadError ?? "An unexpected error occurred."}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void loadShop()}
              className="min-h-12 rounded-2xl bg-[#30180F] px-5 py-2.5 text-sm font-semibold text-[#FFF6E9] transition-colors hover:bg-[#68412D]"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={handleEnterFixturePreview}
              className="min-h-12 rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] px-5 py-2.5 text-sm font-semibold text-[#68412D] transition-colors hover:bg-[#E8D5B9]/40"
            >
              Preview with fixtures
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-xl px-4 pb-16 pt-4 sm:px-6 sm:pt-7">
      <header className="overflow-hidden rounded-3xl border border-[#68412D]/20 bg-[#30180F] text-[#FFF6E9] shadow-[0_20px_48px_-20px_rgba(48,24,15,0.48)]">
        <div className="px-5 pb-5 pt-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className={`inline-block h-2 w-2 rounded-full ${
                    isShopOpen ? "bg-emerald-400" : "bg-[#C47756]"
                  }`}
                  aria-hidden="true"
                />
                <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#C58B45]">
                  DukaanLive Seller
                </p>
              </div>
              <h1 className="mt-1.5 truncate font-serif text-2xl font-semibold tracking-tight text-[#FFF6E9]">
                {shop.menu.name}
              </h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#E8D5B9]">
                <span className="font-mono text-[11px] opacity-90">
                  /s/{shop.menu.slug}
                </span>
                <span aria-hidden="true" className="text-[#C58B45]">
                  •
                </span>
                <span className="rounded-full border border-[#C58B45]/40 bg-[#68412D]/50 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#FFF6E9]">
                  Rev {shop.menu.revision}
                </span>
                {effectiveSettings.upiId ? (
                  <span className="rounded-full border border-[#E8D5B9]/25 bg-[#68412D]/40 px-2 py-0.5 text-[10px] font-medium text-[#E8D5B9]">
                    UPI Ready
                  </span>
                ) : null}
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={savingSettings}
                aria-pressed={isShopOpen}
                onClick={() => void handleSaveSettings({ isOpen: !isShopOpen })}
                className={`min-h-9 rounded-xl border px-3 py-1 text-xs font-semibold transition-colors disabled:opacity-50 ${
                  isShopOpen
                    ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-100 hover:bg-emerald-500/30"
                    : "border-[#C47756] bg-[#C47756]/30 text-[#FFF6E9] hover:bg-[#C47756]/45"
                }`}
              >
                {isShopOpen ? "Shop Open" : "Shop Paused"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSettingsError(null);
                  setSettingsOpen(true);
                }}
                className="min-h-9 rounded-xl border border-[#E8D5B9]/25 bg-[#68412D]/60 px-3 py-1 text-xs font-semibold text-[#FFF6E9] transition-colors hover:bg-[#68412D]"
              >
                Settings
              </button>
              <button
                type="button"
                aria-pressed={soundAlertsEnabled}
                onClick={handleToggleSoundAlerts}
                title="Play a gentle chime when new pending orders arrive"
                className={`min-h-9 rounded-xl border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  soundAlertsEnabled
                    ? "border-[#C58B45] bg-[#C58B45]/25 text-[#FFF6E9]"
                    : "border-[#E8D5B9]/20 bg-transparent text-[#E8D5B9]/80 hover:text-[#FFF6E9]"
                }`}
              >
                {soundAlertsEnabled ? "Chime: On" : "Chime: Muted"}
              </button>
              <button
                type="button"
                onClick={() =>
                  mode === "fixture"
                    ? refreshFixtureInPlace()
                    : activeTab === "orders"
                      ? void refreshOrdersManually()
                      : void loadShop({ isRefresh: true })
                }
                disabled={refreshing}
                className="min-h-9 rounded-xl border border-[#E8D5B9]/25 bg-[#68412D]/60 px-3 py-1 text-xs font-semibold text-[#FFF6E9] transition-colors hover:bg-[#68412D] active:scale-[0.98] disabled:opacity-50"
              >
                {refreshing ? "Syncing…" : "Refresh"}
              </button>
              <form action={signOutAction}>
                <button
                  type="submit"
                  className="min-h-9 rounded-xl border border-[#E8D5B9]/20 bg-transparent px-2.5 py-1 text-xs font-medium text-[#E8D5B9] transition-colors hover:border-[#E8D5B9]/40 hover:text-[#FFF6E9]"
                >
                  Sign out
                </button>
              </form>
            </div>
          </div>

          {!isShopOpen && effectiveSettings.pausedReason ? (
            <p className="mt-3 rounded-2xl border border-[#C47756]/50 bg-[#C47756]/25 px-3.5 py-2 text-xs text-[#FFF6E9]">
              <strong>Paused note:</strong> {effectiveSettings.pausedReason}
            </p>
          ) : null}

          <div className="mt-5 grid grid-cols-3 gap-2 rounded-2xl border border-[#E8D5B9]/15 bg-[#68412D]/35 p-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E8D5B9]/80">
                Available
              </p>
              <p className="mt-0.5 text-base font-semibold tabular-nums text-[#FFF6E9]">
                {activeDishCount}/{activeTotalDishCount}
              </p>
            </div>
            <div className="border-x border-[#E8D5B9]/15 px-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E8D5B9]/80">
                Pending
              </p>
              <p className="mt-0.5 text-base font-semibold tabular-nums text-[#C58B45]">
                {pendingOrderCount}
              </p>
            </div>
            <div className="pl-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E8D5B9]/80">
                Orders
              </p>
              <p className="mt-0.5 text-base font-semibold tabular-nums text-[#FFF6E9]">
                {shop.orders.length}
              </p>
            </div>
          </div>
        </div>

        {mode === "fixture" ? (
          <div className="border-t border-[#E8D5B9]/15 bg-[#68412D]/60 px-5 py-2.5 text-xs text-[#E8D5B9]">
            <span className="font-semibold text-[#C58B45]">Fixture mode:</span>{" "}
            Backend endpoints or credentials are not connected yet. Edits stay
            in this browser session.
          </div>
        ) : null}
      </header>

      <StorefrontShareCard
        slug={shop.menu.slug}
        name={shop.menu.name}
        orderHours={effectiveSettings.orderHours || shop.menu.orderHours}
      />

      {loadError ? (
        <p
          role="alert"
          className="mt-3 rounded-2xl border border-[#C47756]/50 bg-[#C47756]/15 px-4 py-3 text-xs font-medium text-[#30180F]"
        >
          {loadError}
        </p>
      ) : null}

      <nav
        aria-label="Dashboard sections"
        className="mt-4 flex gap-1.5 overflow-x-auto rounded-2xl border border-[#E8D5B9] bg-[#E8D5B9]/55 p-1.5 shadow-xs sm:grid sm:grid-cols-5"
      >
        <button
          type="button"
          aria-current={activeTab === "menu" ? "page" : undefined}
          onClick={() => setActiveTab("menu")}
          className={`flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all sm:text-sm ${
            activeTab === "menu"
              ? "bg-[#FFFDF9] text-[#30180F] shadow-sm ring-1 ring-[#30180F]/8"
              : "text-[#68412D] hover:text-[#30180F]"
          }`}
        >
          <span>Menu</span>
          {evaluation.changedItems.length > 0 ? (
            <span className="rounded-full bg-[#C58B45] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#30180F]">
              {evaluation.changedItems.length}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          aria-current={activeTab === "orders" ? "page" : undefined}
          onClick={() => setActiveTab("orders")}
          className={`flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all sm:text-sm ${
            activeTab === "orders"
              ? "bg-[#FFFDF9] text-[#30180F] shadow-sm ring-1 ring-[#30180F]/8"
              : "text-[#68412D] hover:text-[#30180F]"
          }`}
        >
          <span>Orders</span>
          {pendingOrderCount > 0 ? (
            <span className="rounded-full bg-[#C47756] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#FFF6E9]">
              {pendingOrderCount}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          aria-current={activeTab === "insights" ? "page" : undefined}
          onClick={() => setActiveTab("insights")}
          className={`flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all sm:text-sm ${
            activeTab === "insights"
              ? "bg-[#FFFDF9] text-[#30180F] shadow-sm ring-1 ring-[#30180F]/8"
              : "text-[#68412D] hover:text-[#30180F]"
          }`}
        >
          <span>Insights</span>
          {intelligence ? (
            <span className="rounded-full bg-[#30180F] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#FFF6E9]">
              {intelligence.healthScore.overallScore}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          aria-current={activeTab === "customers" ? "page" : undefined}
          onClick={() => setActiveTab("customers")}
          className={`flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all sm:text-sm ${
            activeTab === "customers"
              ? "bg-[#FFFDF9] text-[#30180F] shadow-sm ring-1 ring-[#30180F]/8"
              : "text-[#68412D] hover:text-[#30180F]"
          }`}
        >
          <span>Customers</span>
          {intelligence && intelligence.demand.openRequests > 0 ? (
            <span className="rounded-full bg-[#C58B45] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#30180F]">
              {intelligence.demand.openRequests}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          aria-current={activeTab === "supply" ? "page" : undefined}
          onClick={() => setActiveTab("supply")}
          className={`flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all sm:text-sm ${
            activeTab === "supply"
              ? "bg-[#FFFDF9] text-[#30180F] shadow-sm ring-1 ring-[#30180F]/8"
              : "text-[#68412D] hover:text-[#30180F]"
          }`}
        >
          <span>Costs &amp; Supply</span>
        </button>
      </nav>

      <div className="mt-5">
        {activeTab === "menu" ? (
          <MenuReviewPanel
            menu={shop.menu}
            templates={shop.templates ?? []}
            drafts={drafts}
            orderIds={orderIds}
            evaluation={evaluation}
            isFixtureMode={mode === "fixture"}
            publishing={publishing}
            refreshing={refreshing}
            proposalNotice={proposalNotice}
            publishSuccess={publishSuccess}
            publishError={publishError}
            conflict={conflict?.source === "menu" ? conflict : null}
            onProposal={handleProposal}
            onUpdateItemDraft={handleUpdateItemDraft}
            onReorderItems={handleReorderItems}
            onResetItemDraft={handleResetItemDraft}
            onDiscardAllDrafts={handleDiscardAllDrafts}
            onPublish={() => void handlePublish()}
            onRefresh={() => void loadShop({ isRefresh: true })}
            onProductAdded={handleProductAdded}
            onTemplatesChange={handleTemplatesChange}
          />
        ) : activeTab === "orders" ? (
          <OrdersPanel
            shopSlug={shop.menu.slug}
            orders={shop.orders}
            busyOrderIds={busyOrderIds}
            orderErrors={orderErrors}
            conflict={conflict?.source === "order" ? conflict : null}
            refreshing={refreshing}
            onOrderAction={(orderId, action) =>
              void handleOrderAction(orderId, action)
            }
            onPaymentChange={(orderId, paymentStatus) =>
              void handlePaymentChange(orderId, paymentStatus)
            }
            onRefresh={() =>
              mode === "fixture"
                ? refreshFixtureInPlace()
                : void loadShop({ isRefresh: true })
            }
            onRefreshOrders={() =>
              mode === "fixture"
                ? refreshFixtureInPlace()
                : void refreshOrdersManually()
            }
          />
        ) : activeTab === "insights" ? (
          <InsightsPanel
            intelligence={intelligence}
            loading={biLoading}
            error={biError}
            generatingCoach={generatingCoach}
            savingMargin={biBusy}
            onRefreshIntelligence={() => void loadIntelligence()}
            onGenerateCoach={() => void handleGenerateCoach()}
            onUpdateMinMarginBps={(bps) =>
              handleUpdateBiSettings({ minProfitMarginBps: bps })
            }
            onApplyDiscountDraft={handleApplyDiscountDraft}
            onNavigateTab={(tab) => setActiveTab(tab)}
          />
        ) : activeTab === "customers" ? (
          <CustomersGrowthPanel
            intelligence={intelligence}
            loading={biLoading}
            error={biError}
            busyAction={biBusy}
            onUpdateBiSettings={handleUpdateBiSettings}
            onCreateLoyaltyReward={handleCreateLoyaltyReward}
            onToggleLoyaltyReward={handleToggleLoyaltyReward}
            onUpdateDemandStatus={handleUpdateDemandStatus}
            onAddMissingItemShortcut={() => setActiveTab("menu")}
            onRefreshIntelligence={() => void loadIntelligence()}
          />
        ) : (
          <CostsSuppliersPanel
            items={shop.menu.items}
            intelligence={intelligence}
            loading={biLoading}
            error={biError}
            busyAction={biBusy}
            onCreateExpense={handleCreateExpense}
            onDeleteExpense={handleDeleteExpense}
            onCreateSupplier={handleCreateSupplier}
            onRecordSupplierPrice={handleRecordSupplierPrice}
            onRefreshIntelligence={() => void loadIntelligence()}
          />
        )}
      </div>

      {settingsOpen ? (
        <ShopSettingsPanel
          shopSlug={shop.menu.slug}
          settings={effectiveSettings}
          saving={savingSettings}
          error={settingsError}
          onSave={handleSaveSettings}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}
    </main>
  );
}
