import {
  ConsumptionType,
  GroceryEntrySource,
  GroceryEntryStatus,
  GroceryListStatus,
  HouseholdRole,
  PrismaClient,
  Unit,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding Smart Grocery List & Inventory Manager database...');

  const existingAlice = await prisma.user.findUnique({
    where: { email: 'alice@example.com' },
  });

  if (existingAlice) {
    console.log('Seed data already present (alice@example.com found). Skipping.');
    return;
  }

  const passwordHash = await bcrypt.hash('Password123!', 10);

  const alice = await prisma.user.create({
    data: {
      name: 'Alice Sharma',
      email: 'alice@example.com',
      passwordHash,
    },
  });

  const bob = await prisma.user.create({
    data: {
      name: 'Bob Sharma',
      email: 'bob@example.com',
      passwordHash,
    },
  });

  const carol = await prisma.user.create({
    data: {
      name: 'Carol Verma',
      email: 'carol@example.com',
      passwordHash,
    },
  });

  const household1 = await prisma.household.create({
    data: {
      name: 'Sharma Family Kitchen',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      members: {
        create: [
          { userId: alice.id, role: HouseholdRole.OWNER },
          { userId: bob.id, role: HouseholdRole.MEMBER },
        ],
      },
    },
  });

  const household2 = await prisma.household.create({
    data: {
      name: 'Sunrise Hostel Mess',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      members: {
        create: [{ userId: carol.id, role: HouseholdRole.OWNER }],
      },
    },
  });

  await prisma.user.update({
    where: { id: alice.id },
    data: { activeHouseholdId: household1.id },
  });
  await prisma.user.update({
    where: { id: bob.id },
    data: { activeHouseholdId: household1.id },
  });
  await prisma.user.update({
    where: { id: carol.id },
    data: { activeHouseholdId: household2.id },
  });

  // Stores & Aisles
  const freshMart = await prisma.store.create({
    data: {
      householdId: household1.id,
      name: 'FreshMart Superstore',
      location: 'MG Road, Sector 14',
      aisles: {
        create: [
          { name: 'Dairy & Chilled', sortOrder: 1 },
          { name: 'Produce', sortOrder: 2 },
          { name: 'Grains & Staples', sortOrder: 3 },
          { name: 'Bakery', sortOrder: 4 },
        ],
      },
    },
    include: { aisles: true },
  });

  const greenValley = await prisma.store.create({
    data: {
      householdId: household1.id,
      name: 'GreenValley Organic',
      location: 'Park Street Corner',
      aisles: {
        create: [
          { name: 'Fresh Produce', sortOrder: 1 },
          { name: 'Chilled Dairy', sortOrder: 2 },
          { name: 'Dry Pantry', sortOrder: 3 },
        ],
      },
    },
    include: { aisles: true },
  });

  const dairyAisle = freshMart.aisles.find((a) => a.name === 'Dairy & Chilled')!;
  const produceAisle = freshMart.aisles.find((a) => a.name === 'Produce')!;
  const grainsAisle = freshMart.aisles.find((a) => a.name === 'Grains & Staples')!;
  const bakeryAisle = freshMart.aisles.find((a) => a.name === 'Bakery')!;

  // Inventory Items for Household 1
  const milk = await prisma.item.create({
    data: {
      householdId: household1.id,
      name: 'Whole Milk',
      brand: 'DairyPure',
      category: 'Dairy',
      defaultUnit: Unit.LITER,
      minStockQty: 2,
      maxStockQty: 6,
      shelfLifeDays: 7,
    },
  });

  const rice = await prisma.item.create({
    data: {
      householdId: household1.id,
      name: 'Basmati Rice',
      brand: 'Royal Harvest',
      category: 'Grains',
      defaultUnit: Unit.KILOGRAM,
      minStockQty: 2,
      maxStockQty: 10,
      shelfLifeDays: 365,
    },
  });

  const eggs = await prisma.item.create({
    data: {
      householdId: household1.id,
      name: 'Farm Eggs',
      brand: 'HappyHens',
      category: 'Dairy',
      defaultUnit: Unit.DOZEN,
      minStockQty: 1,
      maxStockQty: 3,
      shelfLifeDays: 14,
    },
  });

  const tomatoes = await prisma.item.create({
    data: {
      householdId: household1.id,
      name: 'Roma Tomatoes',
      category: 'Produce',
      defaultUnit: Unit.KILOGRAM,
      minStockQty: 1.5,
      maxStockQty: 4,
      shelfLifeDays: 5,
    },
  });

  const bread = await prisma.item.create({
    data: {
      householdId: household1.id,
      name: 'Whole Wheat Bread',
      brand: 'BakersChoice',
      category: 'Bakery',
      defaultUnit: Unit.PACK,
      minStockQty: 2,
      maxStockQty: 4,
      shelfLifeDays: 5,
    },
  });

  // Store Item Mappings
  await prisma.storeItemMapping.createMany({
    data: [
      { storeId: freshMart.id, itemId: milk.id, aisleId: dairyAisle.id },
      { storeId: freshMart.id, itemId: eggs.id, aisleId: dairyAisle.id },
      { storeId: freshMart.id, itemId: tomatoes.id, aisleId: produceAisle.id },
      { storeId: freshMart.id, itemId: rice.id, aisleId: grainsAisle.id },
      { storeId: freshMart.id, itemId: bread.id, aisleId: bakeryAisle.id },
    ],
  });

  const now = new Date();
  const daysFromNow = (days: number) =>
    new Date(now.getTime() + days * 24 * 60 * 60 * 1000);

  // Multiple lots demonstrating FEFO & expired exclusion
  const milkLotExpiringSoon = await prisma.inventoryLot.create({
    data: {
      itemId: milk.id,
      storeId: freshMart.id,
      quantity: 2,
      consumedQty: 0.5,
      unit: Unit.LITER,
      unitPrice: 68,
      boughtAt: daysFromNow(-4),
      expiryAt: daysFromNow(2),
      notes: 'Open carton - use first',
    },
  });

  await prisma.inventoryLot.create({
    data: {
      itemId: milk.id,
      storeId: freshMart.id,
      quantity: 2,
      consumedQty: 0,
      unit: Unit.LITER,
      unitPrice: 68,
      boughtAt: daysFromNow(-1),
      expiryAt: daysFromNow(6),
      notes: 'Sealed backup pack',
    },
  });

  // Expired lot (should not count as usable stock)
  await prisma.inventoryLot.create({
    data: {
      itemId: tomatoes.id,
      storeId: greenValley.id,
      quantity: 1,
      consumedQty: 0.5,
      unit: Unit.KILOGRAM,
      unitPrice: 50,
      boughtAt: daysFromNow(-8),
      expiryAt: daysFromNow(-1),
      notes: 'Expired batch awaiting disposal',
    },
  });

  // Usable tomatoes (only 0.5 kg -> below 1.5 kg minStockQty)
  await prisma.inventoryLot.create({
    data: {
      itemId: tomatoes.id,
      storeId: freshMart.id,
      quantity: 500,
      consumedQty: 0,
      unit: Unit.GRAM,
      unitPrice: 28,
      boughtAt: daysFromNow(-1),
      expiryAt: daysFromNow(4),
    },
  });

  await prisma.inventoryLot.create({
    data: {
      itemId: rice.id,
      storeId: freshMart.id,
      quantity: 5,
      consumedQty: 1.5,
      unit: Unit.KILOGRAM,
      unitPrice: 120,
      boughtAt: daysFromNow(-15),
      expiryAt: daysFromNow(300),
    },
  });

  await prisma.inventoryLot.create({
    data: {
      itemId: eggs.id,
      storeId: freshMart.id,
      quantity: 6,
      consumedQty: 0,
      unit: Unit.PIECE,
      unitPrice: 7,
      boughtAt: daysFromNow(-3),
      expiryAt: daysFromNow(10),
    },
  });

  // Consumption history over last 10 days for statistical restock predictions
  const consumptionEntries = [
    { itemId: milk.id, lotId: milkLotExpiringSoon.id, qty: 0.5, unit: Unit.LITER, norm: 0.5, daysAgo: 9 },
    { itemId: milk.id, lotId: milkLotExpiringSoon.id, qty: 0.5, unit: Unit.LITER, norm: 0.5, daysAgo: 7 },
    { itemId: milk.id, lotId: milkLotExpiringSoon.id, qty: 0.5, unit: Unit.LITER, norm: 0.5, daysAgo: 5 },
    { itemId: milk.id, lotId: milkLotExpiringSoon.id, qty: 0.5, unit: Unit.LITER, norm: 0.5, daysAgo: 3 },
    { itemId: milk.id, lotId: milkLotExpiringSoon.id, qty: 0.5, unit: Unit.LITER, norm: 0.5, daysAgo: 1 },
    { itemId: rice.id, lotId: null, qty: 500, unit: Unit.GRAM, norm: 0.5, daysAgo: 10 },
    { itemId: rice.id, lotId: null, qty: 500, unit: Unit.GRAM, norm: 0.5, daysAgo: 6 },
    { itemId: rice.id, lotId: null, qty: 500, unit: Unit.GRAM, norm: 0.5, daysAgo: 2 },
  ];

  await prisma.consumptionLog.createMany({
    data: consumptionEntries.map((c) => ({
      householdId: household1.id,
      itemId: c.itemId,
      lotId: c.lotId,
      userId: alice.id,
      type: ConsumptionType.CONSUME,
      quantity: c.qty,
      unit: c.unit,
      normalizedQuantity: c.norm,
      recordedAt: daysFromNow(-c.daysAgo),
    })),
  });

  // Price history across stores
  await prisma.priceHistory.createMany({
    data: [
      {
        householdId: household1.id,
        itemId: milk.id,
        storeId: freshMart.id,
        price: 68,
        unit: Unit.LITER,
        quantity: 1,
        currency: 'INR',
        source: 'RECEIPT',
        recordedAt: daysFromNow(-4),
      },
      {
        householdId: household1.id,
        itemId: milk.id,
        storeId: greenValley.id,
        price: 74,
        unit: Unit.LITER,
        quantity: 1,
        currency: 'INR',
        source: 'MANUAL',
        recordedAt: daysFromNow(-2),
      },
      {
        householdId: household1.id,
        itemId: tomatoes.id,
        storeId: freshMart.id,
        price: 56,
        unit: Unit.KILOGRAM,
        quantity: 1,
        currency: 'INR',
        source: 'RECEIPT',
        recordedAt: daysFromNow(-1),
      },
      {
        householdId: household1.id,
        itemId: tomatoes.id,
        storeId: greenValley.id,
        price: 48,
        unit: Unit.KILOGRAM,
        quantity: 1,
        currency: 'INR',
        source: 'MANUAL',
        recordedAt: daysFromNow(-3),
      },
    ],
  });

  // Grocery List
  await prisma.groceryList.create({
    data: {
      householdId: household1.id,
      name: 'Weekly Essentials',
      status: GroceryListStatus.ACTIVE,
      createdById: alice.id,
      entries: {
        create: [
          {
            itemId: bread.id,
            category: 'Bakery',
            quantity: 2,
            unit: Unit.PACK,
            checked: false,
            status: GroceryEntryStatus.PENDING,
            source: GroceryEntrySource.LOW_STOCK,
            addedBy: alice.id,
          },
          {
            customText: 'Dishwashing Liquid',
            category: 'Household',
            quantity: 1,
            unit: Unit.BOTTLE,
            checked: true,
            status: GroceryEntryStatus.PENDING,
            source: GroceryEntrySource.MANUAL,
            addedBy: bob.id,
            checkedById: bob.id,
            checkedAt: now,
          },
        ],
      },
    },
  });

  // Recipe
  await prisma.recipe.create({
    data: {
      householdId: household1.id,
      name: 'Tomato Egg Scramble & Rice',
      description: 'Quick protein-rich meal using household pantry staples.',
      servings: 2,
      prepTime: 20,
      instructions:
        '1. Cook Basmati Rice.\n2. Chop Roma Tomatoes and whisk eggs with milk.\n3. Scramble gently and serve hot.',
      createdById: alice.id,
      ingredients: {
        create: [
          { itemId: tomatoes.id, quantity: 300, unit: Unit.GRAM },
          { itemId: eggs.id, quantity: 4, unit: Unit.PIECE },
          { itemId: milk.id, quantity: 100, unit: Unit.MILLILITER },
          { itemId: rice.id, quantity: 250, unit: Unit.GRAM },
        ],
      },
    },
  });

  // Household 2 isolated item
  await prisma.item.create({
    data: {
      householdId: household2.id,
      name: 'Commercial Toor Dal',
      category: 'Grains',
      defaultUnit: Unit.KILOGRAM,
      minStockQty: 10,
      maxStockQty: 25,
    },
  });

  // Notification preferences
  await prisma.notificationPreference.createMany({
    data: [
      {
        userId: alice.id,
        householdId: household1.id,
        expiryAlertsEnabled: true,
        expiryDaysAhead: 3,
        lowStockEnabled: true,
        restockSuggestionsEnabled: true,
        dailyDigestEnabled: true,
      },
      {
        userId: carol.id,
        householdId: household2.id,
        expiryAlertsEnabled: true,
        expiryDaysAhead: 5,
        lowStockEnabled: true,
        restockSuggestionsEnabled: true,
        dailyDigestEnabled: false,
      },
    ],
  });

  await prisma.activityLog.create({
    data: {
      householdId: household1.id,
      actorUserId: alice.id,
      action: 'HOUSEHOLD_SEEDED',
      entityType: 'Household',
      entityId: household1.id,
      metadata: { message: 'Initial development seed completed' },
    },
  });

  console.log('Seed completed successfully.');
}

main()
  .catch((err) => {
    console.error('Seed error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
