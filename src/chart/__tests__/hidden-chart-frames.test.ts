/*
 * Copyright (C) 2019 - 2026 Devexperts Solutions IE Limited
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
import './env';
import { createChart } from '../../index';
import { Candle } from '../model/candle.model';
import { CanvasModel } from '../model/canvas.model';
import { animationFrameThrottledPrior } from '../utils/performance/request-animation-frame-throttle.utils';

interface Size {
	width: number;
	height: number;
}

const VISIBLE_SIZE: Size = { width: 800, height: 600 };
const HIDDEN_SIZE: Size = { width: 0, height: 0 };
const QUOTES_COUNT = 20;
const JUMPED_CLOSE = 10_200;
const SETTLE_MS = 50;
const MAX_FRAMES_TO_FLUSH = 20;

const candle = (timestamp: number, close: number): Candle => ({
	id: `${timestamp}`,
	hi: close,
	lo: close,
	open: close,
	close,
	timestamp,
	volume: 1,
});

const settle = () => new Promise(done => setTimeout(done, SETTLE_MS));

describe('chart hidden by the host (zero size)', () => {
	const elementSize: Size = { ...VISIBLE_SIZE };
	const frameQueue: FrameRequestCallback[] = [];
	let requestFrame: jest.SpiedFunction<typeof window.requestAnimationFrame>;
	let clearCanvas: jest.SpiedFunction<CanvasModel['clear']>;

	const runFrames = () => {
		for (let i = 0; i < MAX_FRAMES_TO_FLUSH && frameQueue.length > 0; i++) {
			frameQueue.splice(0).forEach(callback => callback(i));
		}
	};

	const setElementSize = (size: Size) => {
		elementSize.width = size.width;
		elementSize.height = size.height;
	};

	const createVisibleChart = () => {
		const chart = createChart(document.createElement('div'));
		chart.setData({ candles: [candle(1_000, 100), candle(2_000, 101), candle(3_000, 102)] });
		chart.chartResizeHandler.fireUpdates();
		runFrames();
		return chart;
	};

	const resize = (chart: ReturnType<typeof createChart>, size: Size) => {
		setElementSize(size);
		animationFrameThrottledPrior(`test_resize_${chart.id}`, () => chart.chartResizeHandler.fireUpdates());
		runFrames();
	};

	const sendQuotes = (chart: ReturnType<typeof createChart>) => {
		for (let i = 1; i <= QUOTES_COUNT; i++) {
			chart.data.updateLastCandle(candle(3_000, 102 + i / 100));
		}
	};

	beforeEach(() => {
		setElementSize(VISIBLE_SIZE);
		jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
			x: 0,
			y: 0,
			top: 0,
			left: 0,
			width: elementSize.width,
			height: elementSize.height,
			right: elementSize.width,
			bottom: elementSize.height,
			toJSON: () => ({}),
		}));
		requestFrame = jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
			frameQueue.push(callback);
			return frameQueue.length;
		});
		clearCanvas = jest.spyOn(CanvasModel.prototype, 'clear');
	});

	afterEach(() => {
		runFrames();
		jest.restoreAllMocks();
	});

	it('keeps scheduling frames and repainting on live quotes while visible', async () => {
		const chart = createVisibleChart();
		requestFrame.mockClear();
		clearCanvas.mockClear();

		sendQuotes(chart);
		await settle();
		runFrames();

		expect(requestFrame).toHaveBeenCalled();
		expect(clearCanvas).toHaveBeenCalled();
		chart.destroy();
	});

	it('schedules no frames and clears no canvas on live quotes while it has zero size', async () => {
		const chart = createVisibleChart();
		resize(chart, HIDDEN_SIZE);
		await settle();
		runFrames();
		requestFrame.mockClear();
		clearCanvas.mockClear();

		sendQuotes(chart);
		await settle();
		runFrames();

		expect(requestFrame).not.toHaveBeenCalled();
		expect(clearCanvas).not.toHaveBeenCalled();
		chart.destroy();
	});

	it('repaints and recalculates y-axis labels and width once it gets its size back', async () => {
		const chart = createVisibleChart();
		resize(chart, HIDDEN_SIZE);
		sendQuotes(chart);
		await settle();
		runFrames();
		const recalculateLabels = jest.spyOn(chart.yAxis.model.fancyLabelsModel, 'recalculateLabels');
		const generateBaseLabels = jest.spyOn(chart.yAxis.model.labelsGenerator, 'generateNumericLabels');
		const updateYAxisWidths = jest.spyOn(chart.canvasBoundsContainer, 'updateYAxisWidths');
		clearCanvas.mockClear();

		resize(chart, VISIBLE_SIZE);
		await settle();
		runFrames();

		const clearedCanvases = clearCanvas.mock.contexts;
		expect(clearedCanvases).toContain(chart.mainCanvasModel);
		expect(clearedCanvases).toContain(chart.dynamicObjectsCanvasModel);
		expect(recalculateLabels).toHaveBeenCalled();
		expect(generateBaseLabels).toHaveBeenCalled();
		expect(updateYAxisWidths).toHaveBeenCalled();
		chart.destroy();
	});

	it('repaints the plot area after the y-axis gets wider for a price that moved while hidden', async () => {
		const chart = createVisibleChart();
		chart.navigationMapComponent.navigationMapMoveHandler.deactivate();
		const bounds = chart.canvasBoundsContainer;
		const widthBefore = bounds.yAxisWidths.right[0];
		resize(chart, HIDDEN_SIZE);
		chart.data.updateLastCandle(candle(3_000, JUMPED_CLOSE));
		await settle();
		runFrames();

		const setYAxisWidths = bounds.setYAxisWidths.bind(bounds);
		let widthChangeCall = -1;
		const setYAxisWidthsSpy = jest.spyOn(bounds, 'setYAxisWidths').mockImplementation(widths => {
			const before = JSON.stringify(bounds.yAxisWidths);
			setYAxisWidths(widths);
			if (JSON.stringify(bounds.yAxisWidths) !== before) {
				widthChangeCall = setYAxisWidthsSpy.mock.calls.length - 1;
			}
		});
		clearCanvas.mockClear();

		resize(chart, VISIBLE_SIZE);
		await settle();
		runFrames();

		const lastPlotAreaClear = Math.max(
			...clearCanvas.mock.contexts.map((context, i) =>
				context === chart.mainCanvasModel ? clearCanvas.mock.invocationCallOrder[i] : -1,
			),
		);
		expect(bounds.yAxisWidths.right[0]).toBeGreaterThan(widthBefore);
		expect(widthChangeCall).toBeGreaterThanOrEqual(0);
		expect(lastPlotAreaClear).toBeGreaterThan(setYAxisWidthsSpy.mock.invocationCallOrder[widthChangeCall]);
		chart.destroy();
	});
});
