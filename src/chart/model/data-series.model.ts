/*
 * Copyright (C) 2019 - 2025 Devexperts Solutions IE Limited
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
import { animationFrameScheduler } from 'rxjs';
import { distinctUntilChanged, map, throttleTime } from 'rxjs/operators';
import { YExtentComponent } from '../components/pane/extent/y-extent-component';
import { DataSeriesYAxisLabelsProvider } from '../components/y_axis/price_labels/data-series-y-axis-labels.provider';
import { LabelsGroups } from '../components/y_axis/price_labels/y-axis-labels.model';
import { binarySearch, create2DArray, lastOf, slice2DArray } from '../utils/array.utils';
import { floorToDPR } from '../utils/device/device-pixel-ratio.utils';
import { MathUtils } from '../utils/math.utils';
import { merge } from '../utils/merge.utils';
import { AtLeastOne, cloneUnsafe } from '../utils/object.utils';
import { ChartBaseElement } from './chart-base-element';
import { DataSeriesView } from './data-series-view';
import {
	DEFAULT_DATA_SERIES_CONFIG,
	DataSeriesConfig,
	DataSeriesPaintConfig,
	DataSeriesType,
} from './data-series.config';
import { HighLowWithIndex, ScaleModel } from './scale.model';
import { HighLowProvider } from './scaling/auto-scale.model';
import { Index, Pixel, Unit, Viewable } from './scaling/viewport.model';
import { ONE_FRAME_MS } from '../utils/numeric-constants.utils';

/**
 * Properties are named in order to match VisualCandle interface
 */
export class VisualSeriesPoint {
	constructor(
		public centerUnit: Unit,
		public close: Unit,
	) {}
	/**
	 * returns y coordinate in pixels
	 */
	y(viewable: Viewable): Pixel {
		return floorToDPR(viewable.toY(this.close));
	}
	/**
	 * returns x coordinate in pixels
	 */
	x(viewable: Viewable): Pixel {
		return viewable.toX(this.centerUnit);
	}

	clone(): VisualSeriesPoint {
		return new VisualSeriesPoint(this.centerUnit, this.close);
	}
}

export interface DataSeriesPoint {
	timestamp: number;
	close: Unit;
}

export interface DataSeriesViewportIndexes {
	dataIdxStart: Index;
	dataIdxEnd: Index;
}

/**
 * DataSeriesModel represents single time series chart.
 * Usually data source is presented as a one-dimension array, but here it can be presented as two-dimension array
 * If the data is presented as two-dim array when every data array will be drawn as a separate time-series
 * For example, linear chart type will be drawn with gaps on the chart
 */
export class DataSeriesModel<
	D extends DataSeriesPoint = DataSeriesPoint,
	V extends VisualSeriesPoint = VisualSeriesPoint,
	C extends DataSeriesConfig = DataSeriesConfig,
