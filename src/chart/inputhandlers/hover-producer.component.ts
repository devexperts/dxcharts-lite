/*
 * Copyright (C) 2019 - 2025 Devexperts Solutions IE Limited
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
import { BehaviorSubject, merge } from 'rxjs';
import { filter, switchMap } from 'rxjs/operators';
import { CHART_UUID, CanvasBoundsContainer, CanvasElement } from '../canvas/canvas-bounds-container';
import { FullChartConfig } from '../chart.config';
import { ChartModel } from '../components/chart/chart.model';
import { PaneManager } from '../components/pane/pane-manager.component';
import { CanvasInputListenerComponent } from '../inputlisteners/canvas-input-listener.component';
import { CandleHover, CandleHoverProducerPart } from '../model/candle-hover';
import { ChartBaseElement } from '../model/chart-base-element';
import { CompareSeriesHover, CompareSeriesHoverProducerPart } from '../model/compare-series-hover';
import { DateTimeFormatter, recalculateXFormatter } from '../model/date-time.formatter';
import { ScaleModel } from '../model/scale.model';
import VisualCandle from '../model/visual-candle';
import { isMobile } from '../utils/device/browser.utils';
import { CrossEvent, CrossEventProducerComponent } from './cross-event-producer.component';
import { TimeZoneModel } from '../model/time-zone.model';
import { checkChartIsMoving, MainCanvasTouchHandler } from './main-canvas-touch.handler';

export interface BaseHover {
	readonly x: number;
	readonly y: number;
	readonly timestamp: number;
	readonly timeFormatted: string;
	readonly paneId: string;
}

export interface HoverParts {
	readonly candleHover: CandleHover | undefined;
	readonly compareSeriesHover: CompareSeriesHover[] | undefined;
	[key: string]: unknown;
}

export interface Hover extends BaseHover, HoverParts {}
export interface HoverProducerPart<T = unknown> {
	getData(hover: BaseHover): T | undefined;
}

export interface HoverProducerParts {
	candleHover: CandleHoverProducerPart;
	compareSeriesHover: CompareSeriesHoverProducerPart;
	[key: string]: HoverProducerPart;
}

type HoverProducerPartsEntries = [
	['candleHover', CandleHoverProducerPart],
	['compareSeriesHover', CompareSeriesHoverProducerPart],
	...[string, HoverProducerPart][],
];

/**
 * Produces the Hover event.
 * Hover is used for displaying values in legend and NOT related to displaying cross tool.
 */
export class HoverProducerComponent extends ChartBaseElement {
	public hoverSubject: BehaviorSubject<Hover | null> = new BehaviorSubject<Hover | null>(null);
	get hover(): Hover | null {
		return this.hoverSubject.getValue();
	}
	public longTouchActivatedSubject: BehaviorSubject<boolean> = new BehaviorSubject<boolean>(false);
	/**
	 * When true, mobile long-touch (e.g. 200ms) does not activate crosshair / disable pan.
	 */
	private longTouchCrosshairSuppressed = false;
	private hoverProducerParts: HoverProducerParts;

	xFormatter: DateTimeFormatter = () => '';
	constructor(
		private crossEventProducer: CrossEventProducerComponent,
		private scale: ScaleModel,
		private config: FullChartConfig,
		private chartModel: ChartModel,
		private canvasInputListener: CanvasInputListenerComponent,
		private canvasBoundsContainer: CanvasBoundsContainer,
		private paneManager: PaneManager,
		private timeZoneModel: TimeZoneModel,
		private mainCanvasTouchHandler: MainCanvasTouchHandler,
		private formatterFactory: (format: string) => (timestamp: number) => string,
	) {
		super();
		const candleHoverProducerPart = new CandleHoverProducerPart(this.chartModel);
		const compareSeriesHoverProducerPart = new CompareSeriesHoverProducerPart(this.chartModel);
		this.hoverProducerParts = {
			candleHover: candleHoverProducerPart,
			compareSeriesHover: compareSeriesHoverProducerPart,
		};
	}

