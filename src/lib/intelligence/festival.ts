import { isAcceptedOrderStatus } from "@/lib/orderStatus";
import type {
  FestivalDemandSuggestion,
  FestivalDemandSummary,
  FestivalEvent,
  SellerOrder,
  ShopItem,
} from "@/lib/contracts";

const MS_PER_DAY = 86_400_000;
const MIN_ORDERS_FOR_FORECAST = 10;
const MIN_SPAN_DAYS_FOR_FORECAST = 14;

type StaticFestival = {
  id: string;
  name: string;
  date: string;
  categoryFocus: string[];
  prepGuidance: string;
};

const FESTIVAL_CALENDAR: readonly StaticFestival[] = [
  {
    id: "christmas-2026",
    name: "Christmas",
    date: "2026-12-25",
    categoryFocus: ["Bakery", "Sweets", "Beverages", "Snacks"],
    prepGuidance: "Prepare giftable snack/sweet boxes and pre-order pickup slots.",
  },
  {
    id: "new-year-2027",
    name: "New Year's Eve & Day",
    date: "2026-12-31",
    categoryFocus: ["Snacks", "Beverages", "Sweets", "Rice & Mains"],
    prepGuidance: "Stock party snacks, cold beverages, and family dinner combos.",
  },
  {
    id: "pongal-sankranti-2027",
    name: "Pongal / Makar Sankranti",
    date: "2027-01-14",
    categoryFocus: ["Tiffin", "Sweets", "Rice & Mains"],
    prepGuidance: "Prepare traditional festive sweets, pongal combos, and morning tiffins.",
  },
  {
    id: "republic-day-2027",
    name: "Republic Day Long Weekend",
    date: "2027-01-26",
    categoryFocus: ["Snacks", "Tiffin", "Beverages"],
    prepGuidance: "Expect higher apartment morning breakfast & evening tea-time demand.",
  },
  {
    id: "maha-shivaratri-2027",
    name: "Maha Shivaratri",
    date: "2027-03-06",
    categoryFocus: ["Tiffin", "Sweets", "Beverages"],
    prepGuidance: "Highlight light fasting-friendly snacks, fruits, and sattvic specials.",
  },
  {
    id: "holi-2027",
    name: "Holi",
    date: "2027-03-22",
    categoryFocus: ["Sweets", "Beverages", "Snacks"],
    prepGuidance: "Stock festive sweets, savory snacks, and chilled drinks.",
  },
  {
    id: "eid-ul-fitr-2027",
    name: "Eid-ul-Fitr",
    date: "2027-03-10",
    categoryFocus: ["Sweets", "Rice & Mains", "Beverages"],
    prepGuidance: "Prepare biryani/mains family packs and festive desserts with pickup slots.",
  },
  {
    id: "ugadi-gudi-padwa-2027",
    name: "Ugadi / Gudi Padwa",
    date: "2027-04-07",
    categoryFocus: ["Sweets", "Rice & Mains", "Tiffin"],
    prepGuidance: "Offer festive meal combos and traditional sweets.",
  },
  {
    id: "independence-day-2027",
    name: "Independence Day",
    date: "2027-08-15",
    categoryFocus: ["Snacks", "Sweets", "Tiffin"],
    prepGuidance: "Plan morning society event pre-orders and snack platters.",
  },
  {
    id: "raksha-bandhan-2027",
    name: "Raksha Bandhan",
    date: "2027-08-17",
    categoryFocus: ["Sweets", "Bakery", "Snacks"],
    prepGuidance: "Prepare pre-packed sweet boxes and gift hampers.",
  },
  {
    id: "ganesh-chaturthi-2027",
    name: "Ganesh Chaturthi",
    date: "2027-09-04",
    categoryFocus: ["Sweets", "Tiffin", "Snacks"],
    prepGuidance: "Stock festive modak/sweets and traditional prasadam items.",
  },
  {
    id: "diwali-2027",
    name: "Diwali",
    date: "2027-10-29",
    categoryFocus: ["Sweets", "Snacks", "Bakery"],
    prepGuidance: "Set up advance bulk orders for sweets, dry snacks, and gift packs.",
  },
];

const IST_OFFSET_MS = 19_800_000; // Asia/Kolkata (UTC+05:30)

function getUpcomingFestivals(now: Date): FestivalEvent[] {
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  const todayIst = new Date(
    Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate()),
  );

  const upcoming = FESTIVAL_CALENDAR.map((entry) => {
    const eventMs = Date.parse(`${entry.date}T00:00:00.000Z`);
    const daysAway = Math.ceil((eventMs - todayIst.getTime()) / MS_PER_DAY);
    return {
      ...entry,
      daysAway,
    };
  })
    .filter((entry) => entry.daysAway >= 0 && entry.daysAway <= 120)
    .sort((a, b) => a.daysAway - b.daysAway);

  if (upcoming.length > 0) return upcoming.slice(0, 4);

  // Fallback: always show the next upcoming weekend rush (deterministic calendar).
  const dayOfWeek = todayIst.getUTCDay();
  const daysToSaturday = (6 - dayOfWeek + 7) % 7;
  const saturday = new Date(todayIst.getTime() + daysToSaturday * MS_PER_DAY);
  return [
    {
      id: "weekend-rush",
      name: "Weekend Neighbourhood Rush",
      date: saturday.toISOString().slice(0, 10),
      daysAway: daysToSaturday,
      categoryFocus: ["Tiffin", "Snacks", "Rice & Mains"],
      prepGuidance: "Plan weekend morning & evening peak batch quantities.",
    },
  ];
}

