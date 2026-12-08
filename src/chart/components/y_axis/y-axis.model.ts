/*
 * Copyright (C) 2019 - 2025 Devexperts Solutions IE Limited
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
import { CanvasBoundsContainer } from '../../canvas/canvas-bounds-container';
import { YAxisWidthContributor } from '../../canvas/y-axis-bounds.container';
import { YAxisConfig } from '../../chart.config';
import EventBus from '../../events/event-bus';
import { ChartResizeHandler } from '../../inputhandlers/chart-resize.handler';
import { CanvasModel } from '../../model/canvas.model';
import { ChartBaseElement } from '../../model/chart-base-element';
import { DataSeriesModel } from '../../model/data-series.model';
import { ScaleModel } from '../../model/scale.model';
import { NumericYAxisLabelsGenerator } from './numeric-y-axis-labels.generator';
import { FancyYAxisLabelsModel } from './price_labels/y-axis-labels.model';
import { YAxisBaseLabelsModel } from './y-axis-base-labels.model';

export class YAxisModel extends ChartBaseElement {
	labelsGenerator: NumericYAxisLabelsGenerator;
	baseLabelsModel: YAxisBaseLabelsModel;
	fancyLabelsModel: FancyYAxisLabelsModel;

	constructor(
		private paneUUID: string,
		eventBus: EventBus,
		private state: YAxisConfig,
		private canvasBoundsContainer: CanvasBoundsContainer,
		canvasModel: CanvasModel,
		scale: ScaleModel,
		valueFormatter: (value: number) => string,
		dataSeriesProvider: () => DataSeriesModel | undefined,
		public extentIdx: number,
		chartResizeHandler: ChartResizeHandler,
	) {
		super();
		this.labelsGenerator = new NumericYAxisLabelsGenerator(
			null,
			dataSeriesProvider,
			scale,
			valueFormatter,
			() => this.state.type,
			state.labelHeight,
			state,
		);
		this.baseLabelsModel = new YAxisBaseLabelsModel(
			scale,
			this.labelsGenerator,
			this.canvasBoundsContainer,
			paneUUID,
			extentIdx,
			chartResizeHandler,
		);
		this.addChildEntity(this.baseLabelsModel);
		this.fancyLabelsModel = new FancyYAxisLabelsModel(
			eventBus,
			scale,
			canvasBoundsContainer,
			state,
			canvasModel,
			paneUUID,
			() => this.canvasBoundsContainer.updateYAxisWidths(),
			chartResizeHandler,
		);
		this.addChildEntity(this.fancyLabelsModel);
	}

	protected doActivate(): void {
		const contributor: YAxisWidthContributor = {
			getLargestLabel: () =>
				this.labelsGenerator
					.generateNumericLabels()
					.map(label => label.text)
					.concat(
						this.fancyLabelsModel.orderedLabels
							.flatMap(l => l.labels)
							.filter(l => !l.ignoreForAxisWidth)
							.map(l => l.labelText),
					)
					.reduce(
						(maxLengthText, label) => (label.length > maxLengthText.length ? label : maxLengthText),
						'',
					),
			getYAxisIndex: () => this.extentIdx,
			getYAxisState: () => this.state,
			getPaneUUID: () => this.paneUUID,
		};
		this.canvasBoundsContainer.yAxisBoundsContainer.registerYAxisWidthContributor(contributor);
		this.addSubscription(() =>
			this.canvasBoundsContainer.yAxisBoundsContainer.removeYAxisWidthContributor(contributor),
		);
	}
}