	/**
	 * This method is responsible for activating the chart hover functionality. It subscribes to several observables to
	 * update the hover when the chart is updated or when the user interacts with it. It also handles special behavior
	 * for mobile devices, such as disabling panning and showing the cross tool on long touch.
	 *
	 * @protected
	 * @memberof ChartHover
	 * @returns {void}
	 */
	protected doActivate() {
		super.doActivate();
		this.addRxSubscription(
			// required for initial legend initialization, do not show cross tool
			this.chartModel.candlesSetSubject
				.pipe(
					// check the scale is valid before doing candle-based hover event
					switchMap(() => this.scale.initialViewportValidSubject.pipe(filter(Boolean))),
				)
				.subscribe(() => {
					// Keep crosstool under cursor on setData (e.g. Renko history prepend); otherwise snap legend to last candle
					if (!isMobile() && this.crossEventProducer.crossSubject.getValue() !== null) {
						this.fireLastCross();
						return;
					}
					const lastCandle = this.chartModel.getLastVisualCandle();
					lastCandle && this.createAndFireHoverFromCandle(lastCandle);
				}),
		);
		this.addRxSubscription(
			this.chartModel.candlesUpdatedSubject.subscribe(() => {
				const lastCandle = this.chartModel.getLastVisualCandle();
				if (this.hover === null || lastCandle === undefined) {
					return;
				}
				if (this.isHoverOnFormingOrFutureBar()) {
					this.updateHover(lastCandle);
					return;
				}
				// without a pointer the hover is a snapshot of the last candle, so it has to move to a newly added one,
				// otherwise it stays on the previous bar and stops following live updates
				if (!this.hasPointerHover()) {
					this.createAndFireHoverFromCandle(lastCandle);
				}
			}),
		);
		this.addRxSubscription(
			this.crossEventProducer.crossSubject.subscribe((cross: CrossEvent | null) => {
				if (cross === null) {
					this.hoverSubject.next(null);
				} else {
					this.createAndFireHover(cross);
				}
			}),
		);
		this.addRxSubscription(
			this.scale.xChanged.subscribe(() => {
				if (isMobile() && !this.longTouchActivatedSubject.getValue()) {
					return;
				}
				this.fireLastCross();
			}),
		);
		this.addRxSubscription(
			merge(
				this.chartModel.candlesSetSubject,
				this.chartModel.aggregationPeriodChangedSubject,
				this.timeZoneModel.observeTimeZoneChanged(),
			).subscribe(() => this.recalculateCrossToolXFormatter()),
		);
		//#region crosstool touch events, special handling for mobile
		this.addRxSubscription(
			this.canvasInputListener.observeTouchStart().subscribe(event => {
				this.crossEventProducer.crossToolTouchInfo.isCommonTap = true;
				const { clientX, clientY } = event.touches[0];
				const x = clientX - this.canvasBoundsContainer.canvasOnPageLocation.x;
				const y = clientY - this.canvasBoundsContainer.canvasOnPageLocation.y;

				// if common tap - fire hover
				if (!this.longTouchActivatedSubject.getValue()) {
					const pane = this.paneManager.getPaneIfHit({ x, y });
					if (pane) {
						this.createAndFireHover([x, y, pane.uuid]);
					}
				} else {
					// update crosstool placement coordinates
					this.crossEventProducer.crossToolTouchInfo.temp = { x, y };
				}
			}),
		);
		// on long touch - disable panning and show cross tool
		const hitTest = this.canvasBoundsContainer.getBoundsHitTest(CanvasElement.ALL_PANES);
		this.addRxSubscription(
			this.canvasInputListener.observeLongTouchStart(hitTest).subscribe(event => {
				if (this.longTouchCrosshairSuppressed) {
					return;
				}
				this.crossEventProducer.crossToolHover = null;
				this.crossEventProducer.crossToolTouchInfo.isCommonTap = false;
				// don't lock chart and show crosshair if chart is being moved, crosstool is not enabled or we do pinch event
				const longTouchCrosshairPredicate =
					this.mainCanvasTouchHandler.canvasTouchInfo.isMoving ||
					this.chartModel.config.components.crossTool.type === 'none' ||
					event.touches.length > 1;

				if (longTouchCrosshairPredicate) {
					return;
				}

				this.longTouchActivatedSubject.next(true);
				this.crossEventProducer.crossToolTouchInfo.isSet = false;

				const x = event.touches[0].clientX - this.canvasBoundsContainer.canvasOnPageLocation.x;
				const y = event.touches[0].clientY - this.canvasBoundsContainer.canvasOnPageLocation.y;

				this.crossEventProducer.crossToolTouchInfo.fixed = {
					x,
					y,
				};

				const paneId = this.paneManager.getPaneIfHit({ x, y })?.uuid || '';
				this.createAndFireHover([x, y, paneId]);
				this.crossEventProducer.crossSubject.next([x, y, paneId]);
				this.paneManager.chartPanComponent.setChartPanningOptions(false, false);
			}),
		);
		this.addRxSubscription(
			this.canvasInputListener.observeTouchEndDocument().subscribe(event => {
				const { clientX, clientY } = event.changedTouches[0];
				const { fixed, temp } = this.crossEventProducer.crossToolTouchInfo;

				const x = clientX - this.canvasBoundsContainer.canvasOnPageLocation.x;
				const y = clientY - this.canvasBoundsContainer.canvasOnPageLocation.y;

				// common tap without moving, hide crosstool
				if (
					this.crossEventProducer.crossToolTouchInfo.isCommonTap &&
					!checkChartIsMoving(x, temp.x, y, temp.y)
				) {
					this.resetCrossTool();
					return;
				}

				if (!this.longTouchActivatedSubject.getValue()) {
					return;
				}

				if (!this.crossEventProducer.crossToolTouchInfo.isSet) {
					this.crossEventProducer.crossToolTouchInfo.isSet = true;

					const crossToolHover = this.crossEventProducer.crossToolHover;
					const anchorX = crossToolHover?.x ?? x;
					const anchorY = crossToolHover?.y ?? y;
					this.crossEventProducer.crossToolTouchInfo.temp = {
						x: anchorX,
						y: anchorY,
					};
					this.crossEventProducer.crossToolTouchInfo.fixed = {
						x: anchorX,
						y: anchorY,
					};
					const paneId =
						crossToolHover?.paneId ?? this.paneManager.getPaneIfHit({ x: anchorX, y: anchorY })?.uuid ?? '';
					const hover = crossToolHover ?? this.hover;
					if (!hover) {
						return;
					}
					this.crossEventProducer.crossToolHover = {
						...hover,
						x: anchorX,
						y: anchorY,
						paneId,
					};
					this.crossEventProducer.crossSubject.next([anchorX, anchorY, paneId]);
				} else {
					const pane = this.crossEventProducer.crossToolHover?.paneId ?? 'CHART';
					const paneBounds = this.canvasBoundsContainer.getBounds(CanvasElement.PANE_UUID(pane));

					const paneYStart = paneBounds.y + 5;
					const paneYEnd = paneBounds.y + paneBounds.height - 5;

					const xDiff = x - temp.x;
					const yDiff = y - temp.y;

					const newX = fixed.x < 0 ? 0 : fixed.x > paneBounds.width ? paneBounds.width : (fixed.x += xDiff);
					const newY = fixed.y < paneYStart ? paneYStart : fixed.y > paneYEnd ? paneYEnd : (fixed.y += yDiff);
					this.crossEventProducer.crossToolTouchInfo.fixed = { x: newX, y: newY };
					this.crossEventProducer.crossToolTouchInfo.temp = { x: newX, y: newY };
					const hover = this.crossEventProducer.crossToolHover ?? this.hover;
					if (!hover) {
						return;
					}
					this.crossEventProducer.crossToolHover = {
						...hover,
						x: newX,
						y: newY,
						paneId: pane,
					};
					this.crossEventProducer.crossSubject.next([newX, newY, pane]);
				}
			}),
		);
		//#endregion
	}

