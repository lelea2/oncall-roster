import { z } from "zod";

export const newTeamSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  rotationConfig: z
    .object({
      shiftLengthDays: z.number().int().positive().optional(),
      timezone: z.string().optional(),
    })
    .optional(),
});

export const newEngineerSchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
});

export const addMemberSchema = z.object({
  engineerId: z.string().min(1),
});

export const generateScheduleSchema = z.object({
  horizonDays: z.coerce.number().int().positive().optional(),
  from: z.coerce.date().optional(),
});

export const newPTOSchema = z
  .object({
    engineerId: z.string().min(1),
    startDate: z.coerce.date(),
    endDate: z.coerce.date(),
    status: z.enum(["pending", "approved"]).optional(),
  })
  .refine((data) => data.startDate < data.endDate, {
    message: "startDate must be before endDate",
    path: ["startDate"],
  });

export const newSwapRequestSchema = z.object({
  teamId: z.string().min(1),
  rotationSlotId: z.string().min(1),
  requestingEngineerId: z.string().min(1),
  reason: z.string().min(1),
  candidateEngineerId: z.string().min(1),
});