> extends ChartBaseElement {
	public name: string = '';

	// selected by external source e.g. click on the series
	public selected = false;
	// pointer is over the series itself, resolved by the hit test
	public hovered = false;
	// highlighted from external source e.g. hover on different chart component
	public externallyHighlighted = false;
	public yAxisLabelProvider: DataSeriesYAxisLabelsProvider;
	public readonly config: C;
	public scale: ScaleModel;
	public view: DataSeriesView;
	protected _dataPoints: D[][] = [];
	public pricePrecisions = [2];
	/**
	 * Should be used for paint tools like rectangular drawing or diff cloud
	 */
	public linkedDataSeriesModels: DataSeriesModel<D, V, C>[] = [];

	// provides high-low regarding axis type
	public highLowProvider: HighLowProvider;

	/**
	 * Series is painted in its highlighted state while either the series itself or highlighted externally.
	 * Selected series takes precedence over external highlighting and series hover.
	 */
	get highlighted(): boolean {
		return this.selected || this.externallyHighlighted || this.hovered;
	}

	get dataPoints2D(): D[][] {
		return this._dataPoints;
	}

	get dataPoints(): D[] {
		return this._dataPointsFlat;
	}

	protected _dataPointsFlat: D[] = [];

	set dataPoints(points: D[][] | D[]) {
		// createTwoDimArray here and below is needed to support two-dimension arrays
		this._dataPoints = create2DArray(points);
		this._dataPointsFlat = this._dataPoints.flat();
		this.visualPoints = this._toVisualPoints(this._dataPoints);
	}

	protected _visualPoints: V[][] = [];
	protected _visualPointsFlat: V[] = [];

	// start/end data index in viewport
	dataIdxStart: Index = 0;
	dataIdxEnd: Index = 0;

	get visualPoints(): V[] {
		return this._visualPointsFlat;
	}

	get visualPoints2D(): V[][] {
		return this._visualPoints;
	}

	set visualPoints(points: V[][] | V[]) {
		this._visualPoints = create2DArray(points);
		this._visualPointsFlat = this._visualPoints.flat();
	}

	constructor(
		public extentComponent: YExtentComponent,
		public id: string,
		public htId: number,
		public parentId?: number | string,
		_config?: AtLeastOne<C>,
	) {
		super();
		const config = _config ?? cloneUnsafe(DEFAULT_DATA_SERIES_CONFIG);
		this.config = merge(config, DEFAULT_DATA_SERIES_CONFIG);
		this.scale = extentComponent.scale;
		this.view = new DataSeriesView(
			this,
			this.scale,
			() => this.extentComponent.yAxis.getAxisType(),
			idx => this.getBaseline(idx),
			() => this.extentComponent.getLogLinearThreshold(),
		);
		this.yAxisLabelProvider = new DataSeriesYAxisLabelsProvider(
			this,
			this.config,
			extentComponent.getYAxisBounds,
			extentComponent.yAxis?.state,
		);
		this.highLowProvider = createDataSeriesModelHighLowProvider(this);
		extentComponent.addDataSeries(this);
		this.activate();
	}

	protected doActivate(): void {
		this.addRxSubscription(
			this.scale.xChanged
				.pipe(
					throttleTime(ONE_FRAME_MS, animationFrameScheduler, { trailing: true, leading: true }),
					map(() => this.calculateDataViewportIndexes(this.scale.xStart, this.scale.xEnd)),
					distinctUntilChanged(
						(prev, curr) => prev.dataIdxStart === curr.dataIdxStart && prev.dataIdxEnd === curr.dataIdxEnd,
					),
				)
				.subscribe(() => {
					this.recalculateDataViewportIndexes(this.scale.xStart, this.scale.xEnd);
				}),
		);
		this.addRxSubscription(
			this.scale.scaleInversedSubject.subscribe(() => {
				this.recalculateVisualPoints();
				this.extentComponent.dynamicObjectsCanvasModel.fireDraw();
			}),
		);
	}

	/**
	 * Sets the data points and recalculates internal state
	 * @param {DataSeriesPoint[][] | DataSeriesPoint[]} points - The data points to set for the model. Can be an array of arrays or a single array.
	 * @returns {void}
	 */
	public setDataPoints(points: D[][] | D[]) {
		this.dataPoints = points;
		this.extentComponent.paneComponent.updateView();
	}

	/**
	 * Returns the paint configuration object for a specific series part, or the default paint configuration object
	 * if the specified series part is not defined in the current DataSeriesView configuration.
	 *
	 * @param {number} seriesPart - The index of the series part to get the paint configuration for.
	 * @returns {DataSeriesPaintConfig} The paint configuration object for the specified series part, or the default paint configuration object.
	 */
	public getPaintConfig = (seriesPart: number): DataSeriesPaintConfig => {
		return this.config.paintConfig[seriesPart] ?? this.config.paintConfig[0];
	};

	protected _toVisualPoints(data: D[][]): V[][] {
		return data.map(d => this.toVisualPoints(d));
	}

	/**
	 * Moves the DataSeriesModel to the given extent.
	 * @param extent
	 */
	public moveToExtent(extent: YExtentComponent) {
		const prevExtent = { ...this.extentComponent };
		this.extentComponent.removeDataSeries(this);
		this.extentComponent = extent;
		this.scale = extent.scale;
		this.view = new DataSeriesView(
			this,
			this.scale,
			() => this.extentComponent.yAxis.getAxisType(),
			idx => this.getBaseline(idx),
			() => this.extentComponent.getLogLinearThreshold(),
		);
		this.yAxisLabelProvider.yAxisBoundsProvider = extent.getYAxisBounds;
		this.yAxisLabelProvider.axisState = extent.yAxis?.state;
		// move data series labels
		const prevExtentMainLabels = prevExtent.yAxis.model.fancyLabelsModel.labelsProviders[LabelsGroups.MAIN];
		const dataSeriesLabelsId =
			prevExtentMainLabels && Object.keys(prevExtentMainLabels).find(p => this.parentId && p === this.parentId);
		const currentMainLabels = this.extentComponent.yAxis.model.fancyLabelsModel.labelsProviders[LabelsGroups.MAIN];
		if (dataSeriesLabelsId) {
			const labelsProvider = prevExtentMainLabels[dataSeriesLabelsId];
			labelsProvider.yAxisBoundsProvider = extent.getYAxisBounds;
			// main group is not created yet (new extent without labels) or main group exists but no data series labels so far
			if (!currentMainLabels || (currentMainLabels && !currentMainLabels[dataSeriesLabelsId])) {
				// create new data series labels group on the new extent
				this.extentComponent.yAxis.model.fancyLabelsModel.registerYAxisLabelsProvider(
					LabelsGroups.MAIN,
					labelsProvider,
					dataSeriesLabelsId,
				);
				// remove labels from previous extent
				prevExtent.yAxis.model.fancyLabelsModel.unregisterYAxisLabelsProvider(
					LabelsGroups.MAIN,
					dataSeriesLabelsId,
				);
			}
		}
		// shut down old subscriptions
		this.deactivate();
		// and apply new ones (with updated scaleModel)
		this.activate();
		extent.addDataSeries(this);
	}

	/**
	 * Transforms the given array of data points of type D into an array of visual points of type V.
	 * Each visual point object contains a centerUnit property with the index of the point in the input array,
	 * and a close property with the close value of the point.
	 *
	 * @param {D[]} data - The array of data points to transform into visual points.
	 * @returns {V[]} An array of visual points, each with a centerUnit and close property.
	 */
	public toVisualPoints(data: D[]): V[] {
		// @ts-ignore
		return data.map((point, idx) => ({ centerUnit: idx, close: point.close }));
	}

	public setType(type: DataSeriesType) {
		this.config.type = type;
		this.extentComponent.dynamicObjectsCanvasModel.fireDraw();
	}

	/**
	 * Recalculates the visual points of the DataSeriesView based on the current data points.
	 * The visual points are stored in the visualPoints property of the DataSeriesView.
	 * Should be called 1 time when data are set / updated to chart.
	 */
	recalculateVisualPoints() {
		this.visualPoints = this._toVisualPoints(this.dataPoints2D);
	}

	/**
	 * Recalculates the indexes of the start and end points of the data viewport,
	 * based on the current xStart and xEnd values of the scale model, or on the given xStart and xEnd parameters.
	 *
	 * @param {number} [xStart=this.scale.xStart] - The start value of the viewport on the x-axis. Defaults to the current xStart value of the scale model.
	 * @param {number} [xEnd=this.scale.xEnd] - The end value of the viewport on the x-axis. Defaults to the current xEnd value of the scale model.
	 */
	public recalculateDataViewportIndexes(xStart = this.scale.xStart, xEnd = this.scale.xEnd) {
		const { dataIdxStart, dataIdxEnd } = this.calculateDataViewportIndexes(xStart, xEnd);
		this.dataIdxStart = dataIdxStart;
		this.dataIdxEnd = dataIdxEnd;
	}

	/**
	 * Calculates and returns the indexes of the start and end points of the data viewport,
	 * based on the given start and end units on the x-axis.
	 *
	 * @param {Unit} xStart - The start value of the viewport on the x-axis.
	 * @param {Unit} xEnd - The end value of the viewport on the x-axis.
	 * @returns {DataSeriesViewportIndexes} An object containing the calculated start and end indexes of the data viewport.
	 */
	public calculateDataViewportIndexes(xStart: Unit, xEnd: Unit): DataSeriesViewportIndexes {
		const dataIdxStart = binarySearch(this.visualPoints, xStart, (i: V) => i.centerUnit).index;
		const dataIdxEnd = binarySearch(this.visualPoints, xEnd, (i: V) => i.centerUnit).index;
		return {
			dataIdxStart,
			dataIdxEnd,
		};
	}

	/**
	 * Formats the given numerical value using the default value formatter.
	 *
	 * @param {number} value - The numerical value to be formatted.
	 * @returns {string} The formatted value as a string.
	 */
	public valueFormatter(value: number) {
		return this.extentComponent.formatters.regular(value);
	}

	/**
	 * Returns the series whose visual points define the percent scale baseline of this series.
	 * Override it to measure this series against another one, e.g. an overlay against the main series.
	 * Indexes passed to {@link getBaseline} refer to the visual points of the returned series.
	 *
	 * @returns {DataSeriesModel} The series providing the baseline, this series by default.
	 */
	public getBaselineSeries = (): DataSeriesModel => this;

	/**
	 * Returns the close value of the baseline series visual point at the given index, or 1 if the visual point is not defined.
	 * The index defaults to the data index start of the baseline series.
	 *
	 * @param {number} [idx] - The index of the visual point to retrieve the close value for.
	 * @returns {Unit} The close value of the visual point at the given index, or 1 if the visual point is not defined.
	 */
	public getBaseline = (idx?: Index): Unit => {
		const baselineSeries = this.getBaselineSeries();
		if (baselineSeries !== this) {
			return baselineSeries.getBaseline(idx);
		}
		const close = this.visualPoints[idx ?? this.dataIdxStart]?.close;
		return close && close >= 0 ? close : 1;
	};

	/**
	 * Returns the string representation of the close value of the given visual point.
	 *
	 * @param {VisualSeriesPoint} point - The visual point to get the string representation of the close value for.
	 * @returns {string} The string representation of the close value of the given visual point.
	 */
	public getTextForPoint = (point: VisualSeriesPoint): string => `${point.close}`;

	/**
	 * Returns a two-dimensional array of the visual points in the viewport of the DataSeriesView.
	 * The viewport range can be customized by providing start and end units on the x-axis.
	 * If start or end units are not provided, the current viewport range of the DataSeriesView is used.
	 *
	 * @param {number} [xStart] - The start value of the viewport range on the x-axis.
	 * @param {number} [xEnd] - The end value of the viewport range on the x-axis.
	 * @returns {V[][]} A two-dimensional array of the visual points in the viewport of the DataSeriesView.
	 */
	public getSeriesInViewport(xStart?: number, xEnd?: number): V[][] {
		let dataIdxStart = this.dataIdxStart;
		let dataIdxEnd = this.dataIdxEnd;
		if (xEnd !== undefined && xStart !== undefined) {
			const res = this.calculateDataViewportIndexes(xStart, xEnd);
			dataIdxStart = res.dataIdxStart;
			dataIdxEnd = res.dataIdxEnd;
		}
		return slice2DArray(this.visualPoints2D, dataIdxStart, dataIdxEnd);
	}

	/**
	 * Returns last visible on the screen data series value
	 * @param seriesIndex
	 */
	public getLastVisualSeriesPoint = (): V | undefined => {
		const points = this.visualPoints;
		if (points.length === 0) {
			return undefined;
		}

		return points[this.dataIdxEnd];
	};

	/**
	 * Return last overall data series value (even if not visible)
	 * @param seriesIndex
	 */
	public getLastDataSeriesPoint = (): V | undefined => {
		const points = this.visualPoints;
		return lastOf(points);
	};
}

