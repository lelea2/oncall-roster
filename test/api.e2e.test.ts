import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createInMemoryContext } from "../src/api/context.js";
import { createServer } from "../src/api/server.js";

describe("API e2e happy path", () => {
  let app: ReturnType<typeof createServer>;

  beforeEach(() => {
    app = createServer(createInMemoryContext());
  });

  it("registers a team + engineers, generates a schedule, resolves a PTO conflict via swap, and keeps the continuity invariant", async () => {
    const team = (await request(app).post("/teams").send({ name: "SRE" }).expect(201)).body;

    const engineerIds: string[] = [];
    for (let i = 0; i < 4; i++) {
      const engineer = (
        await request(app)
          .post("/engineers")
          .send({ name: `Eng ${i}`, email: `eng${i}@x.com` })
          .expect(201)
      ).body;
      await request(app).post(`/teams/${team.id}/members`).send({ engineerId: engineer.id }).expect(200);
      engineerIds.push(engineer.id);
    }

    const generated = (
      await request(app)
        .post(`/teams/${team.id}/oncall/generate`)
        .send({ horizonDays: 70, from: "2026-01-01T00:00:00.000Z" })
        .expect(201)
    ).body;
    expect(generated.length).toBeGreaterThan(0);

    const slot0 = generated[0];
    const slot1 = generated[1];

    const current = (await request(app).get(`/teams/${team.id}/oncall/current?at=2026-01-01T00:00:00.000Z`).expect(200))
      .body;
    expect(current.id).toBe(slot0.id);

    const ptoResult = (
      await request(app)
        .post("/pto")
        .send({
          engineerId: slot0.primaryEngineerId,
          startDate: slot0.startDate,
          endDate: slot0.endDate,
          status: "approved",
        })
        .expect(201)
    ).body;
    expect(ptoResult.conflictingSlots).toHaveLength(1);
    expect(ptoResult.conflictingSlots[0].id).toBe(slot0.id);

    const suggestions = (await request(app).get(`/pto/${ptoResult.pto.id}/swap-suggestions`).expect(200)).body;
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions.length).toBeLessThanOrEqual(5);
    expect(suggestions.map((s: { candidateEngineerId: string }) => s.candidateEngineerId)).not.toContain(
      slot0.secondaryEngineerId,
    );

    const swapRequest = (
      await request(app)
        .post("/swap-requests")
        .send({
          teamId: team.id,
          rotationSlotId: slot0.id,
          requestingEngineerId: slot0.primaryEngineerId,
          reason: "PTO conflict",
          candidateEngineerId: suggestions[0].candidateEngineerId,
        })
        .expect(201)
    ).body;
    expect(swapRequest.status).toBe("proposed");

    const acceptedSlot = (await request(app).post(`/swap-requests/${swapRequest.id}/accept`).send({}).expect(200)).body;
    expect(acceptedSlot.primaryEngineerId).toBe(suggestions[0].candidateEngineerId);
    expect(acceptedSlot.primaryEngineerId).not.toBe(acceptedSlot.secondaryEngineerId);

    const scheduleAfter = (
      await request(app)
        .get(`/teams/${team.id}/oncall/schedule?from=2026-01-01T00:00:00.000Z&to=2026-01-15T00:00:00.000Z`)
        .expect(200)
    ).body;
    const refreshedSlot1 = scheduleAfter.find((s: { id: string }) => s.id === slot1.id);
    // Continuity invariant: if slot1's primary used to be slot0's (pre-swap)
    // secondary, it must now follow slot0's secondary post-swap.
    if (slot1.primaryEngineerId === slot0.secondaryEngineerId) {
      expect(refreshedSlot1.primaryEngineerId).toBe(acceptedSlot.secondaryEngineerId);
    }
  });

  it("returns consistent 404s for missing resources", async () => {
    await request(app).get("/teams/does-not-exist").expect(404);
    await request(app).get("/engineers/does-not-exist").expect(404);
    const res = await request(app).get("/teams/does-not-exist").expect(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });

  it("returns 400 with validation details for malformed request bodies", async () => {
    const res = await request(app).post("/engineers").send({ name: "No Email" }).expect(400);
    expect(res.body.error.code).toBe("BAD_REQUEST");
  });
});
