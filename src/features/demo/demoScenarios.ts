import type {
  BatchProductDraftItem,
  SellerOrder,
  ShopMenu,
  ShopSettings,
} from "@/lib/contracts";
import {
  FIXTURE_BATCH_PRODUCT_DRAFT,
  FIXTURE_SHOP_PHONE,
} from "@/lib/fixtures";

export type DemoScenarioId =
  | "meenas-tiffin"
  | "asha-home-bakery"
  | "raju-kirana";

export type DemoVoiceExample = {
  badge: string;
  lang: string;
  text: string;
};

export type DemoScenario = {
  id: DemoScenarioId;
  label: string;
  tagline: string;
  pickupSlots: readonly string[];
  menu: ShopMenu;
  settings: ShopSettings;
  orders: SellerOrder[];
  photoDraftSamples: BatchProductDraftItem[];
  voiceExamples: readonly DemoVoiceExample[];
};

const SCENARIOS: Record<DemoScenarioId, DemoScenario> = {
  "meenas-tiffin": {
    id: "meenas-tiffin",
    label: "Meena's Tiffin",
    tagline: "Homestyle South Indian tiffin · Block A–D",
    pickupSlots: ["In 15 mins", "8:30 AM – 9:00 AM", "6:30 PM – 7:00 PM"],
    menu: {
      slug: "meenas-tiffin",
      name: "Meena's Tiffin",
      revision: 3,
      isOpen: true,
      pausedReason: "",
      orderHours: "7:30 AM – 10:30 AM, 5:30 PM – 8:30 PM",
      categories: ["Rice & Mains", "Tiffin", "Beverages"],
      items: [
        {
          id: "lemon-rice",
          name: "Lemon Rice",
          description: "Tangy lemon rice with roasted peanuts and curry leaves.",
          pricePaise: 6000,
          stock: 8,
          soldOut: false,
          category: "Rice & Mains",
          dietary: "veg",
        },
        {
          id: "dosa",
          name: "Dosa",
          description: "Crisp golden dosa served with coconut chutney.",
          pricePaise: 5000,
          stock: 6,
          soldOut: false,
          category: "Tiffin",
          dietary: "veg",
        },
        {
          id: "idli",
          name: "Idli (3 pcs)",
          description: "Steamed soft idlis with hot lentil sambar.",
          pricePaise: 4500,
          stock: 12,
          soldOut: false,
          category: "Tiffin",
          dietary: "veg",
        },
        {
          id: "egg-podimas-bowl",
          name: "Egg Podimas Bowl",
          description: "Pepper-spiced scrambled egg with curry leaf tempering.",
          pricePaise: 8000,
          stock: 5,
          soldOut: false,
          category: "Rice & Mains",
          dietary: "egg",
        },
      ],
    },
    settings: {
      name: "Meena's Tiffin",
      phone: FIXTURE_SHOP_PHONE,
      upiId: "meena.tiffin@okaxis",
      isOpen: true,
      pausedReason: "",
      orderHours: "7:30 AM – 10:30 AM, 5:30 PM – 8:30 PM",
    },
    orders: [
      {
        orderId: "11111111-1111-4111-8111-111111111111",
        totalPaise: 17000,
        lines: [
          { itemId: "lemon-rice", name: "Lemon Rice", quantity: 2, unitPricePaise: 6000 },
          { itemId: "dosa", name: "Dosa", quantity: 1, unitPricePaise: 5000 },
        ],
        status: "pending",
        paymentMethod: "cod",
        paymentStatus: "unpaid",
        buyerName: "Aarti Sharma",
        flatNumber: "B-402",
        fulfillmentType: "delivery",
        buyerNote: "Extra coconut chutney please",
        createdAt: "2026-02-10T05:30:00.000Z",
      },
      {
        orderId: "22222222-2222-4222-8222-222222222222",
        totalPaise: 11000,
        lines: [
          { itemId: "lemon-rice", name: "Lemon Rice", quantity: 1, unitPricePaise: 6000 },
          { itemId: "dosa", name: "Dosa", quantity: 1, unitPricePaise: 5000 },
        ],
        status: "confirmed",
        paymentMethod: "upi",
        paymentStatus: "paid",
        buyerName: "Rahul Verma",
        flatNumber: "A-101",
        fulfillmentType: "delivery",
        createdAt: "2026-02-10T04:15:00.000Z",
      },
    ],
    photoDraftSamples: [
      ...FIXTURE_BATCH_PRODUCT_DRAFT,
      {
        name: "Medu Vada (2 pcs)",
        description: "Crisp urad dal vadas with ginger-coconut chutney.",
        pricePaise: 5000,
        stock: 10,
        category: "Tiffin",
        dietary: "veg",
      },
    ],
    voiceExamples: [
      { badge: "EN", lang: "en-IN", text: "Lemon rice is now 65 rupees" },
      { badge: "HI", lang: "hi-IN", text: "Aaj dosa 70 rupaye aur 12 plate" },
      { badge: "EN", lang: "en-IN", text: "Idli sold out" },
      { badge: "TA", lang: "ta-IN", text: "Dosa 60 roopai, lemon rice 5 left" },
    ],
  },

  "asha-home-bakery": {
    id: "asha-home-bakery",
    label: "Asha Home Bakery",
    tagline: "Small-batch sourdough, tea cakes & puffs · Fresh at 4 PM",
    pickupSlots: ["4:30 PM – 5:00 PM", "5:30 PM – 6:00 PM", "7:00 PM – 7:30 PM"],
    menu: {
      slug: "asha-home-bakery",
      name: "Asha Home Bakery",
      revision: 5,
      isOpen: true,
      pausedReason: "",
      orderHours: "3:30 PM – 8:00 PM (Pre-orders open)",
      categories: ["Cakes & Bakes", "Savouries", "Breads"],
      items: [
        {
          id: "veg-puff",
          name: "Flaky Veg Puff (2 pcs)",
          description: "Warm spiced potato-pea filling in butter pastry.",
          pricePaise: 6000,
          stock: 10,
          soldOut: false,
          category: "Savouries",
          dietary: "veg",
        },
        {
          id: "fudge-brownie",
          name: "Dark Chocolate Brownie",
          description: "Rich 70% cocoa walnut brownie baked with farm eggs.",
          pricePaise: 9500,
          stock: 7,
          soldOut: false,
          category: "Cakes & Bakes",
          dietary: "egg",
        },
        {
          id: "chicken-tikka-croissant",
          name: "Chicken Tikka Croissant",
          description: "Smoky roasted chicken folded into flaky butter croissant.",
          pricePaise: 14000,
          stock: 4,
          soldOut: false,
          category: "Savouries",
          dietary: "non_veg",
        },
        {
          id: "millet-sourdough",
          name: "Ragi & Seed Sourdough",
          description: "Slow-fermented 450g country loaf with toasted sesame.",
          pricePaise: 18000,
          stock: 5,
          soldOut: false,
          category: "Breads",
          dietary: "veg",
        },
      ],
    },
    settings: {
      name: "Asha Home Bakery",
      phone: FIXTURE_SHOP_PHONE,
      upiId: "asha.bakes@okhdfcbank",
      isOpen: true,
      pausedReason: "",
      orderHours: "3:30 PM – 8:00 PM (Pre-orders open)",
    },
    orders: [
      {
        orderId: "aaaa1111-1111-4111-8111-111111111111",
        totalPaise: 23500,
        lines: [
          { itemId: "fudge-brownie", name: "Dark Chocolate Brownie", quantity: 1, unitPricePaise: 9500 },
          { itemId: "chicken-tikka-croissant", name: "Chicken Tikka Croissant", quantity: 1, unitPricePaise: 14000 },
        ],
        status: "pending",
        paymentMethod: "upi",
        paymentStatus: "unpaid",
        buyerName: "Rohan Mehta",
        flatNumber: "Pickup",
        fulfillmentType: "pickup",
        pickupSlot: "5:30 PM – 6:00 PM",
        buyerNote: "Please pack brownie separately",
        createdAt: "2026-02-10T10:20:00.000Z",
      },
      {
        orderId: "aaaa2222-2222-4222-8222-222222222222",
        totalPaise: 18000,
        lines: [
          { itemId: "millet-sourdough", name: "Ragi & Seed Sourdough", quantity: 1, unitPricePaise: 18000 },
        ],
        status: "confirmed",
        paymentMethod: "upi",
        paymentStatus: "paid",
        buyerName: "Neha Kulkarni",
        flatNumber: "C-704",
        fulfillmentType: "delivery",
        createdAt: "2026-02-10T09:45:00.000Z",
      },
    ],
    photoDraftSamples: [
      {
        name: "Eggless Banana Walnut Loaf",
        description: "Moist whole-wheat tea cake loaf (300g).",
        pricePaise: 16000,
        stock: 6,
        category: "Cakes & Bakes",
        dietary: "veg",
      },
      {
        name: "Garlic Herb Focaccia",
        description: "Olive oil rosemary focaccia slab with sea salt.",
        pricePaise: 13000,
        stock: 5,
        category: "Breads",
        dietary: "veg",
      },
      {
        name: "Cinnamon Roll (Box of 2)",
        description: "Warm brioche rolls with cream cheese glaze.",
        pricePaise: 12000,
        stock: 8,
        category: "Cakes & Bakes",
        dietary: "egg",
      },
    ],
    voiceExamples: [
      { badge: "EN", lang: "en-IN", text: "Veg puff is now 55 rupees" },
      { badge: "HI", lang: "hi-IN", text: "Brownie 110 rupaye aur 9 stock" },
      { badge: "EN", lang: "en-IN", text: "Croissant sold out" },
      { badge: "MR", lang: "mr-IN", text: "Sourdough 170 rupees, 3 left" },
    ],
  },

  "raju-kirana": {
    id: "raju-kirana",
    label: "Raju Kirana",
    tagline: "Daily dairy, staples & fresh batter · Same-hour gate delivery",
    pickupSlots: ["In 10 mins", "11:00 AM – 12:00 PM", "6:00 PM – 7:00 PM"],
    menu: {
      slug: "raju-kirana",
      name: "Raju Kirana",
      revision: 8,
      isOpen: true,
      pausedReason: "",
      orderHours: "7:00 AM – 9:30 PM",
      categories: ["Dairy & Batter", "Staples", "Snacks & Tea"],
      items: [
        {
          id: "farm-milk-1l",
          name: "A2 Buffalo Milk (1L)",
          description: "Fresh chilled morning pouch, delivered in insulated bag.",
          pricePaise: 7800,
          stock: 15,
          soldOut: false,
          category: "Dairy & Batter",
          dietary: "veg",
        },
        {
          id: "idli-dosa-batter",
          name: "Stone-Ground Batter (1kg)",
          description: "Freshly fermented rice & urad dal batter, zero soda.",
          pricePaise: 7500,
          stock: 10,
          soldOut: false,
          category: "Dairy & Batter",
          dietary: "veg",
        },
        {
          id: "chakki-atta-5kg",
          name: "Chakki Fresh Atta (5kg)",
          description: "MP Sharbati whole wheat flour, milled this week.",
          pricePaise: 24500,
          stock: 8,
          soldOut: false,
          category: "Staples",
          dietary: "veg",
        },
        {
          id: "country-eggs-6",
          name: "Free-Range Eggs (Pack of 6)",
          description: "Brown shell farm eggs, morning batch.",
          pricePaise: 6600,
          stock: 9,
          soldOut: false,
          category: "Dairy & Batter",
          dietary: "egg",
        },
      ],
    },
    settings: {
      name: "Raju Kirana",
      phone: FIXTURE_SHOP_PHONE,
      upiId: "raju.kirana@ybl",
      isOpen: true,
      pausedReason: "",
      orderHours: "7:00 AM – 9:30 PM",
    },
    orders: [
      {
        orderId: "bbbb1111-1111-4111-8111-111111111111",
        totalPaise: 15300,
        lines: [
          { itemId: "farm-milk-1l", name: "A2 Buffalo Milk (1L)", quantity: 1, unitPricePaise: 7800 },
          { itemId: "idli-dosa-batter", name: "Stone-Ground Batter (1kg)", quantity: 1, unitPricePaise: 7500 },
        ],
        status: "pending",
        paymentMethod: "cod",
        paymentStatus: "unpaid",
        buyerName: "Suresh Iyer",
        flatNumber: "D-205",
        fulfillmentType: "delivery",
        buyerNote: "Leave at security desk if no answer",
        createdAt: "2026-02-10T07:10:00.000Z",
      },
      {
        orderId: "bbbb2222-2222-4222-8222-222222222222",
        totalPaise: 24500,
        lines: [
          { itemId: "chakki-atta-5kg", name: "Chakki Fresh Atta (5kg)", quantity: 1, unitPricePaise: 24500 },
        ],
        status: "confirmed",
        paymentMethod: "upi",
        paymentStatus: "paid",
        buyerName: "Kavita Nair",
        flatNumber: "B-108",
        fulfillmentType: "delivery",
        createdAt: "2026-02-10T06:40:00.000Z",
      },
    ],
    photoDraftSamples: [
      {
        name: "Toor Dal Unpolished (1kg)",
        description: "Farm-grade arhar dal, clean and ready to cook.",
        pricePaise: 17500,
        stock: 12,
        category: "Staples",
        dietary: "veg",
      },
      {
        name: "Fresh Malai Paneer (200g)",
        description: "Soft daily-set paneer block.",
        pricePaise: 9500,
        stock: 10,
        category: "Dairy & Batter",
        dietary: "veg",
      },
      {
        name: "Assam CTC Leaf Tea (250g)",
        description: "Strong kadak chai blend.",
        pricePaise: 12500,
        stock: 14,
        category: "Snacks & Tea",
        dietary: "veg",
      },
    ],
    voiceExamples: [
      { badge: "HI", lang: "hi-IN", text: "Milk 80 rupaye aur 20 stock" },
      { badge: "EN", lang: "en-IN", text: "Atta is now 255 rupees" },
      { badge: "HI", lang: "hi-IN", text: "Batter khatam" },
      { badge: "EN", lang: "en-IN", text: "Eggs 72 rupees, 12 left" },
    ],
  },
};

export const DEMO_SCENARIOS: readonly DemoScenario[] = [
  SCENARIOS["meenas-tiffin"],
  SCENARIOS["asha-home-bakery"],
  SCENARIOS["raju-kirana"],
];

export function getDemoScenarioCopy(id: DemoScenarioId): DemoScenario {
  return structuredClone(SCENARIOS[id]);
}
