import { api } from "./client";
import type {
  Engineer,
  EngineerScheduleEntry,
  NewPTOInput,
  NewSwapRequestInput,
  PTORegistrationResult,
  RotationSlot,
  SwapRequest,
  SwapSuggestion,
  Team,
} from "./types";

export const listTeams = (): Promise<Team[]> => api.get<Team[]>("/teams");

export const searchTeams = (query: string): Promise<Team[]> =>
  api.get<Team[]>(`/teams?query=${encodeURIComponent(query)}`);

export const getTeam = (id: string): Promise<Team> => api.get<Team>(`/teams/${id}`);

export const getCurrentOncall = (teamId: string): Promise<RotationSlot> =>
  api.get<RotationSlot>(`/teams/${teamId}/oncall/current`);

export const getTeamSchedule = (teamId: string, from: string, to: string): Promise<RotationSlot[]> =>
  api.get<RotationSlot[]>(`/teams/${teamId}/oncall/schedule?from=${from}&to=${to}`);

export const listEngineers = (): Promise<Engineer[]> => api.get<Engineer[]>("/engineers");

export const getEngineerSchedule = (
  engineerId: string,
  range?: { from: string; to: string },
): Promise<EngineerScheduleEntry[]> => {
  const qs = range ? `?from=${range.from}&to=${range.to}` : "";
  return api.get<EngineerScheduleEntry[]>(`/engineers/${engineerId}/oncall/schedule${qs}`);
};

export const registerPto = (input: NewPTOInput): Promise<PTORegistrationResult> =>
  api.post<PTORegistrationResult>("/pto", input);

export const getSwapSuggestions = (ptoId: string): Promise<SwapSuggestion[]> =>
  api.get<SwapSuggestion[]>(`/pto/${ptoId}/swap-suggestions`);

export const createSwapRequest = (input: NewSwapRequestInput): Promise<SwapRequest> =>
  api.post<SwapRequest>("/swap-requests", input);

export const acceptSwap = (id: string): Promise<RotationSlot> =>
  api.post<RotationSlot>(`/swap-requests/${id}/accept`);

export const rejectSwap = (id: string): Promise<SwapRequest> =>
  api.post<SwapRequest>(`/swap-requests/${id}/reject`);
