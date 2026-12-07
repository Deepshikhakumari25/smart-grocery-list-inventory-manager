-- CreateEnum
CREATE TYPE "HouseholdRole" AS ENUM ('OWNER', 'ADMIN', 'MEMBER');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "Unit" AS ENUM ('PIECE', 'GRAM', 'KILOGRAM', 'MILLILITER', 'LITER', 'TABLESPOON', 'TEASPOON', 'PACK', 'DOZEN', 'BOTTLE', 'CAN', 'BOX', 'BAG');

-- CreateEnum
CREATE TYPE "ConsumptionType" AS ENUM ('CONSUME', 'WASTE', 'ADJUSTMENT_ADD', 'ADJUSTMENT_REMOVE', 'PURCHASE', 'EXPIRED_DISPOSAL');

-- CreateEnum
CREATE TYPE "GroceryListStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "GroceryEntryStatus" AS ENUM ('PENDING', 'PURCHASED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "GroceryEntrySource" AS ENUM ('MANUAL', 'LOW_STOCK', 'RECIPE', 'RESTOCK_PREDICTION', 'QUICK_ADD');

-- CreateEnum
CREATE TYPE "ReceiptOcrStatus" AS ENUM ('PENDING', 'PROCESSED', 'MANUAL', 'FAILED');

