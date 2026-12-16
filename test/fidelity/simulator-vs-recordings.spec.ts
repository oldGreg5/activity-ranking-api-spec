import { expect, test as base } from '@playwright/test';
import { placeById } from '../../src/builders/places';
import { OpenMeteoSimulator } from '../../src/simulator/open-meteo-simulator';
import { expectDatesAndOffset, normalise, readGolden } from '../support/golden';
import { UPSTREAM_CASES, caseUrl } from '../support/open-meteo-cases';

/**
 * Fidelity (project `fidelity`, every PR): does the SIMULATOR answer like the recorded REAL
 * Open-Meteo? Each case sends the simulator exactly the request that was sent to Open-Meteo,
 * with the same places programmed, and compares the normalised answers.
 *
 * This is how we know the simulator is right, not just consistent with itself.
 */

// Its own simulator on a free port, so it never clashes with the one the spec scenarios use.
const test = base.extend<object, { simulator: OpenMeteoSimulator }>({
  simulator: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const simulator = await OpenMeteoSimulator.start();
      await use(simulator);
      await simulator.stop();
    },
    { scope: 'worker' },
  ],
});

for (const upstreamCase of UPSTREAM_CASES) {
  test(`simulator answers like Open-Meteo: ${upstreamCase.id}`, async ({ simulator, request }) => {
    test.info().annotations.push({ type: 'behaviour', description: upstreamCase.behaviour });
    simulator.reset();
    for (const id of upstreamCase.places) simulator.addPlace(placeById(id));

    const before = new Date();
    const response = await request.get(caseUrl(simulator.url, upstreamCase), {
      failOnStatusCode: false,
    });
    const after = new Date();
    const body: unknown = await response.json();

    if (upstreamCase.simulator === 'gap') {
      expect(response.status(), 'a documented gap answers 501').toBe(501);
      expect(simulator.gaps, 'and is recorded, so the scenario fails loudly').toHaveLength(1);
      return;
    }

    const golden = readGolden(upstreamCase.id);
    expect(simulator.gaps, 'no simulator gap').toEqual([]);
    expect(response.status(), 'HTTP status').toBe(golden.response.status);
    expect(normalise(body), 'normalised body').toEqual(normalise(golden.response.body));
    if (response.ok() && upstreamCase.service !== 'geocoding')
      expectDatesAndOffset(body, before, after);
  });
}