	/**
	 * Recalculates the cross tool X formatter.
	 * @function
	 * @private
	 * @returns {void}
	 */
	private recalculateCrossToolXFormatter() {
		const xAxisLabelFormat = this.config.components.crossTool.xAxisLabelFormat;
		// Time-based charts format from the selected aggregation. The gap between sparse bars
		// can be longer than a day and would drop the time from an intraday label.
		const period = this.chartModel.isTimeBasedPeriod()
			? this.chartModel.getPeriod()
			: this.chartModel.getCandlePeriodWithFake();
		this.xFormatter = recalculateXFormatter(xAxisLabelFormat, period, this.formatterFactory);
	}

	/**
	 * Creates a hover object from a VisualCandle object.
	 * @param {VisualCandle} candle - The VisualCandle object to create the hover from.
	 * @returns {Hover | undefined} - The created hover object or undefined if the input is invalid.
	 */
	private createHoverFromCandle(candle: VisualCandle): Hover | undefined {
		const x = candle.xCenter(this.scale);
		const y = this.scale.toY(candle.close);
		return this.createHover(x, y, CHART_UUID);
	}

	/**
	 * Creates a hover object based on the provided x and y coordinates.
	 * @param {number} x - The x coordinate of the hover.
	 * @param {number} y - The y coordinate of the hover.
	 * @param {string} uuid
	 * @returns {Hover | undefined} - The hover object or undefined if there are no candles in the chart model.
	 * @todo Check if uuid is still useful here.
	 */
	public createHover(x: number, y: number, uuid: string): Hover | undefined {
		if (this.chartModel.getCandles().length === 0) {
			return;
		}

		const candle = this.chartModel.candleFromX(x, true);
		const timestamp = candle.timestamp;

		const hover: BaseHover = {
			x,
			y,
			timestamp,
			timeFormatted: this.xFormatter(timestamp),
			paneId: uuid,
		};
		// eslint-disable-next-line no-restricted-syntax
		const combinedHoverParts = (Object.entries(this.hoverProducerParts) as HoverProducerPartsEntries).reduce(
			(res, part) => ({ ...res, [part[0]]: part[1].getData(hover) }),
			// eslint-disable-next-line no-restricted-syntax
			{} as HoverParts,
		);
		return {
			...hover,
			...combinedHoverParts,
		};
	}

