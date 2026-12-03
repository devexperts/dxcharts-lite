/*
 * Copyright (C) 2019 - 2024 Devexperts Solutions IE Limited
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
import { Candle, generateCandleId } from '../../model/candle.model';
import { DataSeriesPoint } from '../../model/data-series.model';
import { Index, Timestamp } from '../../model/scaling/viewport.model';
import { lastOf } from '../../utils/array.utils';
import { extrapolateTimestampBeforeFirst } from '../../utils/candles.utils';
import { clampTimestamp } from '../../utils/timestamp.utils';

export const DEFAULT_PERIOD = 60; // 1 minute

export type FutureTimestampResolver = (lastTimestamp: Timestamp, offset: number, period: number) => Timestamp;

export const fakeCandle = (
	candles: Candle[],
	index: Index,
	period: number = DEFAULT_PERIOD,
	futureTimestampResolver?: FutureTimestampResolver,
): Candle => {
	const t = getTimestampOfIndex(candles, index, period, futureTimestampResolver);
	return {
		id: generateCandleId(t, t),
		hi: NaN,
		lo: NaN,
		open: NaN,
		close: NaN,
		timestamp: t,
		volume: NaN,
		expansion: true,
		idx: index,
	};
};

export const fakeDataPoint = (
	candles: DataSeriesPoint[],
	index: Index,
	period: number = DEFAULT_PERIOD,
): DataSeriesPoint => {
	const t = getTimestampOfIndex(candles, index, period);
	return {
		close: NaN,
		timestamp: t,
	};
};

/**
 * Returns the timestamp of a given index in an array of candles.
 * @param {Candle[]} candles - An array of candles.
 * @param {Index} index - The index of the candle to get the timestamp from.
 * @param {number} [period=DEFAULT_PERIOD] - The period of the candles in milliseconds.
 * @returns {Timestamp} The timestamp of the candle at the given index or 0 if the array is empty or the index is out of bounds.
 */
function getTimestampOfIndex(
	candles: DataSeriesPoint[],
	index: Index,
	period: number = DEFAULT_PERIOD,
	futureTimestampResolver?: FutureTimestampResolver,
): Timestamp {
	// Math.round: the chart-wide `round` helper truncates towards zero, which shifts every
	// out-of-range-to-the-left index by one candle
	const _index = Math.round(index);
	if (candles.length === 0) {
		return 0;
	}
	const lastCandle = lastOf(candles);
	// extrapolation far away from the data (or a host resolver) can produce a value no Date can hold,
	// such a timestamp breaks date formatting and gets persisted by whoever stores it, e.g. drawings
	if (_index >= candles.length && lastCandle) {
		return clampTimestamp(
			fakeTimestamp(lastCandle, candles.length - 1, _index, period, futureTimestampResolver),
			lastCandle.timestamp,
		);
	}
	if (_index < 0) {
		// history before the loaded range is as gapped as the loaded range itself; searchCandleIndex
		// maps timestamps back through the same grid so both directions stay in sync
		return clampTimestamp(extrapolateTimestampBeforeFirst(candles, _index, period), candles[0].timestamp);
	}
	return candles[_index]?.timestamp ?? 0;
}

const fakeTimestamp = (
	candle: DataSeriesPoint,
	candleIdx: Index,
	index: Index,
	period: number = DEFAULT_PERIOD,
	futureTimestampResolver?: FutureTimestampResolver,
): Timestamp => {
	const offset = index - (candleIdx ?? 0);
	return futureTimestampResolver
		? futureTimestampResolver(candle.timestamp, offset, period)
		: candle.timestamp + offset * period;
};
