/*
 * Copyright (C) 2019 - 2025 Devexperts Solutions IE Limited
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
import { Observable, Subject, merge } from 'rxjs';
import { startWith, switchMap } from 'rxjs/operators';
import { CanvasAnimation } from '../../animation/canvas-animation';
import { CHART_UUID, CanvasBoundsContainer, CanvasElement } from '../../canvas/canvas-bounds-container';
import { CursorHandler } from '../../canvas/cursor.handler';
import { FullChartConfig, YAxisAlign } from '../../chart.config';
import { DrawingManager } from '../../drawers/drawing-manager';
import EventBus from '../../events/event-bus';
import { CrossEventProducerComponent } from '../../inputhandlers/cross-event-producer.component';
import { CanvasInputListenerComponent, Point } from '../../inputlisteners/canvas-input-listener.component';
import { CanvasModel } from '../../model/canvas.model';
import { ChartBaseElement, ChartEntity } from '../../model/chart-base-element';
import { ScaleModel } from '../../model/scale.model';
import { AtLeastOne } from '../../utils/object.utils';
import { uuid as generateUuid } from '../../utils/uuid.utils';
import { ChartBaseModel } from '../chart/chart-base.model';
import { createHighLowOffsetCalculator } from '../chart/data-series.high-low-provider';
import { ChartPanComponent } from '../pan/chart-pan.component';
import { BarResizerComponent, RESIZER_HIT_TEST_EXTENSION } from '../resizer/bar-resizer.component';
import {
	YExtentComponent,
	YExtentCreationOptions,
	createDefaultYExtentHighLowProvider,
} from './extent/y-extent-component';
import { PaneHitTestController } from './pane-hit-test.controller';
import { PaneComponent } from './pane.component';
import { Unsubscriber } from '../../utils/function.utils';
import { DataSeriesModel } from '../../model/data-series.model';
import { HitTestCanvasModel } from '../../model/hit-test-canvas.model';
import { firstOf, flatMap, lastOf } from '../../utils/array.utils';
import { ChartResizeHandler } from '../../inputhandlers/chart-resize.handler';
import { YAxisHoverState } from '../y_axis/y-axis.component';

export type MoveDataSeriesToPaneDirection = 'above' | 'below';

interface MoveDataSeriesToPaneOptions {
	paneUUID?: string;
	extent?: YExtentComponent;
	direction?: MoveDataSeriesToPaneDirection;
	align?: YAxisAlign;
	extentIdx?: number;
	// in some cases pane should not be deleted right after data series move,
	// because the next data series could be moved to it
	isForceKeepPane?: boolean;
	index?: number;
}

export class PaneManager extends ChartBaseElement {
	public panes: Record<string, PaneComponent> = {};
	public paneRemovedSubject: Subject<PaneComponent> = new Subject();
	public paneAddedSubject: Subject<Record<string, PaneComponent>> = new Subject();
	public hitTestController: PaneHitTestController;
	public dataSeriesAddedSubject: Subject<DataSeriesModel> = new Subject();
	public dataSeriesRemovedSubject: Subject<DataSeriesModel> = new Subject();
	/**
	 * Returns order of panes in the chart from top to bottom.
	 */
	public get panesOrder() {
		return this.canvasBoundsContainer.panesOrder;
	}
	constructor(
		private chartBaseModel: ChartBaseModel<'candle'>,
		private dynamicObjectsCanvasModel: CanvasModel,
		private userInputListenerComponents: ChartEntity[],
		private eventBus: EventBus,
		private mainScale: ScaleModel,
		private canvasBoundsContainer: CanvasBoundsContainer,
		private config: FullChartConfig,
		private canvasAnimation: CanvasAnimation,
		private canvasInputListener: CanvasInputListenerComponent,
		private drawingManager: DrawingManager,
		private cursorHandler: CursorHandler,
		private crossEventProducer: CrossEventProducerComponent,
		public chartPanComponent: ChartPanComponent,
		private mainCanvasModel: CanvasModel,
		private yAxisLabelsCanvasModel: CanvasModel,
		private hitTestCanvasModel: HitTestCanvasModel,
		private chartResizeHandler: ChartResizeHandler,
	) {
		super();
		this.hitTestController = new PaneHitTestController(this.panes, this.dynamicObjectsCanvasModel);

		const mainPane = this.createPane(CHART_UUID, {
			useDefaultHighLow: false,
			scale: this.mainScale,
		});
		mainPane.mainExtent.scale.autoScaleModel.setHighLowProvider(
			'series',
			createDefaultYExtentHighLowProvider(mainPane.mainExtent),
		);
		mainScale.autoScaleModel.setHighLowPostProcessor(
			'offsets',
			createHighLowOffsetCalculator(() => this.mainScale.getOffsets()),
		);
	}

	/**
	 * Panes and y-extents are activated by hand rather than registered as child entities, so disabling
	 * the pane manager (on chart destroy) disables them explicitly, the same way as `removePane` does.
	 * Otherwise a destroyed chart stays referenced from long-living subjects through their subscriptions.
	 * A plain deactivate/activate keeps the panes as they are: the subscriptions added in `createPane`
	 * are not re-created on activation.
	 */
	disable(): void {
		super.disable();
		Object.values(this.panes).forEach(pane => {
			pane.disable();
			pane.yExtentComponents.forEach(extent => extent.disable());
		});
	}

	private addBounds(uuid: string, order?: number): Unsubscriber {
		this.canvasBoundsContainer.addPaneBounds(uuid, order);
		return () => this.canvasBoundsContainer.removePaneBounds(uuid);
	}

	/**
	 * Adds a resizer to the canvas bounds container for the given uuid.
	 * @param {string} uuid - The uuid of the pane to which the resizer is to be added.
	 * @returns {BarResizerComponent} - The BarResizerComponent instance that was added to the userInputListenerComponents array.
	 */
	private addResizer(uuid: string) {
		const resizerHT = this.canvasBoundsContainer.getBoundsHitTest(CanvasElement.PANE_UUID_RESIZER(uuid), {
			extensionY: this.config.components.paneResizer.dragZone + RESIZER_HIT_TEST_EXTENSION,
		});
		const dragPredicate = () => this.chartBaseModel.mainVisualPoints.length !== 0;
		const dragTick = () => {
			this.canvasBoundsContainer.resizePaneVertically(uuid, this.canvasInputListener.getCurrentPoint().y);
			this.eventBus.fireDraw([this.mainCanvasModel.canvasId, 'dynamicObjectsCanvas']);
		};
		const resizerId = CanvasElement.PANE_UUID_RESIZER(uuid);
		const barResizerComponent = new BarResizerComponent(
			resizerId,
			() => this.canvasBoundsContainer.getBounds(resizerId),
			resizerHT,
			dragTick,
			dragPredicate,
			this.chartPanComponent,
			this.mainCanvasModel,
			this.drawingManager,
			this.canvasInputListener,
			this.canvasAnimation,
			this.config,
			this.canvasBoundsContainer,
			this.hitTestCanvasModel,
		);
		this.userInputListenerComponents.push(barResizerComponent);
		return barResizerComponent;
	}

	get yExtents(): YExtentComponent[] {
		return flatMap(Object.values(this.panes), c => c.yExtentComponents);
	}

	/**
	 * Sets the selected data series by its ID. If the ID is null, it clears the selected data series.
	 * @param {string | null} targetId - The ID or parent ID of the data series to select, or null to clear the selection.
	 * @returns {void}
	 */
	public setSelectedDataSeries(targetId: string | null): void {
		const dataSeries = targetId
			? this.hitTestController.allDataSeries.find(
					series => series.id === targetId || series.parentId === targetId,
				)
			: null;
		this.hitTestController.selectDataSeries(dataSeries ?? null);
	}

	/**
	 * Observes selected data series ID changes.
	 * @returns {Observable<string | null>} Observable that emits selected data series ID or null.
	 */
	public observeSelectedDataSeriesChanged(): Observable<string | null> {
		return this.hitTestController.observeSelectedDataSeriesChanged();
	}

	/**
	 * Emits the hover state of every y-axis of every pane.
	 * @returns {Observable<YAxisHoverState>} Observable that emits the hover state of every y-axis of every pane.
	 */
	public observeYAxisHover(): Observable<YAxisHoverState> {
		const panesChanged = merge(this.paneAddedSubject, this.paneRemovedSubject).pipe(startWith(null));
		const extentsChanged = panesChanged.pipe(
			switchMap(() =>
				merge(...Object.values(this.panes).map(pane => pane.yExtentComponentsChangedSubject)).pipe(
					startWith(null),
				),
			),
		);
		return extentsChanged.pipe(switchMap(() => merge(...this.yExtents.map(extent => extent.yAxis.hoverSubject))));
	}

	/**
	 * Returns the pane component that contains the given point.
	 * @param {Point} point - The point to check.
	 * @returns {PaneComponent | undefined} - The pane component that contains the point or undefined if no pane contains it.
	 */
	public getPaneIfHit(point: Point): PaneComponent | undefined {
		const panes = Object.values(this.panes);
		return panes.find(p =>
			this.canvasBoundsContainer.getBoundsHitTest(CanvasElement.PANE_UUID(p.uuid))(point.x, point.y),
		);
	}

	/**
	 * Creates sub-plot on the chart with y-axis
	 * @param uuid
	 * @param {AtLeastOne<YExtentCreationOptions>} options
	 * @returns
	 */
	public createPane(uuid = generateUuid(), options?: AtLeastOne<YExtentCreationOptions>): PaneComponent {
		if (this.panes[uuid] !== undefined) {
			return this.panes[uuid];
		}

		const paneComponent: PaneComponent = new PaneComponent(
			this.chartBaseModel,
			this.mainCanvasModel,
			this.yAxisLabelsCanvasModel,
			this.dynamicObjectsCanvasModel,
			this.hitTestController,
			this.config,
			this.mainScale,
			this.drawingManager,
			this.chartPanComponent,
			this.canvasInputListener,
			this.canvasAnimation,
			this.cursorHandler,
			this.eventBus,
			this.canvasBoundsContainer,
			uuid,
			this.dataSeriesAddedSubject,
			this.dataSeriesRemovedSubject,
			this.hitTestCanvasModel,
			this.chartResizeHandler,
			options,
		);

		// TODO: is resizer should be added always?
		if (this.config.components.paneResizer.visible) {
			paneComponent.addChildEntity(this.addResizer(uuid));
		}

		paneComponent.addSubscription(this.addBounds(uuid, options?.order));
		paneComponent.addSubscription(this.addCursors(uuid));
		paneComponent.addSubscription(this.crossEventProducer.subscribeMouseOverHT(uuid, paneComponent.ht));

		this.panes[uuid] = paneComponent;
		paneComponent.activate();
		this.recalculateState();
		paneComponent.mainExtent.scale.autoScale(true);
		this.paneAddedSubject.next(this.panes);
		return paneComponent;
	}

	/**
	 * Moves the canvas bounds container up by calling the movePaneUp method with the uuid of the current object.
	 * @returns {void}
	 */
	public movePaneUp(uuid: string): void {
		this.canvasBoundsContainer.movePaneUp(uuid);
	}

	/**
	 * Moves the canvas bounds container down by calling the movePaneDown method with the uuid of the current object.
	 * @returns {void}
	 */
	public movePaneDown(uuid: string): void {
		this.canvasBoundsContainer.movePaneDown(uuid);
	}

	/**
	 * Checks if the current pane can move up.
	 * @returns {boolean} - Returns true if the current pane can move up, otherwise false.
	 */
	public canMovePaneUp(uuid: string): boolean {
		const firstVisiblePane = firstOf(
			this.canvasBoundsContainer.panesOrder.filter(uuid => this.panes[uuid]?.visible ?? false),
		);
		return uuid !== firstVisiblePane && (this.panes[uuid]?.visible ?? false);
	}

	/**
	 * Checks if the current pane can move down.
	 *
	 * @returns {boolean} - Returns true if the current pane is not the last one in the canvasBoundsContainer, otherwise returns false.
	 */
	public canMovePaneDown(uuid: string): boolean {
		const lastVisiblePane = lastOf(
			this.canvasBoundsContainer.panesOrder.filter(uuid => this.panes[uuid]?.visible ?? false),
		);
		return uuid !== lastVisiblePane && (this.panes[uuid]?.visible ?? false);
	}

	/**
	 * Removes pane from the chart and all related components
	 * @param uuid
	 */
	public removePane(uuid: string) {
		const pane = this.panes[uuid];

		if (pane === undefined) {
			return;
		}

		this.paneRemovedSubject.next(pane);
		pane.disable();
		pane.yExtentComponents.forEach(yExtentComponent => yExtentComponent.disable());
		delete this.panes[uuid];
		this.recalculateState();
	}

	/**
	 * Hides a pane from the chart and all related components
	 */
	public hidePane(paneUUID: string) {
		const pane = this.panes[paneUUID];

		// hide pane only if we have more than one visible pane
		if (pane === undefined || !pane.visible) {
			return;
		}

		const paneResizerId = CanvasElement.PANE_UUID_RESIZER(paneUUID);
		const resizer = this.userInputListenerComponents.find(
			el => el instanceof BarResizerComponent && el.id === paneResizerId,
		);
		resizer?.disable();

		this.canvasBoundsContainer.hidePaneBounds(paneUUID);
		this.recalculateState();
	}

	/**
	 * Shows a pane, use if the pane is hidden
	 */
	public showPane(paneUUID: string) {
		const pane = this.panes[paneUUID];
		const paneResizerId = CanvasElement.PANE_UUID_RESIZER(paneUUID);

		if (pane === undefined || pane.visible) {
			return;
		}

		const resizer = this.userInputListenerComponents.find(
			el => el instanceof BarResizerComponent && el.id === paneResizerId,
		);
		resizer?.enable();

		this.canvasBoundsContainer.showPaneBounds(paneUUID);
		this.recalculateState();
	}

	/**
	 * Move data series to a certain pane, or create a new one if no pane is found
	 */
	public moveDataSeriesToPane(
		dataSeries: DataSeriesModel[],
		initialPane: PaneComponent,
		initialExtent: YExtentComponent,
		options: MoveDataSeriesToPaneOptions,
	) {
		const { paneUUID, extent, direction, align, extentIdx, isForceKeepPane, index = 0 } = options;
		const pane = paneUUID && this.panes[paneUUID];
		const initialYAxisState = align ? { ...initialExtent.yAxis.state, align } : undefined;
		const onNewScale = extentIdx && extentIdx > 0;

		if (!pane) {
			const order = direction && direction === 'above' ? index : index + 1;
			const newPane = this.createPane(paneUUID, {
				order,
				initialYAxisState,
				inverse: initialExtent.scale.state.inverse,
				lockToPriceRatio: initialExtent.scale.state.lockPriceToBarRatio,
			});
			newPane.moveDataSeriesToExistingExtentComponent(
				dataSeries,
				initialPane,
				initialExtent,
				newPane.mainExtent,
				isForceKeepPane,
			);
			!isForceKeepPane && initialPane.yExtentComponents.length === 0 && this.removePane(initialPane.uuid);
			return;
		}

		if (extent && !onNewScale) {
			pane.moveDataSeriesToExistingExtentComponent(dataSeries, initialPane, initialExtent, extent);
		} else {
			pane.moveDataSeriesToNewExtentComponent(
				dataSeries,
				initialPane,
				initialExtent,
				align ?? initialExtent.yAxis.state.align,
			);
		}
		!isForceKeepPane && initialPane.yExtentComponents.length === 0 && this.removePane(initialPane.uuid);
	}

	/**
	 * Adds cursors to the chart elements based on the provided uuid and cursor type.
	 * @private
	 * @param {string} uuid - The unique identifier for the chart element.
	 * @param {string} [cursor=this.config.components.chart.cursor] - The type of cursor to be added to the chart element.
	 * @returns {void}
	 */
	private addCursors(uuid: string, cursor: string = this.config.components.chart.cursor) {
		const pane = CanvasElement.PANE_UUID(uuid);
		const paneResizer = CanvasElement.PANE_UUID_RESIZER(uuid);

		this.cursorHandler.setCursorForCanvasEl(pane, cursor);
		this.config.components.paneResizer.visible &&
			this.cursorHandler.setCursorForCanvasEl(
				paneResizer,
				this.config.components.paneResizer.cursor,
				this.config.components.paneResizer.dragZone + RESIZER_HIT_TEST_EXTENSION,
			);

		return () => {
			this.cursorHandler.removeCursorForCanvasEl(pane);
			this.config.components.paneResizer.visible && this.cursorHandler.removeCursorForCanvasEl(paneResizer);
		};
	}

	/**
	 * Recalculates the zoom Y of all pane components and fires a draw event on the event bus.
	 * @function
	 * @name recalculateState
	 * @memberof PaneManager
	 * @returns {void}
	 */
	public recalculateState() {
		Object.values(this.panes).forEach(state => state.scale.recalculateZoomY());
		this.eventBus.fireDraw([this.mainCanvasModel.canvasId, 'dynamicObjectsCanvas']);
	}
}
