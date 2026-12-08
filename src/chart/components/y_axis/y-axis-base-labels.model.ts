/*
 * Copyright (C) 2019 - 2025 Devexperts Solutions IE Limited
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
import { merge } from 'rxjs';
import { filter, map, tap } from 'rxjs/operators';
import { NumericAxisLabel, NumericAxisLabelsGenerator } from '../labels_generator/numeric-axis-labels.generator';
import { CanvasBoundsContainer, CanvasElement } from '../../canvas/canvas-bounds-container';
import { ChartBaseElement } from '../../model/chart-base-element';
import { ScaleModel } from '../../model/scale.model';
import { uuid } from '../../utils/uuid.utils';
import { animationFrameThrottledPrior } from '../../utils/performance/request-animation-frame-throttle.utils';
import { isDiffersBy } from '../../utils/math.utils';
import { ChartResizeHandler } from '../../inputhandlers/chart-resize.handler';

// TODO rework, make this the source of Y labels for main chart
export class YAxisBaseLabelsModel extends ChartBaseElement {
	public labels: Array<NumericAxisLabel> = [];
	private prevYAxisHeight = 0;
	private animFrameId = `anim_cache_${uuid()}`;
	private labelsUpdatePending = false;

	constructor(
		private scale: ScaleModel,
		private labelsGenerator: NumericAxisLabelsGenerator,
		private canvasBoundsContainer: CanvasBoundsContainer,
		private paneUUID: string,
		private extentIdx: number,
		private chartResizeHandler: ChartResizeHandler,
	) {
		super();
	}

	/**
	 * This method is used to activate the component. It calls the parent's doActivate method and subscribes to the merge of these observables:
	 * - this.scale.yChanged
	 * - this.canvasBoundsContainer.observeBoundsChanged
	 * - this.chartResizeHandler.canvasResized, only when an update was skipped while the chart had no size
	 * The merge is used to update the labels of the component when the y-axis scale model changes, the canvas bounds change,
	 * or the chart gets its size back.
	 * If the height of the canvas bounds changes by more than 1.5 times the previous height, the labels cache is invalidated and the previous y-axis height is updated.
	 */
	protected doActivate() {
		super.doActivate();
		this.addRxSubscription(
			merge(
				this.scale.yChanged,
				this.canvasBoundsContainer
					.observeBoundsChanged(CanvasElement.PANE_UUID_Y_AXIS(this.paneUUID, this.extentIdx))
					.pipe(
						map(bounds => bounds.height),
						// do not recalculate height every time bounds is changed, recalculate only if it differs by 1.5 times
						filter(height => isDiffersBy(height, this.prevYAxisHeight, 1.5)),
						tap(height => {
							this.labelsGenerator.labelsCache.invalidate();
							this.prevYAxisHeight = height;
						}),
					),
				this.chartResizeHandler.canvasResized.pipe(filter(() => this.labelsUpdatePending)),
			).subscribe(() => this.updateLabels()),
		);
	}

	/**
	 * Generates new labels with labelsGenerator
	 * Then, it calls the updateYAxisWidth method to update the width of the y-axis.
	 */
	public recalculateLabels() {
		const labels = this.labelsGenerator.labelsCache.forceCalculateOrGet();
		this.labels = labels;
		animationFrameThrottledPrior(this.animFrameId, () => this.canvasBoundsContainer.updateYAxisWidths());
	}

	/**
	 * Updates the labels of the chart's y-axis by generating new numeric labels using the yAxisLabelsGenerator object.
	 * Then, it calls the updateYAxisWidth method to update the width of the y-axis.
	 */
	public updateLabels() {
		if (!this.chartResizeHandler.hasDrawableSize()) {
			this.labelsUpdatePending = true;
			return;
		}
		this.labelsUpdatePending = false;
		animationFrameThrottledPrior(this.animFrameId, () => {
			this.labels = this.labelsGenerator.generateNumericLabels();
			this.canvasBoundsContainer.updateYAxisWidths();
		});
	}
}
