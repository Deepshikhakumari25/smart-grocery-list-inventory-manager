// Shared API types (mirrors Prisma models / service responses, camelCase)

export type Unit =
  | 'PIECE' | 'GRAM' | 'KILOGRAM' | 'MILLILITER' | 'LITER'
  | 'TABLESPOON' | 'TEASPOON' | 'PACK' | 'DOZEN' | 'BOTTLE' | 'CAN' | 'BOX' | 'BAG';

export const UNITS: Unit[] = [
  'PIECE','GRAM','KILOGRAM','MILLILITER','LITER','TABLESPOON','TEASPOON',
  'PACK','DOZEN','BOTTLE','CAN','BOX','BAG',
];

export interface InventoryItem {
  id: string;
  name: string;
  brand?: string | null;
  barcode?: string | null;
  category?: string;
  defaultUnit: Unit;
  minStockQty?: number | string | null;
  maxStockQty?: number | string | null;
  shelfLifeDays?: number | null;
  notes?: string | null;
  isArchived?: boolean;
  createdAt?: string;
  // enriched by list endpoint
  usableStock?: number;
  expiredStock?: number;
  activeLotCount?: number;
  nearestExpiryAt?: string | null;
  isLowStock?: boolean;
  lots?: InventoryLot[];
}

export interface InventoryLot {
  id: string;
  itemId: string;
  storeId?: string | null;
  quantity: number | string;
  consumedQty?: number | string;
  unit: Unit;
  unitPrice?: number | string | null;
  boughtAt?: string;
  expiryAt?: string | null;
  lotCode?: string | null;
  notes?: string | null;
  remainingQty?: number;
  isExpired?: boolean;
  store?: { id: string; name: string } | null;
}

export interface LowStockSuggestion {
  itemId: string;
  name: string;
  brand?: string | null;
  category: string;
  defaultUnit: Unit;
  minStockQty: number;
  maxStockQty: number | null;
  usableStock: number;
  expiredStock: number;
  pendingGroceryQty: number;
  recommendedRestockQty: number;
  isLowStock: boolean;
  activeLotCount: number;
  nearestExpiryAt: string | null;
}

export interface ExpiringLotInfo {
  lotId: string;
  itemId: string;
  itemName: string;
  category: string;
  remainingQty: number;
  unit: Unit;
  expiryAt: string;
  daysUntilExpiry: number;
}

export interface ExpiryBuckets {
  expired: ExpiringLotInfo[];
  within1Day: ExpiringLotInfo[];
  within3Days: ExpiringLotInfo[];
  within7Days: ExpiringLotInfo[];
}

export interface RestockForecast {
  itemId: string;
  itemName: string;
  unit: Unit;
  usableStock: number;
  pendingGroceryQty: number;
  averageDailyConsumption: number | null;
  estimatedDaysRemaining: number | null;
  expectedRestockDate: string | null;
  suggestedQuantity: number;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT_DATA';
  method: string;
  observationCount: number;
}

export interface GroceryList {
  id: string;
  name: string;
  status: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
  createdAt?: string;
  updatedAt?: string;
  entries?: GroceryEntry[];
  _count?: { entries?: number };
}

export interface GroceryEntry {
  id: string;
  groceryListId?: string;
  listId?: string;
  itemId?: string | null;
  customText?: string | null;
  category?: string | null;
  quantity: number | string;
  unit: Unit;
  checked?: boolean;
  status: 'PENDING' | 'PURCHASED' | 'CANCELLED';
  source?: string;
  neededBy?: string | null;
  notes?: string | null;
  item?: InventoryItem | null;
}

export interface Recipe {
  id: string;
  name: string;
  description?: string | null;
  servings?: number;
  prepTime?: number | null;
  instructions?: string | null;
  ingredients?: RecipeIngredient[];
}

export interface RecipeIngredient {
  id?: string;
  recipeId?: string;
  itemId?: string | null;
  quantity: number | string;
  unit: Unit;
  notes?: string | null;
  item?: InventoryItem | null;
}

export interface RecipeSuggestion {
  recipeId: string;
  name: string;
  servings?: number;
  prepTime?: number | null;
  canCook: boolean;
  matchPercentage: number;
  missingCount?: number;
  usesExpiringItems?: boolean;
  missing?: { name: string; required: number; available: number; unit: Unit }[];
}

export interface Store {
  id: string;
  name: string;
  address?: string | null;
  location?: string | null;
  aisles?: StoreAisle[];
  itemMappings?: StoreItemMapping[];
  _count?: { itemMappings?: number; priceHistory?: number; aisles?: number };
}

export interface StoreAisle {
  id: string;
  storeId?: string;
  name: string;
  sortOrder?: number;
}

export interface StoreItemMapping {
  id: string;
  storeId: string;
  itemId: string;
  aisleId?: string | null;
  storeSku?: string | null;
  notes?: string | null;
  aisle?: StoreAisle | null;
  item?: { id: string; name: string; category?: string | null };
}

export interface PriceHistoryEntry {
  id: string;
  itemId: string;
  storeId?: string | null;
  price: number | string;
  quantity?: number | string | null;
  unit?: Unit | null;
  purchasedAt?: string;
  currency?: string;
  source?: string | null;
  recordedAt?: string;
  receiptLineId?: string | null;
  item?: InventoryItem;
  store?: Store | null;
}

export interface Receipt {
  id: string;
  storeNameRaw?: string | null;
  store?: Store | null;
  receiptDate?: string | null;
  totalAmount?: number | string | null;
  currency?: string | null;
  ocrStatus?: 'PENDING' | 'PROCESSED' | 'MANUAL' | 'FAILED';
  confirmationStatus?: 'DRAFT' | 'CONFIRMED' | 'CANCELLED';
  fileName?: string | null;
  rawText?: string | null;
  lines?: ReceiptLine[];
}

export interface ReceiptLine {
  id: string;
  receiptImportId: string;
  lineNumber?: number;
  productName: string;
  rawText?: string | null;
  quantity?: number | string | null;
  unit?: Unit | null;
  unitPrice?: number | string | null;
  totalPrice?: number | string | null;
  matchedItemId?: string | null;
  matchedItem?: InventoryItem | null;
  expiryAt?: string | null;
  included?: boolean;
}

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  body?: string | null;
  readAt?: string | null;
  createdAt: string;
  data?: any;
}

export interface NotificationPreferences {
  expiryAlertsEnabled: boolean;
  expiryDaysAhead: number;
  lowStockEnabled: boolean;
  restockSuggestionsEnabled: boolean;
  dailyDigestEnabled: boolean;
  digestHourUtc: number;
}

export interface ActivityEntry {
  id: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: any;
  createdAt: string;
  actor?: { name: string } | null;
}

export interface AnalyticsOverview {
  periodDays: number;
  totalItems: number;
  activeLotsCount: number;
  lowStockItemsCount: number;
  expiredLotsCount: number;
  expiringWithin3DaysCount: number;
  expiringWithin7DaysCount: number;
  pendingGroceryEntriesCount: number;
  recipeCount: number;
  storeCount: number;
  recordedSpend: number;
  wasteRatioPercent: number;
}

export interface Paginated<T> {
  items: T[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}
