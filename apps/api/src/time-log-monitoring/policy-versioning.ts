type EffectiveDatedPolicy = {
  effectiveFrom: string;
  effectiveTo: string | null;
};

export function resolvePolicyVersions<T extends EffectiveDatedPolicy>(
  policies: T[],
  today: string,
) {
  const sorted = [...policies].sort((left, right) =>
    left.effectiveFrom.localeCompare(right.effectiveFrom),
  );
  const current = [...sorted]
    .reverse()
    .find(
      (policy) =>
        policy.effectiveFrom <= today &&
        (!policy.effectiveTo || policy.effectiveTo >= today),
    );
  const upcoming = sorted.find((policy) => policy.effectiveFrom > today);
  return { current: current ?? null, upcoming: upcoming ?? null };
}

export function isScheduledPolicyEditable(
  policy: EffectiveDatedPolicy,
  today: string,
  hasComplianceResults: boolean,
) {
  return policy.effectiveFrom > today && !hasComplianceResults;
}
