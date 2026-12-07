import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ActivityService } from '../activity/activity.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateAisleDto,
  CreateStoreDto,
  MapStoreItemAisleDto,
  UpdateAisleDto,
  UpdateStoreDto,
} from './dto/stores.dto';

@Injectable()
export class StoresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activityService: ActivityService,
  ) {}

  async createStore(
    householdId: string,
    userId: string,
    dto: CreateStoreDto,
  ) {
    const existing = await this.prisma.store.findFirst({
      where: {
        householdId,
        name: { equals: dto.name.trim(), mode: 'insensitive' },
      },
    });
    if (existing) {
      throw new ConflictException('A store with this name already exists');
    }

    return this.prisma.$transaction(async (tx) => {
      const store = await tx.store.create({
        data: {
          householdId,
          name: dto.name.trim(),
          location: dto.location?.trim() || null,
          metadata: dto.metadata
            ? (dto.metadata as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        },
      });

      await this.activityService.log(
        {
          householdId,
          actorUserId: userId,
          action: 'STORE_CREATED',
          entityType: 'Store',
          entityId: store.id,
          metadata: { name: store.name },
        },
        tx,
      );

      return store;
    });
  }

  async listStores(householdId: string) {
    return this.prisma.store.findMany({
      where: { householdId },
      include: {
        aisles: { orderBy: { sortOrder: 'asc' } },
        _count: { select: { itemMappings: true, priceHistory: true } },
      },
      orderBy: { name: 'asc' },
    });
  }

  async getStore(householdId: string, storeId: string) {
    const store = await this.prisma.store.findFirst({
      where: { id: storeId, householdId },
      include: {
        aisles: { orderBy: { sortOrder: 'asc' } },
        itemMappings: {
          include: {
            item: { select: { id: true, name: true, category: true } },
            aisle: { select: { id: true, name: true, sortOrder: true } },
          },
        },
      },
    });
    if (!store) {
      throw new NotFoundException('Store not found');
    }
    return store;
  }

  async updateStore(
    householdId: string,
    userId: string,
    storeId: string,
    dto: UpdateStoreDto,
  ) {
    const existing = await this.prisma.store.findFirst({
      where: { id: storeId, householdId },
    });
    if (!existing) {
      throw new NotFoundException('Store not found');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.store.update({
        where: { id: storeId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.location !== undefined
            ? { location: dto.location?.trim() || null }
            : {}),
          ...(dto.metadata !== undefined
            ? {
                metadata: dto.metadata
                  ? (dto.metadata as Prisma.InputJsonValue)
                  : Prisma.JsonNull,
              }
            : {}),
        },
      });

      await this.activityService.log(
        {
          householdId,
          actorUserId: userId,
          action: 'STORE_UPDATED',
          entityType: 'Store',
          entityId: storeId,
        },
        tx,
      );

      return updated;
    });
  }

  async deleteStore(householdId: string, userId: string, storeId: string) {
    const existing = await this.prisma.store.findFirst({
      where: { id: storeId, householdId },
    });
    if (!existing) {
      throw new NotFoundException('Store not found');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.store.delete({ where: { id: storeId } });
      await this.activityService.log(
        {
          householdId,
          actorUserId: userId,
          action: 'STORE_DELETED',
          entityType: 'Store',
          entityId: storeId,
          metadata: { name: existing.name },
        },
        tx,
      );
    });

    return { deleted: true, id: storeId };
  }

  async createAisle(
    householdId: string,
    storeId: string,
    dto: CreateAisleDto,
  ) {
    const store = await this.prisma.store.findFirst({
      where: { id: storeId, householdId },
    });
    if (!store) {
      throw new NotFoundException('Store not found');
    }

    return this.prisma.storeAisle.create({
      data: {
        storeId,
        name: dto.name.trim(),
        sortOrder: dto.sortOrder ?? 0,
      },
    });
  }

  async updateAisle(
    householdId: string,
    storeId: string,
    aisleId: string,
    dto: UpdateAisleDto,
  ) {
    const aisle = await this.prisma.storeAisle.findFirst({
      where: { id: aisleId, storeId, store: { householdId } },
    });
    if (!aisle) {
      throw new NotFoundException('Store aisle not found');
    }

    return this.prisma.storeAisle.update({
      where: { id: aisleId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
      },
    });
  }

  async deleteAisle(householdId: string, storeId: string, aisleId: string) {
    const aisle = await this.prisma.storeAisle.findFirst({
      where: { id: aisleId, storeId, store: { householdId } },
    });
    if (!aisle) {
      throw new NotFoundException('Store aisle not found');
    }

    await this.prisma.storeAisle.delete({ where: { id: aisleId } });
    return { deleted: true, id: aisleId };
  }

  async mapItemToAisle(
    householdId: string,
    storeId: string,
    itemId: string,
    dto: MapStoreItemAisleDto,
  ) {
    const [store, item] = await Promise.all([
      this.prisma.store.findFirst({ where: { id: storeId, householdId } }),
      this.prisma.item.findFirst({ where: { id: itemId, householdId } }),
    ]);

    if (!store) throw new NotFoundException('Store not found');
    if (!item) throw new NotFoundException('Item not found in this household');

    if (dto.aisleId) {
      const aisle = await this.prisma.storeAisle.findFirst({
        where: { id: dto.aisleId, storeId },
      });
      if (!aisle) {
        throw new NotFoundException('Aisle not found in this store');
      }
    }

    return this.prisma.storeItemMapping.upsert({
      where: { storeId_itemId: { storeId, itemId } },
      create: {
        storeId,
        itemId,
        aisleId: dto.aisleId ?? null,
        storeSku: dto.storeSku?.trim() || null,
        notes: dto.notes?.trim() || null,
      },
      update: {
        ...(dto.aisleId !== undefined ? { aisleId: dto.aisleId } : {}),
        ...(dto.storeSku !== undefined
          ? { storeSku: dto.storeSku?.trim() || null }
          : {}),
        ...(dto.notes !== undefined
          ? { notes: dto.notes?.trim() || null }
          : {}),
      },
      include: {
        aisle: true,
        item: { select: { id: true, name: true, category: true } },
      },
    });
  }
}
