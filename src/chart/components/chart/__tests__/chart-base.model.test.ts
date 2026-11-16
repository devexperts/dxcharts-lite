/*
 * Copyright (C) 2019 - 2026 Devexperts Solutions IE Limited
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
import '../../../__tests__/env';
import { Candle } from '../../../model/candle.model';
import { ChartBaseModel } from '../chart-base.model';

const FIVE_MINUTES = 5 * 60 * 1000;
const GAP = 115 * 60 * 1000;

const candle = (timestamp: number): Candle => ({
	id: `${timestamp}`,
	close: 1,
	hi: 1,
	lo: 1,
	open: 1,
	timestamp,
	volume: 1,
});

describe('ChartBaseModel period', () => {
	it('keeps the aggregation as the chart period and remembers the gap separately', () => {
		const model = new ChartBaseModel('candle');
		const start = 1_700_000_000_000;
		model.mainDataPoints = [0, 1, 2, 3].map(i => candle(start + i * GAP));
		model.setPeriod(FIVE_MINUTES);

		model.recalculatePeriod();

		expect(model.period).toBe(FIVE_MINUTES);
		expect(model.getDetectedPeriod()).toBe(GAP);
		expect(model.getSessionPeriod()).toBe(FIVE_MINUTES);
	});

	it('guesses the period from the most frequent gap when the host did not set one', () => {
		const model = new ChartBaseModel('candle');
		const start = 1_700_000_000_000;
		model.mainDataPoints = [0, 1, 2, 3].map(i => candle(start + i * GAP));

		model.recalculatePeriod();

		expect(model.period).toBe(GAP);
	});
});