	/**
	 * Creates a hover from a VisualCandle object and fires it.
	 * @param {VisualCandle} candle - The VisualCandle object to create the hover from.
	 */
	createAndFireHoverFromCandle(candle: VisualCandle) {
		const hover = this.createHoverFromCandle(candle);
		this.fireHover(hover);
	}

	/**
	 * Refreshes hover data (candles, studies, etc.) for the current pointer position.
	 * Used when the last candle updates while the legend must stay aligned to crosshair X — not to the last candle center.
	 * Rebuilds from pointer x/y/paneId so future timestamps and study panes stay correct.
	 */
	updateHover(candle: VisualCandle) {
		if (!this.hover) {
			return;
		}
		const shouldKeepSetTouchCrosshair =
			isMobile() &&
			this.longTouchActivatedSubject.getValue() &&
			this.crossEventProducer.crossSubject.getValue() !== null;
		const crossToolHover = this.crossEventProducer.crossToolHover;
		const hoverX = shouldKeepSetTouchCrosshair ? (crossToolHover?.x ?? this.hover.x) : this.hover.x;
		const hoverY = shouldKeepSetTouchCrosshair ? (crossToolHover?.y ?? this.hover.y) : this.hover.y;
		const paneId = shouldKeepSetTouchCrosshair ? (crossToolHover?.paneId ?? this.hover.paneId) : this.hover.paneId;
		const hoveredCandle = this.chartModel.candleFromX(hoverX, true);
		const lastIdx = candle.candle.idx;
		const hoveredIdx = hoveredCandle.idx;
		if (
			lastIdx !== undefined &&
			hoveredIdx !== undefined &&
			hoveredIdx < lastIdx &&
			hoverX < candle.xStart(this.scale)
		) {
			return;
		}
		const updatedHover = this.createHover(hoverX, hoverY, paneId);
		if (updatedHover) {
			this.fireHover(updatedHover);
		}
	}

	/** The hover comes from a pointer (mouse or touch crosshair), not from the last candle snapshot. */
	private hasPointerHover(): boolean {
		return (
			this.crossEventProducer.crossSubject.getValue() !== null || this.crossEventProducer.crossToolHover !== null
		);
	}

