import { DateRange, rangesOverlap, RotationSlot } from "../../domain/types.js";
import { NotFoundError } from "../../errors.js";
import type { RotationRepository } from "../interfaces.js";
import type { InMemoryStore } from "./store.js";

export class InMemoryRotationRepository implements RotationRepository {
  constructor(private readonly store: InMemoryStore) {}

  async getSlotsForTeam(teamId: string, range?: DateRange): Promise<RotationSlot[]> {
    const slots = [...this.store.rotationSlots.values()]
      .filter((slot) => slot.teamId === teamId)
      .filter((slot) => (range ? rangesOverlap(slot, range) : true))
      .sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
    return slots;
  }

  async getCurrentSlot(teamId: string, atDate: Date): Promise<RotationSlot | null> {
    const slot = [...this.store.rotationSlots.values()].find(
      (s) => s.teamId === teamId && s.startDate <= atDate && atDate < s.endDate,
    );
    return slot ?? null;
  }

  async saveSlots(_teamId: string, slots: RotationSlot[]): Promise<void> {
    for (const slot of slots) {
      this.store.rotationSlots.set(slot.id, slot);
    }
  }

  async updateSlot(slotId: string, patch: Partial<RotationSlot>): Promise<RotationSlot> {
    const existing = this.store.rotationSlots.get(slotId);
    if (!existing) {
      throw new NotFoundError(`Rotation slot not found: ${slotId}`);
    }
    const updated = { ...existing, ...patch };
    this.store.rotationSlots.set(slotId, updated);
    return updated;
  }

  async getSlotById(slotId: string): Promise<RotationSlot | null> {
    return this.store.rotationSlots.get(slotId) ?? null;
  }
}
