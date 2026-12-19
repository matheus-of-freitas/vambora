import { ApiError, api, unwrap } from "./http";
import type { Schemas } from "./openapi";

export type AlertRule = Schemas["AlertRuleDTO"];
export type CreateAlertRuleInput = Schemas["CreateAlertRuleRequest"];

export const listAlertRules = async (
  deviceId: string,
  options: { signal?: AbortSignal } = {},
): Promise<AlertRule[]> =>
  unwrap(
    "alerts/rules",
    await api.GET("/alerts/rules", {
      params: { query: { device_id: deviceId } },
      signal: options.signal,
    }),
  );

export const createAlertRule = async (input: CreateAlertRuleInput): Promise<AlertRule> => {
  try {
    return unwrap("create alert", await api.POST("/alerts/rules", { body: input }));
  } catch (err) {
    // 400 = rule rejected (unknown stop/line); the backend explains why in `detail`.
    if (err instanceof ApiError && err.status === 400) {
      throw new Error(err.detail ?? "Pedido inválido", { cause: err });
    }
    throw err;
  }
};

export const deleteAlertRule = async (ruleId: string): Promise<void> => {
  const { response } = await api.DELETE("/alerts/rules/{rule_id}", {
    params: { path: { rule_id: ruleId } },
  });
  if (response.status !== 204 && response.status !== 404) {
    throw new ApiError("delete alert", response.status);
  }
};
