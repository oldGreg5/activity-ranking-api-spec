import { test, expect } from '@playwright/test';
import { createContractValidator, loadContract } from '../../src/contract/validator';

/**
 * The contract is the oracle for every scenario, so it gets tested too:
 * its schemas must accept the canonical example and reject the shapes the spec forbids.
 * (Redocly checks the examples as well; this proves Ajv, which the steps use, agrees.)
 */

const contract = loadContract();
const validate = createContractValidator(contract);

type Rankings = {
  days: { date: string; rankings: { score: number | null; suitability: string }[] }[];
};

function canonicalRankings(): Rankings {
  const example = contract.components.examples['ChamonixRankings'];
  if (!example) throw new Error('ChamonixRankings example missing from the contract');
  return structuredClone(example.value) as Rankings;
}

function firstRanking(body: Rankings) {
  const ranking = body.days[0]?.rankings[0];
  if (!ranking) throw new Error('example has no rankings');
  return ranking;
}

test('the canonical rankings example satisfies the schema', () => {
  const result = validate('ActivityRankingsResponse', canonicalRankings());
  expect(result.errors).toEqual([]);
});

test('exactly 7 days are required', () => {
  const body = canonicalRankings();
  body.days.pop();
  expect(validate('ActivityRankingsResponse', body).valid).toBe(false);
});

test('degraded mode: suitability "unknown" requires a null score', () => {
  const body = canonicalRankings();
  firstRanking(body).suitability = 'unknown';
  expect(validate('ActivityRankingsResponse', body).valid).toBe(false);

  firstRanking(body).score = null;
  expect(validate('ActivityRankingsResponse', body).errors).toEqual([]);
});

test('degraded mode: a null score is only allowed with suitability "unknown"', () => {
  const body = canonicalRankings();
  firstRanking(body).score = null;
  expect(validate('ActivityRankingsResponse', body).valid).toBe(false);
});

test('unexpected fields are rejected', () => {
  const body = { ...canonicalRankings(), bestDayByActivity: {} };
  expect(validate('ActivityRankingsResponse', body).valid).toBe(false);
});

test('a problem response needs a known code', () => {
  const problem = { type: 'about:blank', title: 'Not Found', status: 404 };
  expect(validate('Problem', { ...problem, code: 'LOCATION_NOT_FOUND' }).valid).toBe(true);
  expect(validate('Problem', problem).valid).toBe(false);
  expect(validate('Problem', { ...problem, code: 'SOMETHING_ELSE' }).valid).toBe(false);
});