	/** Crosshair on the forming bar or empty future slots — legend should track live last-bar updates. */
	private isHoverOnFormingOrFutureBar(): boolean {
		if (!this.hover) {
			return false;
		}
		const lastCandle = this.chartModel.getLastVisualCandle();
		if (!lastCandle) {
			return false;
		}
		const hoveredCandle = this.chartModel.candleFromX(this.hover.x, true);
		const lastIdx = lastCandle.candle.idx;
		const hoveredIdx = hoveredCandle.idx;
		return lastIdx !== undefined && hoveredIdx !== undefined && hoveredIdx >= lastIdx;
	}

	/**
	 * Creates a hover element at the specified coordinates and fires it with the option to show the cross tool
	 * @param {CrossEvent} [x,y] - The coordinates where the hover element will be created
	 * @param {boolean} [showCrossTool=true] - Whether to show the cross tool or not
	 * @returns {void}
	 */
	createAndFireHover([x, y, uuid]: CrossEvent) {
		const hover = this.createHover(x, y, uuid);
		this.fireHover(hover);
	}

	/**
	 * Private method that handles the hover event. If a hover event is provided, it sets the last hover to the provided hover.
	 * If the device is mobile and the cross tool type is not 'none', it sets the active candle to the hovered candle only when a long tap is detected.
	 * The showCrossToolOverride is set to true only when a long tap is detected on mobile devices, otherwise it is set to the value of showCrossTool parameter.
	 * Finally, it fires the EVENT_HOVER event with the provided hover and showCrossToolOverride.
	 * If no hover event is provided, it fires the EVENT_CLOSE_HOVER event.
	 *
	 * @param {Hover} [hover] - The hover event to handle.
	 * @returns {void}
	 */
	private fireHover(hover?: Hover) {
		if (hover) {
			// special handling for mobile
			// set active candle + show cross tool only when crosstool is active
			if (isMobile() && this.config.components.crossTool.type !== 'none') {
				const crossToolHover = this.crossEventProducer.crossToolHover;
				const candle = crossToolHover
					? crossToolHover.candleHover?.visualCandle.candle
					: hover.candleHover?.visualCandle.candle;
				candle && this.chartModel.mainCandleSeries.setActiveCandle(candle);
			}
			this.hoverSubject.next(hover);
		} else {
			this.crossEventProducer.fireCrossClose();
		}
	}

	/**
	 * Fires the last hover update if there is a last cross.
	 */
	public fireLastCross() {
		// fire last hover update
		const lastCross = this.crossEventProducer.crossSubject.getValue();
		if (lastCross) {
			this.createAndFireHover(lastCross);
		}
	}

	public setLongTouchCrosshairSuppressed(value: boolean): void {
		this.longTouchCrosshairSuppressed = value;
	}

	/**
	 * Resets the current crosshair/touch state back to the default mobile idle state.
	 */
	public resetCrossTool(clearMobile: boolean = false): void {
		this.paneManager.chartPanComponent.setChartPanningOptions(true, true);
		this.longTouchActivatedSubject.next(false);
		this.crossEventProducer.fireCrossClose();
		this.crossEventProducer.crossToolHover = null;
		this.crossEventProducer.crossToolTouchInfo.isSet = false;

		if (clearMobile) {
			this.crossEventProducer.crossToolTouchInfo.isCommonTap = false;
			this.crossEventProducer.crossToolTouchInfo.fixed = { x: 0, y: 0 };
			this.crossEventProducer.crossToolTouchInfo.temp = { x: 0, y: 0 };
		}
	}

	/**
	 * Registers a hover producer part with the given id.
	 *
	 * @param {string} id - The id of the hover producer part.
	 * @param {HoverProducerPart} hoverProducerPart - The hover producer part to register.
	 * @returns {void}
	 */
	registerHoverProducerPart(id: string, hoverProducerPart: HoverProducerPart): void {
		this.hoverProducerParts = {
			...this.hoverProducerParts,
			[id]: hoverProducerPart,
		};
	}

	/**
	 * Removes a hover producer part from the hoverProducerParts object.
	 * @param {string} id - The id of the hover producer part to be removed.
	 * @returns {void}
	 */
	unregisterHoverProducerPart(id: string): void {
		delete this.hoverProducerParts[id];
	}
}