/**
 * Combines a festival/occasion calendar with real historical confirmed orders.
 * Never fabricates AI stock numbers when historical order volume or span is
 * insufficient.
 */
export function computeFestivalDemand(
  items: ShopItem[],
  orders: SellerOrder[],
  now: Date = new Date(),
): FestivalDemandSummary {
  const upcomingFestivals = getUpcomingFestivals(now);
  const nowMs = now.getTime();
  const confirmed = orders.filter((order) => {
    if (!isAcceptedOrderStatus(order.status)) return false;
    const ts = Date.parse(order.createdAt);
    return Number.isFinite(ts) && ts <= nowMs;
  });

  const timestamps = confirmed.map((order) => Date.parse(order.createdAt));

  const minTs = timestamps.length > 0 ? Math.min(...timestamps) : nowMs;
  const historySpanDays =
    timestamps.length >= 2
      ? Math.max(1, Math.ceil((nowMs - minTs) / MS_PER_DAY))
      : 0;

  const hasSufficientHistory =
    confirmed.length >= MIN_ORDERS_FOR_FORECAST &&
    historySpanDays >= MIN_SPAN_DAYS_FOR_FORECAST;

  const unitsByItem = new Map<string, number>();
  for (const order of confirmed) {
    for (const line of order.lines) {
      unitsByItem.set(
        line.itemId,
        (unitsByItem.get(line.itemId) ?? 0) + line.quantity,
      );
    }
  }

  const effectiveDays = Math.max(1, historySpanDays);
  const nextFestival = upcomingFestivals[0];
  const focusSet = new Set(
    (nextFestival?.categoryFocus ?? []).map((cat) => cat.toLowerCase()),
  );

  const suggestions: FestivalDemandSuggestion[] = items
    .filter((item) => !item.archived)
    .map((item): FestivalDemandSuggestion => {
      const totalUnits = unitsByItem.get(item.id) ?? 0;
      const rawDailyAvg = totalUnits / effectiveDays;
      const historicalAvgDailyUnits = Number(rawDailyAvg.toFixed(2));
      const isFocusCategory =
        Boolean(item.category) &&
        focusSet.has((item.category ?? "").trim().toLowerCase());

      if (!hasSufficientHistory) {
        return {
          itemId: item.id,
          name: item.name,
          currentStock: item.stock,
          historicalAvgDailyUnits,
          recommendedStockQty: null,
          additionalUnitsNeeded: null,
          predictionStatus: "insufficient_historical_data",
          rationale: isFocusCategory
            ? `Matches upcoming ${nextFestival?.name ?? "occasion"} category (${item.category}). Quantity forecast paused until ≥${MIN_ORDERS_FOR_FORECAST} confirmed orders over ≥${MIN_SPAN_DAYS_FOR_FORECAST} days are recorded.`
            : `Insufficient order history (${confirmed.length}/${MIN_ORDERS_FOR_FORECAST} orders, ${historySpanDays}/${MIN_SPAN_DAYS_FOR_FORECAST} days) for reliable stock quantity recommendations.`,
        };
      }

      // Data-backed 3-day occasion prep buffer using observed daily velocity
      // (+35% buffer for matching festival categories, +15% baseline buffer).
      const uplift = isFocusCategory ? 1.35 : 1.15;
      const recommendedStockQty = Math.ceil(rawDailyAvg * 3 * uplift);
      const additionalUnitsNeeded = Math.max(
        0,
        recommendedStockQty - item.stock,
      );

      return {
        itemId: item.id,
        name: item.name,
        currentStock: item.stock,
        historicalAvgDailyUnits,
        recommendedStockQty,
        additionalUnitsNeeded,
        predictionStatus: "data_backed",
        rationale: `Based on ${totalUnits} sold over ${historySpanDays} days (${historicalAvgDailyUnits}/day) with a ${isFocusCategory ? "35% festival-category" : "15% baseline"} 3-day prep buffer.`,
      };
    })
    .sort((a, b) => {
      const addA = a.additionalUnitsNeeded ?? -1;
      const addB = b.additionalUnitsNeeded ?? -1;
      if (addB !== addA) return addB - addA;
      return b.historicalAvgDailyUnits - a.historicalAvgDailyUnits;
    });

  const historyNotice = hasSufficientHistory
    ? `Calculated from ${confirmed.length} confirmed orders spanning ${historySpanDays} days.`
    : `Insufficient historical data (${confirmed.length} confirmed orders across ${historySpanDays} days). At least ${MIN_ORDERS_FOR_FORECAST} confirmed orders spanning ${MIN_SPAN_DAYS_FOR_FORECAST} days are required before generating stock quantity forecasts.`;

  return {
    hasSufficientHistory,
    confirmedOrdersAnalyzed: confirmed.length,
    historySpanDays,
    historyNotice,
    upcomingFestivals,
    suggestions,
  };
}
