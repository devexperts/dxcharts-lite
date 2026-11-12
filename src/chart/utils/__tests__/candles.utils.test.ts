/*
 * Copyright (C) 2019 - 2025 Devexperts Solutions IE Limited
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
import { Candle } from '../../model/candle.model';
import { DataSeriesPoint } from '../../model/data-series.model';
import { fakeCandle } from '../../components/chart/fake-candles';
import { searchCandleIndex } from '../candles.utils';

const point = (timestamp: number): DataSeriesPoint => ({ timestamp, close: 1 });

const candle = (timestamp: number): Candle => ({
	id: `${timestamp}`,
	close: 1,
	hi: 1,
	lo: 1,
	open: 1,
	timestamp,
	volume: 1,
});

describe('searchCandleIndex past the last candle', () => {
	const candles = [point(1_000), point(1_100)];
	const period = 100;

	it('counts periods linearly when no future projection is set', () => {
		const timestamp = fakeCandle([candle(1_000), candle(1_100)], 4, period).timestamp;

		expect(searchCandleIndex(timestamp, { extrapolate: true }, candles, period).index).toBe(4);
	});

	it('keeps the offset that a gapped future projection produced', () => {
		const project = (lastTimestamp: number, offset: number) =>
			offset <= 0 ? lastTimestamp : 50_000 + (offset - 1) * period;
		const timestamp = fakeCandle([candle(1_000), candle(1_100)], 4, period, project).timestamp;

		expect(
			searchCandleIndex(timestamp, { extrapolate: true, futureTimestampResolver: project }, candles, period)
				.index,
		).toBe(4);
	});

	it('steps to the next projected candle when the timestamp falls between slots', () => {
		const project = (lastTimestamp: number, offset: number) =>
			offset <= 0 ? lastTimestamp : 50_000 + (offset - 1) * period;

		expect(
			searchCandleIndex(50_050, { extrapolate: true, futureTimestampResolver: project }, candles, period).index,
		).toBe(3);
	});

	it('uses the future period instead of the series period', () => {
		const seriesPeriod = 5_000;
		const futurePeriod = 60_000;
		const timestamp = 1_100 + futurePeriod;

		expect(searchCandleIndex(timestamp, { extrapolate: true }, candles, seriesPeriod).index).toBe(13);
		expect(
			searchCandleIndex(timestamp, { extrapolate: true, futurePeriodMs: futurePeriod }, candles, seriesPeriod)
				.index,
		).toBe(2);
	});
});
