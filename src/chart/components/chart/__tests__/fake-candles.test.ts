/*
 * Copyright (C) 2019 - 2026 Devexperts Solutions IE Limited
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
import { Candle } from '../../../model/candle.model';
import { fakeCandle } from '../fake-candles';
import { MAX_TIMESTAMP, MIN_TIMESTAMP } from '../../../utils/timestamp.utils';

const candle = (timestamp: number): Candle => ({
	id: `${timestamp}`,
	close: 1,
	hi: 1,
	lo: 1,
	open: 1,
	timestamp,
	volume: 1,
});

describe('fakeCandle', () => {
	it('extrapolates future timestamps linearly by default', () => {
		const candles = [candle(1_000)];

		expect(fakeCandle(candles, 2, 100).timestamp).toBe(1_200);
	});

	it('uses the future timestamp resolver', () => {
		const candles = [candle(1_000)];
		const resolver = jest.fn(() => 2_000);

		expect(fakeCandle(candles, 2, 100, resolver).timestamp).toBe(2_000);
		expect(resolver).toHaveBeenCalledWith(1_000, 2, 100);
	});

	it('keeps future timestamps within the Date range', () => {
		const candles = [candle(1_000)];

		expect(fakeCandle(candles, 1e15, 1e9).timestamp).toBe(MAX_TIMESTAMP);
	});

	it('keeps a resolver result within the Date range', () => {
		const candles = [candle(1_000)];

		expect(fakeCandle(candles, 2, 100, () => 2.6e20).timestamp).toBe(MAX_TIMESTAMP);
		expect(fakeCandle(candles, 2, 100, () => NaN).timestamp).toBe(1_000);
	});

	it('keeps past timestamps within the Date range', () => {
		const candles = [candle(1_000), candle(1_100)];

		expect(fakeCandle(candles, -1e15, 1e9).timestamp).toBe(MIN_TIMESTAMP);
	});
});