export const calculateDataSeriesHighLow = (visualCandles: VisualSeriesPoint[]): HighLowWithIndex => {
	const result = {
		high: Number.MIN_SAFE_INTEGER,
		low: Number.MAX_SAFE_INTEGER,
		highIdx: 0,
		lowIdx: 0,
	};
	for (let i = 0; i < visualCandles.length; i++) {
		const candle = visualCandles[i];
		if (candle.close > result.high) {
			result.high = candle.close;
			result.highIdx = i;
		}
		if (candle.close < result.low) {
			result.low = candle.close;
			result.lowIdx = i;
		}
	}
	return result;
};

const createDataSeriesModelHighLowProvider = (dataSeries: DataSeriesModel): HighLowProvider => ({
	isHighLowActive: () => dataSeries.config.highLowActive && dataSeries.config.visible,
	calculateHighLow: state => {
		const highLow = calculateDataSeriesHighLow(dataSeries.getSeriesInViewport(state?.xStart, state?.xEnd).flat());
		return {
			...highLow,
			high: dataSeries.view.toAxisUnits(highLow.high),
			low: dataSeries.view.toAxisUnits(highLow.low),
		};
	},
});

export const defaultValueFormatter = (value: number) => {
	const DEFAULT_PRECISION = 5;

	const calcFraction = (val: number): number => Math.ceil(Math.log(Math.abs(val)) * Math.LOG10E);
	const calcPrecision = (val: number, maxPrecision: number = DEFAULT_PRECISION): number =>
		Math.max(0, maxPrecision - Math.max(0, calcFraction(val)));

	const resPrecision = calcPrecision(value);
	return MathUtils.makeDecimal(value, resPrecision);
};
