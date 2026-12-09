/*
 * Copyright (C) 2019 - 2025 Devexperts Solutions IE Limited
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
import { Subject } from 'rxjs';
import { Candle } from '../../model/candle.model';
import { DataSeriesPoint, VisualSeriesPoint } from '../../model/data-series.model';
import { Index, Timestamp } from '../../model/scaling/viewport.model';
import VisualCandle from '../../model/visual-candle';
import { CandleTimestampAnchor } from '../../chart.config';
import { autoDetectPeriod } from '../../utils/auto-period-detector.utils';
import { searchCandleIndex } from '../../utils/candles.utils';
import { FutureTimestampResolver } from './fake-candles';
import { fakeVisualCandle, fakeVisualPoint } from './fake-visual-candle';

export type BaseType = 'candle' | 'point';

type DataPoint<T extends BaseType> = T extends 'candle' ? Candle : DataSeriesPoint;
type VisualPoint<T extends BaseType> = T extends 'candle' ? VisualCandle : VisualSeriesPoint;
export interface PrependedCandlesData {
	prependedCandlesWidth: number;
	prependedCandles: Candle[];
}

/**
 * This model is an abstraction which describes manipulations tied to the main data series.
 * For example, all x-scale is based on the main data series. If we add a new data series, we need to match its coordinates to the main data series.
 */
export class ChartBaseModel<T extends BaseType = 'point'> {
	public mainDataPoints: DataPoint<T>[] = [];
	public mainVisualPoints: VisualPoint<T>[] = [];
	public readonly dataUpdatedSubject: Subject<void> = new Subject<void>();
	public readonly dataSetSubject: Subject<void> = new Subject<void>();
	public readonly dataRemovedSubject: Subject<void> = new Subject<void>();
	public readonly dataPrependSubject: Subject<PrependedCandlesData> = new Subject<PrependedCandlesData>();
	public readonly futureTimestampResolverChangedSubject: Subject<void> = new Subject<void>();

	/**
	 * Mean data point width in abstract units.
	 */
	public meanDataWidth = 1;

	/**
	 * Aggregation period in ms when the host has set one, otherwise the gap detected from timestamps.
	 * Session highlights and `getPeriod()` use this value.
	 */
	public period = 1;

	/**
	 * Aggregation period from the host. Kept across data updates so a sparse gap cannot replace it.
	 */
	private explicitPeriod?: number;

	/**
	 * Most frequent gap between bars. X-axis spacing uses this so fake candles stay on the
	 * timestamps the series actually has. The crosshair label uses `period` instead.
	 */
	private detectedPeriod?: number;

	public timeBasedPeriod = true;

	public candleTimestampAnchor: CandleTimestampAnchor = 'open';

	public futureTimestampResolver?: FutureTimestampResolver;

	constructor(public type: T) {}

	public setFutureTimestampResolver(resolver?: FutureTimestampResolver): void {
		this.futureTimestampResolver = resolver;
		this.futureTimestampResolverChangedSubject.next();
	}

	/**
	 * For given timestamp finds the closest candle in dataset.
	 * @param timestamp
	 */
	// TODO think how to make this function like candleFromX
	public dataFromTimestamp(
		timestamp: Timestamp,
		options: {
			extrapolate: boolean;
			isDaysPeriod?: boolean;
			futurePeriodMs?: number;
		} = { extrapolate: true },
		selectedDataPoints: DataPoint<T>[] = this.mainDataPoints,
	): VisualPoint<T> {
		const result = searchCandleIndex(
			timestamp,
			{
				...options,
				candleTimestampAnchor: this.candleTimestampAnchor,
				futureTimestampResolver: this.futureTimestampResolver,
			},
			selectedDataPoints,
			this.period,
		);
		return this.dataFromIdx(result.index);
	}

	/**
	 * Records the aggregation period from the host and uses it as `period`.
	 * The detected gap is remembered separately for axis formatting.
	 */
	public setPeriod(period: number): void {
		if (!(period > 0)) {
			return;
		}
		this.explicitPeriod = period;
		this.period = period;
	}

	/**
	 * Period for deciding which session a candle belongs to.
	 * The aggregation wins. Without one, the detected gap is used.
	 */
	public getSessionPeriod(): number {
		return this.explicitPeriod ?? this.period;
	}

	/**
	 * Most frequent gap between loaded bars. Falls back to `period` before any bars exist.
	 */
	public getDetectedPeriod(): number {
		return this.detectedPeriod ?? this.period;
	}

	/**
	 * Remembers the most frequent timestamp gap and keeps an explicit aggregation in `period`.
	 */
	recalculatePeriod() {
		const naivePeriod = autoDetectPeriod(this.mainDataPoints);
		if (naivePeriod) {
			this.detectedPeriod = naivePeriod;
		}
		if (this.explicitPeriod !== undefined) {
			this.period = this.explicitPeriod;
			return;
		}
		if (naivePeriod) {
			this.period = naivePeriod;
		}
	}

	/**
	 * For given index returns the closest visual candle, or fake candle with correct X coordinate.
	 * @param idx - index of candle
	 */
	public dataFromIdx(idx: Index): VisualPoint<T> {
		const vc = this.mainVisualPoints[idx];
		if (vc) {
			return vc;
		}
		// TODO think maybe to create fake candles in advance, maybe this will improve performance
		if (this.type === 'candle') {
			// TODO how to correctly infer type?
			return fakeVisualCandle(
				// @ts-ignore
				this.mainDataPoints,
				// @ts-ignore
				this.mainVisualPoints,
				this.meanDataWidth,
				idx,
				this.period,
				this.futureTimestampResolver,
			);
		} else {
			// @ts-ignore
			return fakeVisualPoint(this.mainDataPoints, this.mainVisualPoints, this.meanDataWidth, idx, this.period);
		}
	}
}