-- CreateEnum
CREATE TYPE "ReceiptConfirmationStatus" AS ENUM ('DRAFT', 'CONFIRMED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('EXPIRY_ALERT', 'LOW_STOCK', 'RESTOCK_SUGGESTION', 'DAILY_DIGEST', 'INVITATION');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "password_hash" TEXT NOT NULL,
    "active_household_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "family_id" UUID NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "replaced_by_token_id" UUID,
    "user_agent" VARCHAR(512),
    "ip_address" VARCHAR(64),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "households" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'UTC',
    "currency" VARCHAR(8) NOT NULL DEFAULT 'USD',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "households_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "household_members" (
    "id" UUID NOT NULL,
    "household_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "HouseholdRole" NOT NULL DEFAULT 'MEMBER',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "household_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "household_invitations" (
    "id" UUID NOT NULL,
    "household_id" UUID NOT NULL,
    "invited_by_id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "role" "HouseholdRole" NOT NULL DEFAULT 'MEMBER',
    "token_hash" VARCHAR(128) NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "accepted_by_id" UUID,
    "responded_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "household_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "items" (
    "id" UUID NOT NULL,
    "household_id" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "brand" VARCHAR(120),
    "barcode" VARCHAR(64),
    "category" VARCHAR(80) NOT NULL DEFAULT 'Uncategorized',
    "default_unit" "Unit" NOT NULL DEFAULT 'PIECE',
    "min_stock_qty" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "max_stock_qty" DECIMAL(12,3),
    "shelf_life_days" INTEGER,
    "notes" VARCHAR(500),
    "is_archived" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_lots" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "store_id" UUID,
    "quantity" DECIMAL(12,3) NOT NULL,
    "consumed_qty" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "unit" "Unit" NOT NULL,
    "unit_price" DECIMAL(12,2),
    "bought_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiry_at" TIMESTAMP(3),
    "lot_code" VARCHAR(64),
    "notes" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_lots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consumption_logs" (
    "id" UUID NOT NULL,
    "household_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "lot_id" UUID,
    "user_id" UUID,
    "type" "ConsumptionType" NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unit" "Unit" NOT NULL,
    "normalized_quantity" DECIMAL(14,6),
    "reason" VARCHAR(300),
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consumption_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grocery_lists" (
    "id" UUID NOT NULL,
    "household_id" UUID NOT NULL,
    "name" VARCHAR(140) NOT NULL,
    "status" "GroceryListStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "grocery_lists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grocery_entries" (
    "id" UUID NOT NULL,
    "grocery_list_id" UUID NOT NULL,
    "item_id" UUID,
    "custom_text" VARCHAR(200),
    "category" VARCHAR(80),
    "quantity" DECIMAL(12,3) NOT NULL DEFAULT 1,
    "unit" "Unit" NOT NULL DEFAULT 'PIECE',
    "checked" BOOLEAN NOT NULL DEFAULT false,
    "status" "GroceryEntryStatus" NOT NULL DEFAULT 'PENDING',
    "needed_by" TIMESTAMP(3),
    "source" "GroceryEntrySource" NOT NULL DEFAULT 'MANUAL',
    "added_by" UUID,
    "checked_by_id" UUID,
    "checked_at" TIMESTAMP(3),
    "purchased_by_id" UUID,
    "purchased_at" TIMESTAMP(3),
    "notes" VARCHAR(300),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "grocery_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recipes" (
    "id" UUID NOT NULL,
    "household_id" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "description" VARCHAR(1000),
    "servings" INTEGER NOT NULL DEFAULT 2,
    "prep_time" INTEGER,
    "instructions" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recipes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recipe_ingredients" (
    "id" UUID NOT NULL,
    "recipe_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unit" "Unit" NOT NULL,
    "notes" VARCHAR(200),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recipe_ingredients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stores" (
    "id" UUID NOT NULL,
    "household_id" UUID NOT NULL,
    "name" VARCHAR(140) NOT NULL,
    "location" VARCHAR(255),
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_aisles" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "store_aisles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_item_mappings" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "aisle_id" UUID,
    "store_sku" VARCHAR(80),
    "notes" VARCHAR(200),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "store_item_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_history" (
    "id" UUID NOT NULL,
    "household_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "unit" "Unit",
    "quantity" DECIMAL(12,3),
    "currency" VARCHAR(8) NOT NULL DEFAULT 'USD',
    "source" VARCHAR(40),
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "price_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipt_imports" (
    "id" UUID NOT NULL,
    "household_id" UUID NOT NULL,
    "uploaded_by_id" UUID,
    "store_id" UUID,
    "store_name_raw" VARCHAR(140),
    "file_name" VARCHAR(255),
    "file_mime_type" VARCHAR(100),
    "file_size_bytes" INTEGER,
    "file_checksum" VARCHAR(64),
    "ocr_status" "ReceiptOcrStatus" NOT NULL DEFAULT 'PENDING',
    "confirmation_status" "ReceiptConfirmationStatus" NOT NULL DEFAULT 'DRAFT',
    "ocr_provider" VARCHAR(64),
    "raw_text" TEXT,
    "extracted_payload" JSONB,
    "receipt_date" TIMESTAMP(3),
    "total_amount" DECIMAL(12,2),
    "currency" VARCHAR(8) NOT NULL DEFAULT 'USD',
    "confirmed_by_id" UUID,
    "confirmed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "receipt_imports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipt_lines" (
    "id" UUID NOT NULL,
    "receipt_import_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "raw_text" VARCHAR(400),
    "product_name" VARCHAR(200) NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL DEFAULT 1,
    "unit" "Unit" NOT NULL DEFAULT 'PIECE',
    "unit_price" DECIMAL(12,2),
    "total_price" DECIMAL(12,2),
    "matched_item_id" UUID,
    "expiry_at" TIMESTAMP(3),
    "included" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "receipt_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "household_id" UUID NOT NULL,
    "user_id" UUID,
    "type" "NotificationType" NOT NULL,
    "title" VARCHAR(180) NOT NULL,
    "message" VARCHAR(1000) NOT NULL,
    "metadata" JSONB,
    "dedupe_key" VARCHAR(180),
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "household_id" UUID NOT NULL,
    "expiry_alerts_enabled" BOOLEAN NOT NULL DEFAULT true,
    "expiry_days_ahead" INTEGER NOT NULL DEFAULT 3,
    "low_stock_enabled" BOOLEAN NOT NULL DEFAULT true,
    "restock_suggestions_enabled" BOOLEAN NOT NULL DEFAULT true,
    "daily_digest_enabled" BOOLEAN NOT NULL DEFAULT false,
    "digest_hour_utc" INTEGER NOT NULL DEFAULT 8,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_logs" (
    "id" UUID NOT NULL,
    "household_id" UUID NOT NULL,
    "actor_user_id" UUID,
    "action" VARCHAR(80) NOT NULL,
    "entity_type" VARCHAR(80) NOT NULL,
    "entity_id" VARCHAR(80),
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "barcode_cache" (
    "id" UUID NOT NULL,
    "barcode" VARCHAR(64) NOT NULL,
    "format" VARCHAR(24),
    "name" VARCHAR(200),
    "brand" VARCHAR(140),
    "category" VARCHAR(100),
    "default_unit" "Unit",
    "provider" VARCHAR(48) NOT NULL,
    "raw_payload" JSONB,
    "fetched_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "barcode_cache_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_id_family_id_idx" ON "refresh_tokens"("user_id", "family_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_expires_at_idx" ON "refresh_tokens"("expires_at");

-- CreateIndex
CREATE INDEX "household_members_user_id_idx" ON "household_members"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "household_members_household_id_user_id_key" ON "household_members"("household_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "household_invitations_token_hash_key" ON "household_invitations"("token_hash");

-- CreateIndex
CREATE INDEX "household_invitations_household_id_email_status_idx" ON "household_invitations"("household_id", "email", "status");

-- CreateIndex
CREATE INDEX "household_invitations_email_status_idx" ON "household_invitations"("email", "status");

-- CreateIndex
CREATE INDEX "items_household_id_name_idx" ON "items"("household_id", "name");

-- CreateIndex
CREATE INDEX "items_household_id_category_idx" ON "items"("household_id", "category");

-- CreateIndex
CREATE INDEX "items_household_id_is_archived_idx" ON "items"("household_id", "is_archived");

-- CreateIndex
CREATE UNIQUE INDEX "items_household_id_barcode_key" ON "items"("household_id", "barcode");

-- CreateIndex
CREATE INDEX "inventory_lots_item_id_expiry_at_bought_at_idx" ON "inventory_lots"("item_id", "expiry_at", "bought_at");

-- CreateIndex
CREATE INDEX "inventory_lots_expiry_at_idx" ON "inventory_lots"("expiry_at");

-- CreateIndex
CREATE INDEX "consumption_logs_household_id_recorded_at_idx" ON "consumption_logs"("household_id", "recorded_at");

-- CreateIndex
CREATE INDEX "consumption_logs_item_id_type_recorded_at_idx" ON "consumption_logs"("item_id", "type", "recorded_at");

-- CreateIndex
CREATE INDEX "grocery_lists_household_id_status_idx" ON "grocery_lists"("household_id", "status");

-- CreateIndex
CREATE INDEX "grocery_entries_grocery_list_id_status_checked_idx" ON "grocery_entries"("grocery_list_id", "status", "checked");

-- CreateIndex
CREATE INDEX "grocery_entries_item_id_status_idx" ON "grocery_entries"("item_id", "status");

-- CreateIndex
CREATE INDEX "recipes_household_id_name_idx" ON "recipes"("household_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "recipe_ingredients_recipe_id_item_id_key" ON "recipe_ingredients"("recipe_id", "item_id");

-- CreateIndex
CREATE UNIQUE INDEX "stores_household_id_name_key" ON "stores"("household_id", "name");

-- CreateIndex
CREATE INDEX "store_aisles_store_id_sort_order_idx" ON "store_aisles"("store_id", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "store_aisles_store_id_name_key" ON "store_aisles"("store_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "store_item_mappings_store_id_item_id_key" ON "store_item_mappings"("store_id", "item_id");

-- CreateIndex
CREATE INDEX "price_history_item_id_store_id_recorded_at_idx" ON "price_history"("item_id", "store_id", "recorded_at");

-- CreateIndex
CREATE INDEX "price_history_household_id_recorded_at_idx" ON "price_history"("household_id", "recorded_at");

-- CreateIndex
CREATE INDEX "receipt_imports_household_id_confirmation_status_created_at_idx" ON "receipt_imports"("household_id", "confirmation_status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "receipt_imports_household_id_file_checksum_key" ON "receipt_imports"("household_id", "file_checksum");

-- CreateIndex
CREATE INDEX "receipt_lines_receipt_import_id_line_number_idx" ON "receipt_lines"("receipt_import_id", "line_number");

-- CreateIndex
CREATE INDEX "notifications_household_id_user_id_read_at_created_at_idx" ON "notifications"("household_id", "user_id", "read_at", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_household_id_dedupe_key_key" ON "notifications"("household_id", "dedupe_key");

-- CreateIndex
CREATE UNIQUE INDEX "notification_preferences_user_id_household_id_key" ON "notification_preferences"("user_id", "household_id");

-- CreateIndex
CREATE INDEX "activity_logs_household_id_created_at_idx" ON "activity_logs"("household_id", "created_at");

-- CreateIndex
CREATE INDEX "activity_logs_entity_type_entity_id_idx" ON "activity_logs"("entity_type", "entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "barcode_cache_barcode_key" ON "barcode_cache"("barcode");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_active_household_id_fkey" FOREIGN KEY ("active_household_id") REFERENCES "households"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_members" ADD CONSTRAINT "household_members_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_members" ADD CONSTRAINT "household_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_invitations" ADD CONSTRAINT "household_invitations_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_invitations" ADD CONSTRAINT "household_invitations_invited_by_id_fkey" FOREIGN KEY ("invited_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_invitations" ADD CONSTRAINT "household_invitations_accepted_by_id_fkey" FOREIGN KEY ("accepted_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_lots" ADD CONSTRAINT "inventory_lots_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_lots" ADD CONSTRAINT "inventory_lots_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consumption_logs" ADD CONSTRAINT "consumption_logs_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consumption_logs" ADD CONSTRAINT "consumption_logs_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consumption_logs" ADD CONSTRAINT "consumption_logs_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "inventory_lots"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consumption_logs" ADD CONSTRAINT "consumption_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grocery_lists" ADD CONSTRAINT "grocery_lists_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grocery_lists" ADD CONSTRAINT "grocery_lists_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grocery_entries" ADD CONSTRAINT "grocery_entries_grocery_list_id_fkey" FOREIGN KEY ("grocery_list_id") REFERENCES "grocery_lists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grocery_entries" ADD CONSTRAINT "grocery_entries_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grocery_entries" ADD CONSTRAINT "grocery_entries_added_by_fkey" FOREIGN KEY ("added_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grocery_entries" ADD CONSTRAINT "grocery_entries_checked_by_id_fkey" FOREIGN KEY ("checked_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grocery_entries" ADD CONSTRAINT "grocery_entries_purchased_by_id_fkey" FOREIGN KEY ("purchased_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_recipe_id_fkey" FOREIGN KEY ("recipe_id") REFERENCES "recipes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stores" ADD CONSTRAINT "stores_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_aisles" ADD CONSTRAINT "store_aisles_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_item_mappings" ADD CONSTRAINT "store_item_mappings_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_item_mappings" ADD CONSTRAINT "store_item_mappings_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_item_mappings" ADD CONSTRAINT "store_item_mappings_aisle_id_fkey" FOREIGN KEY ("aisle_id") REFERENCES "store_aisles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_history" ADD CONSTRAINT "price_history_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_history" ADD CONSTRAINT "price_history_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_history" ADD CONSTRAINT "price_history_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_imports" ADD CONSTRAINT "receipt_imports_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_imports" ADD CONSTRAINT "receipt_imports_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_imports" ADD CONSTRAINT "receipt_imports_confirmed_by_id_fkey" FOREIGN KEY ("confirmed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_imports" ADD CONSTRAINT "receipt_imports_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_lines" ADD CONSTRAINT "receipt_lines_receipt_import_id_fkey" FOREIGN KEY ("receipt_import_id") REFERENCES "receipt_imports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_lines" ADD CONSTRAINT "receipt_lines_matched_item_id_fkey" FOREIGN KEY ("matched_item_id") REFERENCES "items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Database-level safety CHECK constraints and partial unique indexes
ALTER TABLE "inventory_lots"
  ADD CONSTRAINT "inventory_lots_quantity_non_negative" CHECK ("quantity" >= 0),
  ADD CONSTRAINT "inventory_lots_consumed_non_negative" CHECK ("consumed_qty" >= 0),
  ADD CONSTRAINT "inventory_lots_consumed_lte_quantity" CHECK ("consumed_qty" <= "quantity");

ALTER TABLE "items"
  ADD CONSTRAINT "items_min_stock_non_negative" CHECK ("min_stock_qty" >= 0);

ALTER TABLE "grocery_entries"
  ADD CONSTRAINT "grocery_entries_quantity_positive" CHECK ("quantity" > 0);

ALTER TABLE "recipe_ingredients"
  ADD CONSTRAINT "recipe_ingredients_quantity_positive" CHECK ("quantity" > 0);

CREATE UNIQUE INDEX "household_invitations_pending_unique"
  ON "household_invitations" ("household_id", "email")
  WHERE "status" = 'PENDING';
